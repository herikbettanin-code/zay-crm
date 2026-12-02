import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getPool, query } from '@/lib/db';
import { validarPacote, type PacoteAM, type ItemAM } from '@/lib/comercial/contrato';

// Recebimento automático de pacotes do Agency Machine — TODOS os tipos.
// Fluxo: valida → deduplica (id e sha256) → processa conforme o tipo (transação)
//        → SÓ ENTÃO confirma 'recebido'. Rejeitado/duplicado/erro NÃO confirmam.
// Tipos tratados agora:
//  - oportunidades: cadastra vendedor (não verificado) + am_resultados + notificação + cruza compradores
//  - notificacao:   cria notificação na central (aprovações)
//  - campanhas e demais: registra em am_resultados (sem alterar nada na Meta — são propostas)
// 'recebido' = recebido E registrado no CRM. NÃO quer dizer "aplicado na Meta".

export interface ResultadoRecebimento {
  status: 'recebido' | 'duplicado' | 'rejeitado';
  pacote_id: string | null;
  tipo: string | null;
  sha256: string;
  erros: string[];
  ids_crm: number[];
  itens: number;
  itens_novos: number;
  notificacoes: number;
  cruzamentos: { comprador_id: number; vendedor_id: number; situacao: string; score: number }[];
  confirmacao: unknown;
}

function agoraISO(): string {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, '-03:00');
}

function montarConfirmacao(pacoteId: string | null, arquivo: string, status: string, erros: string[], sha: string) {
  const ts = agoraISO();
  return {
    versao_contrato: '1.1', id: `zay-cf-${pacoteId ?? 'sem-id'}-${Date.now()}`,
    tipo: 'confirmacao', origem: 'zay', para: 'agency-machine', criado_em: ts,
    negocio: 'AutoSider', projeto: 'P.OF-Equipamentos-Usados', responde_a: pacoteId,
    itens: [{ id: `zay-cf-item-${Date.now()}`, tipo_item: 'confirmacao',
      confirmacao: { referente_a: pacoteId, arquivo, status, erros, sha256: sha, recebido_em: ts } }],
  };
}

function mensagemOportunidade(op: NonNullable<ItemAM['oportunidade']>): { titulo: string; mensagem: string; prioridade: string } {
  const eq = op.equipamento ?? ({} as NonNullable<typeof op.equipamento>);
  const an = op.anuncio ?? ({} as NonNullable<typeof op.anuncio>);
  const loc = op.localizacao ?? ({} as NonNullable<typeof op.localizacao>);
  const medida = eq.comprimento_m != null ? `${eq.comprimento_m} m` : 'medida a confirmar';
  const preco = an.preco_pedido_brl != null ? `R$ ${Number(an.preco_pedido_brl).toLocaleString('pt-BR')}` : 'preço a confirmar';
  const tipo = (eq.tipo ?? 'equipamento').replace('_', ' ');
  const titulo = `${tipo} ${medida} em ${loc.cidade ?? ''} por ${preco}`.slice(0, 80);
  const passo = op.proximo_passo ? ` Próximo passo: ${op.proximo_passo}` : '';
  const mensagem = `Oportunidade: ${tipo} ${medida}, ${loc.cidade ?? ''}/${loc.uf ?? ''}, ${preco} (${an.plataforma ?? 'anúncio'}).${passo}`.slice(0, 700);
  const prioridade = op.prioridade === 1 ? 'alta' : op.prioridade && op.prioridade >= 4 ? 'baixa' : 'normal';
  return { titulo, mensagem, prioridade };
}

// ---------- processadores por tipo ----------
async function processarOportunidade(c: PoolClient, pacoteId: string | null, it: ItemAM): Promise<{ id?: number; novo: boolean; notif: boolean }> {
  const op = it.oportunidade!;
  const eq = op.equipamento ?? ({} as NonNullable<typeof op.equipamento>);
  const an = op.anuncio ?? ({} as NonNullable<typeof op.anuncio>);
  const loc = op.localizacao ?? ({} as NonNullable<typeof op.localizacao>);
  const specs = {
    comprimento_m: eq.comprimento_m ?? null, largura_m: eq.largura_m ?? null, altura_m: eq.altura_m ?? null,
    ano: eq.ano ?? null, eixos: eq.eixos ?? null, piso: eq.piso ?? null, estado_observado: eq.estado_observado ?? null,
    plataforma: an.plataforma ?? null, id_anuncio: an.id_anuncio ?? null, url: an.url ?? null, titulo: an.titulo ?? null,
    pacote_am: pacoteId, item_am: it.id,
  };
  const plataforma = an.plataforma ?? '', idAnuncio = an.id_anuncio ?? '';
  const ins = await c.query<{ id: number }>(
    `INSERT INTO equip_itens (papel, categoria, specs, preco_pedido, regiao_uf, regiao_cidade, status, origem, verificado, criado_por)
     SELECT 'vendedor', $1, $2::jsonb, $3, $4, $5, 'novo', $6, FALSE, 'ia'
     WHERE NOT EXISTS (SELECT 1 FROM equip_itens WHERE papel='vendedor' AND specs->>'plataforma'=$7 AND specs->>'id_anuncio'=$8)
     RETURNING id`,
    [eq.tipo ?? 'outro', JSON.stringify(specs), an.preco_pedido_brl ?? null, loc.uf ?? null, loc.cidade ?? null,
     `agency-machine:${pacoteId}`, plataforma, idAnuncio]);
  if (!ins.rows.length) {
    // Mesmo anúncio já cadastrado: é uma ATUALIZAÇÃO (correção de estimativa, preço novo ou anúncio removido).
    // Atualiza o registro existente em vez de criar outro. Nada é apagado; o histórico fica em specs.historico_am.
    return atualizarOportunidadeExistente(c, pacoteId, it, plataforma, idAnuncio);
  }
  const itemId = ins.rows[0].id;
  await c.query(
    `INSERT INTO am_resultados (tipo, categoria, hipotese, conteudo, origem)
     SELECT 'oportunidade', $1, $2, $3::jsonb, $4
     WHERE NOT EXISTS (SELECT 1 FROM am_resultados WHERE tipo='oportunidade' AND origem=$4 AND conteudo->>'item'=$5)`,
    [eq.tipo ?? 'outro', (it.hipoteses ?? [])[0] ?? null,
     JSON.stringify({ item: it.id, equipamento: eq, anuncio: an, localizacao: loc, referencia_preco: op.referencia_preco, estimativa: op.estimativa, proximo_passo: op.proximo_passo }), pacoteId, it.id]);
  const { titulo, mensagem, prioridade } = mensagemOportunidade(op);
  await c.query(
    `INSERT INTO notificacoes (categoria, prioridade, urgencia, titulo, mensagem, requer_resposta, opcoes_resposta, origem_tarefa, referente_a, equip_item_id, historico)
     VALUES ('oportunidade', $1, $2, $3, $4, TRUE, $5::jsonb, $6, $7, $8, $9::jsonb)`,
    [prioridade, prioridade === 'alta' ? 'agora' : 'hoje', titulo, mensagem,
     JSON.stringify(['Encaminhar ao Henrique', 'Descartar']), pacoteId, it.id, itemId,
     JSON.stringify([{ em: agoraISO(), por: 'zay', acao: 'criada', detalhe: `recebida do pacote ${pacoteId}` }])]);
  return { id: itemId, novo: true, notif: true };
}

/** Atualiza uma oportunidade já cadastrada (mesmo plataforma + número de anúncio). Usado para correções
 *  de estimativa, mudança de preço e anúncio removido. Notifica só quando o preço muda ou o anúncio sai do ar. */
async function atualizarOportunidadeExistente(
  c: PoolClient, pacoteId: string | null, it: ItemAM, plataforma: string, idAnuncio: string,
): Promise<{ id?: number; novo: boolean; notif: boolean }> {
  const op = it.oportunidade!;
  const an = op.anuncio ?? ({} as NonNullable<typeof op.anuncio>);
  const ex = await c.query<{ id: number; preco_pedido: string | null; status: string }>(
    `SELECT id, preco_pedido, status FROM equip_itens WHERE papel='vendedor' AND specs->>'plataforma'=$1 AND specs->>'id_anuncio'=$2 LIMIT 1`,
    [plataforma, idAnuncio]);
  const atual = ex.rows[0];
  if (!atual) return { id: undefined, novo: false, notif: false };

  const precoNovo = an.preco_pedido_brl ?? null;
  const precoAntigo = atual.preco_pedido != null ? Number(atual.preco_pedido) : null;
  const mudouPreco = precoNovo != null && precoAntigo != null && Number(precoNovo) !== precoAntigo;
  const removido = an.status === 'removido';
  const evento = {
    em: agoraISO(), pacote: pacoteId, item: it.id,
    status_anuncio: an.status ?? null, preco_antes: precoAntigo, preco_agora: precoNovo,
    estimativa: op.estimativa ?? null, motivo: (it.hipoteses ?? [])[0] ?? null,
  };
  // Anúncio removido encerra a oportunidade só se ela ainda não está em negociação ou ganha.
  await c.query(
    `UPDATE equip_itens
        SET preco_pedido = COALESCE($2, preco_pedido),
            specs = specs || jsonb_build_object('status_anuncio', $3::text, 'consultado_em', $4::text,
                     'historico_am', COALESCE(specs->'historico_am', '[]'::jsonb) || jsonb_build_array($5::jsonb)),
            status = CASE WHEN $6 AND status IN ('novo','qualificado','em_match','direcionado') THEN 'perdido' ELSE status END,
            motivo_perda = CASE WHEN $6 AND status IN ('novo','qualificado','em_match','direcionado') THEN 'anúncio removido (verificado pelo Agency Machine)' ELSE motivo_perda END
      WHERE id = $1`,
    [atual.id, precoNovo, an.status ?? 'ativo', an.consultado_em ?? null, JSON.stringify(evento), removido]);
  // A análise do AM (estimativa, referência) fica atualizada no mesmo registro de am_resultados.
  await c.query(
    `UPDATE am_resultados
        SET conteudo = conteudo || jsonb_build_object('anuncio', $3::jsonb, 'estimativa', $4::jsonb, 'referencia_preco', $5::jsonb,
                         'atualizado_em', $6::text,
                         'correcoes', COALESCE(conteudo->'correcoes', '[]'::jsonb) || jsonb_build_array($7::jsonb))
      WHERE tipo='oportunidade' AND conteudo->'anuncio'->>'plataforma'=$1 AND conteudo->'anuncio'->>'id_anuncio'=$2`,
    [plataforma, idAnuncio, JSON.stringify(an), JSON.stringify(op.estimativa ?? null), JSON.stringify(op.referencia_preco ?? null),
     agoraISO(), JSON.stringify(evento)]);

  let notif = false;
  if (mudouPreco || removido) {
    const titulo = removido ? `Saiu do ar: anúncio ${idAnuncio}` : `Preço mudou: anúncio ${idAnuncio}`;
    const mensagem = removido
      ? `A oportunidade do anúncio ${plataforma} ${idAnuncio} saiu do ar e foi encerrada no CRM (se ainda não estava em negociação).`
      : `O anúncio ${plataforma} ${idAnuncio} mudou de R$ ${precoAntigo?.toLocaleString('pt-BR')} para R$ ${Number(precoNovo).toLocaleString('pt-BR')}.`;
    const r = await c.query<{ id: number }>(
      `INSERT INTO notificacoes (categoria, prioridade, urgencia, titulo, mensagem, requer_resposta, opcoes_resposta, origem_tarefa, referente_a, equip_item_id, historico)
       SELECT 'oportunidade', 'normal', 'hoje', $1, $2, FALSE, '[]'::jsonb, $3, $4, $5, $6::jsonb
       WHERE NOT EXISTS (SELECT 1 FROM notificacoes WHERE referente_a=$4 AND origem_tarefa=$3)
       RETURNING id`,
      [titulo.slice(0, 80), mensagem.slice(0, 700), pacoteId, it.id, atual.id,
       JSON.stringify([{ em: agoraISO(), por: 'zay', acao: 'criada', detalhe: `atualização do pacote ${pacoteId}` }])]);
    notif = r.rows.length > 0;
  }
  return { id: atual.id, novo: false, notif };
}

async function processarNotificacao(c: PoolClient, pacoteId: string | null, it: ItemAM): Promise<boolean> {
  const n = ((it as { notificacao?: Record<string, unknown> }).notificacao ?? {}) as Record<string, unknown>;
  const urg = String(n.urgencia ?? 'hoje');
  const prioridade = urg === 'agora' ? 'urgente' : urg === 'resumo_diario' ? 'baixa' : 'normal';
  const origemTarefa = (n.id_execucao as string) ?? pacoteId;
  const ins = await c.query<{ id: number }>(
    `INSERT INTO notificacoes (categoria, prioridade, urgencia, titulo, mensagem, requer_resposta, opcoes_resposta, anexos, origem_tarefa, referente_a, historico)
     SELECT $1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11::jsonb
     WHERE NOT EXISTS (SELECT 1 FROM notificacoes WHERE referente_a=$10 AND origem_tarefa=$9)
     RETURNING id`,
    [String(n.categoria ?? 'resultado_campanha'), prioridade, urg,
     String(n.titulo ?? 'Notificação'), String(n.mensagem ?? ''), !!n.requer_resposta,
     JSON.stringify(n.opcoes_resposta ?? []), JSON.stringify(n.anexos_para_aprovacao ?? []),
     origemTarefa, it.id,
     JSON.stringify([{ em: agoraISO(), por: 'agency-machine', acao: 'criada', detalhe: `pacote ${pacoteId}` }])]);
  return ins.rows.length > 0;
}

async function registrarItemGenerico(c: PoolClient, pacoteId: string | null, tipo: string | null, it: ItemAM): Promise<void> {
  await c.query(
    `INSERT INTO am_resultados (tipo, categoria, hipotese, conteudo, origem)
     SELECT $1, $2, $3, $4::jsonb, $5
     WHERE NOT EXISTS (SELECT 1 FROM am_resultados WHERE tipo=$1 AND origem=$5 AND conteudo->>'item'=$6)`,
    [tipo ?? 'outro', (it as { campanha?: { objetivo?: string } }).campanha?.objetivo ?? null, null,
     JSON.stringify({ item: it.id, ...it }), pacoteId, it.id]);
}

export async function receberPacote(rawBody: string, arquivo = ''): Promise<ResultadoRecebimento> {
  const sha = createHash('sha256').update(rawBody, 'utf8').digest('hex');
  const base = (status: ResultadoRecebimento['status'], pacoteId: string | null, tipo: string | null, erros: string[] = []): ResultadoRecebimento => ({
    status, pacote_id: pacoteId, tipo, sha256: sha, erros, ids_crm: [], itens: 0, itens_novos: 0, notificacoes: 0, cruzamentos: [],
    confirmacao: montarConfirmacao(pacoteId, arquivo, status, erros, sha),
  });

  let pacote: PacoteAM;
  try { pacote = JSON.parse(rawBody) as PacoteAM; }
  catch (err) {
    const erros = [`JSON inválido: ${err instanceof Error ? err.message : 'erro'}`];
    await registrarPacote(null, sha, null, null, 'rejeitado', 0, [], erros, arquivo);
    return base('rejeitado', null, null, erros);
  }
  const pacoteId = typeof pacote.id === 'string' ? pacote.id : null;
  const tipo = pacote.tipo ?? null;

  const erros = validarPacote(pacote);
  if (erros.length) {
    await registrarPacote(pacoteId, sha, tipo, pacote.origem ?? null, 'rejeitado', 0, [], erros, arquivo);
    return base('rejeitado', pacoteId, tipo, erros);
  }

  const dup = await query<{ id: string }>(
    `SELECT id FROM am_pacotes WHERE (id=$1 OR sha256=$2) AND status='recebido' LIMIT 1`, [pacoteId, sha]);
  if (dup.length) return base('duplicado', pacoteId, tipo);

  const itens = Array.isArray(pacote.itens) ? pacote.itens : [];
  const idsCrm: number[] = []; let novos = 0, notifs = 0;
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    for (const it of itens) {
      if (pacote.tipo === 'oportunidades' && it.tipo_item === 'oportunidade' && it.oportunidade) {
        const r = await processarOportunidade(client, pacoteId, it);
        if (r.id) idsCrm.push(r.id);
        if (r.novo) novos++;
        if (r.notif) notifs++;
      } else if (it.tipo_item === 'notificacao') {
        if (await processarNotificacao(client, pacoteId, it)) notifs++;
      } else {
        await registrarItemGenerico(client, pacoteId, tipo, it);
      }
    }
    await client.query(
      `INSERT INTO am_pacotes (id, sha256, tipo, origem, status, itens, ids_crm, erros, arquivo)
       VALUES ($1,$2,$3,$4,'recebido',$5,$6::jsonb,'[]'::jsonb,$7)
       ON CONFLICT (id) DO UPDATE SET sha256=EXCLUDED.sha256, status='recebido', itens=EXCLUDED.itens, ids_crm=EXCLUDED.ids_crm, recebido_em=now()`,
      [pacoteId, sha, tipo, pacote.origem ?? null, itens.length, JSON.stringify(idsCrm), arquivo]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    throw err; // sem COMMIT → NÃO confirma recebido
  }
  client.release();

  let cruzamentos: ResultadoRecebimento['cruzamentos'] = [];
  if (idsCrm.length) {
    cruzamentos = await query<ResultadoRecebimento['cruzamentos'][number]>(
      `SELECT comprador_id, vendedor_id, situacao, score FROM equip_matches WHERE vendedor_id = ANY($1::bigint[]) ORDER BY score DESC`, [idsCrm]);
  }

  const r = base('recebido', pacoteId, tipo, []);
  return { ...r, ids_crm: idsCrm, itens: itens.length, itens_novos: novos, notificacoes: notifs, cruzamentos };
}

async function registrarPacote(id: string | null, sha: string, tipo: string | null, origem: string | null, status: string, itens: number, ids: number[], erros: string[], arquivo: string) {
  if (!id) return;
  try {
    await query(
      `INSERT INTO am_pacotes (id, sha256, tipo, origem, status, itens, ids_crm, erros, arquivo)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)
       ON CONFLICT (id) DO UPDATE SET sha256=EXCLUDED.sha256, status=EXCLUDED.status, erros=EXCLUDED.erros, recebido_em=now()`,
      [id, sha, tipo, origem, status, itens, JSON.stringify(ids), JSON.stringify(erros), arquivo]);
  } catch { /* best-effort */ }
}
