import { createHash } from 'node:crypto';
import { getPool, query } from '@/lib/db';
import { validarPacote, oportunidadesDo, type PacoteAM, type ItemAM } from '@/lib/comercial/contrato';

// Recebimento automático de pacotes do Agency Machine.
// Regras do contrato: valida → deduplica (id e sha256) → cadastra no CRM (transação)
// → SÓ ENTÃO confirma 'recebido'. Rejeitado/duplicado não cadastram nada.
// Dado do AM entra como NÃO verificado e nunca altera preço de referência/regra.

export interface ResultadoRecebimento {
  status: 'recebido' | 'duplicado' | 'rejeitado';
  pacote_id: string | null;
  sha256: string;
  erros: string[];
  ids_crm: number[];
  itens_novos: number;
  cruzamentos: { comprador_id: number; vendedor_id: number; situacao: string; score: number }[];
  confirmacao: unknown;   // pacote 'confirmacao' pronto para gravar em zay-para-am/
}

function agoraISO(): string {
  // ISO com fuso -03:00 (America/Sao_Paulo)
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  return d.toISOString().replace(/\.\d{3}Z$/, '-03:00');
}

function montarConfirmacao(pacoteId: string | null, arquivo: string, status: string, erros: string[], sha: string) {
  const ts = agoraISO();
  return {
    versao_contrato: '1.1',
    id: `zay-cf-${pacoteId ?? 'sem-id'}-${Date.now()}`,
    tipo: 'confirmacao',
    origem: 'zay',
    para: 'agency-machine',
    criado_em: ts,
    negocio: 'AutoSider',
    projeto: 'P.OF-Equipamentos-Usados',
    responde_a: pacoteId,
    itens: [{
      id: `zay-cf-item-${Date.now()}`,
      tipo_item: 'confirmacao',
      confirmacao: { referente_a: pacoteId, arquivo, status, erros, sha256: sha, recebido_em: ts },
    }],
  };
}

function mensagemOportunidade(op: NonNullable<ItemAM['oportunidade']>): { titulo: string; mensagem: string; prioridade: string } {
  const eq = op.equipamento ?? {};
  const an = op.anuncio ?? {};
  const loc = op.localizacao ?? {};
  const medida = eq.comprimento_m != null ? `${eq.comprimento_m} m` : 'medida a confirmar';
  const preco = an.preco_pedido_brl != null ? `R$ ${Number(an.preco_pedido_brl).toLocaleString('pt-BR')}` : 'preço a confirmar';
  const tipo = (eq.tipo ?? 'equipamento').replace('_', ' ');
  const titulo = `${tipo} ${medida} em ${loc.cidade ?? ''} por ${preco}`.slice(0, 80);
  const est = op.estimativa as { revenda_min_brl?: number; revenda_max_brl?: number; natureza?: string } | undefined;
  const revenda = est?.revenda_min_brl && est?.revenda_max_brl
    ? ` Revenda estimada: R$ ${Number(est.revenda_min_brl).toLocaleString('pt-BR')} a ${Number(est.revenda_max_brl).toLocaleString('pt-BR')} (hipótese).`
    : '';
  const passo = op.proximo_passo ? ` Próximo passo: ${op.proximo_passo}` : '';
  const mensagem = `Oportunidade: ${tipo} ${medida}, ${loc.cidade ?? ''}/${loc.uf ?? ''}, ${preco} (${an.plataforma ?? 'anúncio'}).${revenda}${passo}`.slice(0, 700);
  const prioridade = op.prioridade === 1 ? 'alta' : op.prioridade && op.prioridade >= 4 ? 'baixa' : 'normal';
  return { titulo, mensagem, prioridade };
}

export async function receberPacote(rawBody: string, arquivo = ''): Promise<ResultadoRecebimento> {
  const sha = createHash('sha256').update(rawBody, 'utf8').digest('hex');

  // 1) Parse
  let pacote: PacoteAM;
  try { pacote = JSON.parse(rawBody) as PacoteAM; }
  catch (err) {
    const erros = [`JSON inválido: ${err instanceof Error ? err.message : 'erro'}`];
    await registrarPacote(null, sha, null, null, 'rejeitado', 0, [], erros, arquivo);
    return { status: 'rejeitado', pacote_id: null, sha256: sha, erros, ids_crm: [], itens_novos: 0, cruzamentos: [], confirmacao: montarConfirmacao(null, arquivo, 'rejeitado', erros, sha) };
  }
  const pacoteId = typeof pacote.id === 'string' ? pacote.id : null;

  // 2) Validação contra o contrato
  const erros = validarPacote(pacote);
  if (erros.length) {
    await registrarPacote(pacoteId, sha, pacote.tipo ?? null, pacote.origem ?? null, 'rejeitado', 0, [], erros, arquivo);
    return { status: 'rejeitado', pacote_id: pacoteId, sha256: sha, erros, ids_crm: [], itens_novos: 0, cruzamentos: [], confirmacao: montarConfirmacao(pacoteId, arquivo, 'rejeitado', erros, sha) };
  }

  // 3) Duplicidade (id OU sha256 já recebidos)
  const dup = await query<{ id: string }>(
    `SELECT id FROM am_pacotes WHERE (id = $1 OR sha256 = $2) AND status = 'recebido' LIMIT 1`,
    [pacoteId, sha]);
  if (dup.length) {
    return { status: 'duplicado', pacote_id: pacoteId, sha256: sha, erros: [], ids_crm: [], itens_novos: 0, cruzamentos: [], confirmacao: montarConfirmacao(pacoteId, arquivo, 'duplicado', [], sha) };
  }

  // 4) Cadastro no CRM — transação. Confirma só depois do COMMIT.
  const ops = oportunidadesDo(pacote);
  const client = await getPool().connect();
  const idsCrm: number[] = [];
  let novos = 0;
  try {
    await client.query('BEGIN');
    for (const it of ops) {
      const op = it.oportunidade!;
      const eq = op.equipamento ?? {};
      const an = op.anuncio ?? {};
      const loc = op.localizacao ?? {};
      const specs = {
        comprimento_m: eq.comprimento_m ?? null, largura_m: eq.largura_m ?? null, altura_m: eq.altura_m ?? null,
        ano: eq.ano ?? null, eixos: eq.eixos ?? null, piso: eq.piso ?? null, estado_observado: eq.estado_observado ?? null,
        plataforma: an.plataforma ?? null, id_anuncio: an.id_anuncio ?? null, url: an.url ?? null, titulo: an.titulo ?? null,
        pacote_am: pacoteId, item_am: it.id,
      };
      const plataforma = an.plataforma ?? '';
      const idAnuncio = an.id_anuncio ?? '';
      // Idempotente por plataforma+id_anuncio: insere só se ainda não existe.
      const ins = await client.query<{ id: number }>(
        `INSERT INTO equip_itens (papel, categoria, specs, preco_pedido, regiao_uf, regiao_cidade, status, origem, verificado, criado_por)
         SELECT 'vendedor', $1, $2::jsonb, $3, $4, $5, 'novo', $6, FALSE, 'ia'
         WHERE NOT EXISTS (SELECT 1 FROM equip_itens WHERE papel='vendedor' AND specs->>'plataforma'=$7 AND specs->>'id_anuncio'=$8)
         RETURNING id`,
        [eq.tipo ?? 'outro', JSON.stringify(specs), an.preco_pedido_brl ?? null, loc.uf ?? null, loc.cidade ?? null,
         `agency-machine:${pacoteId}`, plataforma, idAnuncio]);
      let itemId: number;
      if (ins.rows.length) {
        itemId = ins.rows[0].id;
        novos++;
        // am_resultados: registro de entrada do AM (alimenta a seção do painel)
        await client.query(
          `INSERT INTO am_resultados (tipo, categoria, hipotese, conteudo, origem)
           SELECT 'oportunidade', $1, $2, $3::jsonb, $4
           WHERE NOT EXISTS (SELECT 1 FROM am_resultados WHERE tipo='oportunidade' AND origem=$4 AND conteudo->>'item'=$5)`,
          [eq.tipo ?? 'outro', (it.hipoteses ?? [])[0] ?? null,
           JSON.stringify({ item: it.id, equipamento: eq, anuncio: an, localizacao: loc, referencia_preco: op.referencia_preco, estimativa: op.estimativa, proximo_passo: op.proximo_passo }),
           pacoteId, it.id]);
        // Notificação (base da central): uma por oportunidade nova.
        const { titulo, mensagem, prioridade } = mensagemOportunidade(op);
        await client.query(
          `INSERT INTO notificacoes (categoria, prioridade, urgencia, titulo, mensagem, requer_resposta, opcoes_resposta, origem_tarefa, referente_a, equip_item_id, historico)
           VALUES ('oportunidade', $1, $2, $3, $4, TRUE, $5::jsonb, $6, $7, $8, $9::jsonb)`,
          [prioridade, prioridade === 'alta' ? 'agora' : 'hoje', titulo, mensagem,
           JSON.stringify(['Encaminhar ao Henrique', 'Descartar']), pacoteId, it.id, itemId,
           JSON.stringify([{ em: agoraISO(), por: 'zay', acao: 'criada', detalhe: `recebida do pacote ${pacoteId}` }])]);
      } else {
        const ex = await client.query<{ id: number }>(
          `SELECT id FROM equip_itens WHERE papel='vendedor' AND specs->>'plataforma'=$1 AND specs->>'id_anuncio'=$2 LIMIT 1`,
          [plataforma, idAnuncio]);
        itemId = ex.rows[0]?.id;
      }
      if (itemId) idsCrm.push(itemId);
    }
    await client.query(
      `INSERT INTO am_pacotes (id, sha256, tipo, origem, status, itens, ids_crm, erros, arquivo)
       VALUES ($1,$2,$3,$4,'recebido',$5,$6::jsonb,'[]'::jsonb,$7)
       ON CONFLICT (id) DO UPDATE SET sha256=EXCLUDED.sha256, status='recebido', itens=EXCLUDED.itens, ids_crm=EXCLUDED.ids_crm, recebido_em=now()`,
      [pacoteId, sha, pacote.tipo ?? null, pacote.origem ?? null, ops.length, JSON.stringify(idsCrm), arquivo]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    throw err; // sem COMMIT → NÃO confirma recebido; o chamador trata o erro
  }
  client.release();

  // 5) Cruzamento com compradores compatíveis (view SQL; só os vendedores recém-criados)
  let cruzamentos: ResultadoRecebimento['cruzamentos'] = [];
  if (idsCrm.length) {
    cruzamentos = await query<ResultadoRecebimento['cruzamentos'][number]>(
      `SELECT comprador_id, vendedor_id, situacao, score FROM equip_matches WHERE vendedor_id = ANY($1::bigint[]) ORDER BY score DESC`,
      [idsCrm]);
  }

  return {
    status: 'recebido', pacote_id: pacoteId, sha256: sha, erros: [], ids_crm: idsCrm, itens_novos: novos,
    cruzamentos, confirmacao: montarConfirmacao(pacoteId, arquivo, 'recebido', [], sha),
  };
}

async function registrarPacote(id: string | null, sha: string, tipo: string | null, origem: string | null, status: string, itens: number, ids: number[], erros: string[], arquivo: string) {
  if (!id) return; // sem id não dá para deduplicar por id; não registra cabeçalho
  try {
    await query(
      `INSERT INTO am_pacotes (id, sha256, tipo, origem, status, itens, ids_crm, erros, arquivo)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)
       ON CONFLICT (id) DO UPDATE SET sha256=EXCLUDED.sha256, status=EXCLUDED.status, erros=EXCLUDED.erros, recebido_em=now()`,
      [id, sha, tipo, origem, status, itens, JSON.stringify(ids), JSON.stringify(erros), arquivo]);
  } catch { /* registro de controle é best-effort */ }
}
