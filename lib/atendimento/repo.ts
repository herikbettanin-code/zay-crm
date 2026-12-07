import { query, one } from '@/lib/db';
import { linkTemporario, minioConfigured } from '@/lib/comercial/minio';

// Camada de dados do atendimento pelo CRM (estilo WhatsApp Web).
// Reaproveita o que já existe: negocios, contatos, interacoes, wa_mensagens, equip_itens, equip_matches.
// Pensado para multi-vendedor: filtros por vendedor_id e registro de quem assumiu.

export interface Anexo { tipo?: string; objeto?: string; mime?: string; status?: string }

function linkDe(anexo: Anexo | null | undefined): string | null {
  if (!anexo || anexo.status !== 'ok' || !anexo.objeto || !minioConfigured()) return null;
  try { return linkTemporario(anexo.objeto, 3600); } catch { return null; }
}

// ---------------- Lista de conversas ----------------
export interface ConversaResumo {
  negocio_id: number; titulo: string; contato: string | null; whatsapp: string | null;
  empresa: string | null; atendimento_humano: boolean; ultima_msg: string | null;
  ultima_por: string | null; ultima_em: string | null; ultima_tem_anexo: boolean;
  nao_lidas: number; marcada_nao_lida: boolean;
}

/** Conversas abertas (com WhatsApp), mais recentes primeiro, com as NÃO LIDAS do usuário. */
export async function listarConversas(usuarioId: number, filtro?: { vendedorId?: number }): Promise<ConversaResumo[]> {
  return query<ConversaResumo>(
    `SELECT n.id AS negocio_id, n.titulo, c.nome AS contato, c.whatsapp,
            e.nome_fantasia AS empresa, COALESCE(n.atendimento_humano,false) AS atendimento_humano,
            ult.resumo AS ultima_msg, ult.por AS ultima_por, ult.criado_em AS ultima_em,
            (ult.anexo IS NOT NULL) AS ultima_tem_anexo,
            COALESCE(l.marcada_nao_lida,false) AS marcada_nao_lida,
            (SELECT count(*)::int FROM interacoes i2
               WHERE i2.negocio_id = n.id AND i2.por = 'cliente'
                 AND i2.criado_em > COALESCE(l.ultima_lida_em, 'epoch'::timestamptz)) AS nao_lidas
     FROM negocios n
     JOIN contatos c ON c.id = n.contato_id AND c.whatsapp IS NOT NULL
     LEFT JOIN empresas e ON e.id = n.empresa_id
     LEFT JOIN crm_leitura l ON l.usuario_id = $2 AND l.negocio_id = n.id
     LEFT JOIN LATERAL (
       SELECT resumo, por, anexo, criado_em FROM interacoes i
       WHERE i.negocio_id = n.id ORDER BY i.criado_em DESC LIMIT 1
     ) ult ON true
     WHERE n.status = 'aberto'
       AND ($1::bigint IS NULL OR n.vendedor_id = $1)
     ORDER BY COALESCE(ult.criado_em, n.criado_em) DESC
     LIMIT 100`,
    [filtro?.vendedorId ?? null, usuarioId]);
}

/** Marca a conversa como LIDA para o usuário (visualização). Não mexe no status de atendimento. */
export async function marcarLida(usuarioId: number, negocioId: number): Promise<void> {
  await query(
    `INSERT INTO crm_leitura (usuario_id, negocio_id, ultima_lida_em, marcada_nao_lida)
     VALUES ($1,$2, now(), false)
     ON CONFLICT (usuario_id, negocio_id) DO UPDATE SET ultima_lida_em = now(), marcada_nao_lida = false, atualizado_em = now()`,
    [usuarioId, negocioId]);
}

/** Marca como NÃO LIDA de novo (mostra o ponto, sem número). */
export async function marcarNaoLida(usuarioId: number, negocioId: number): Promise<void> {
  await query(
    `INSERT INTO crm_leitura (usuario_id, negocio_id, ultima_lida_em, marcada_nao_lida)
     VALUES ($1,$2, now(), true)
     ON CONFLICT (usuario_id, negocio_id) DO UPDATE SET marcada_nao_lida = true, atualizado_em = now()`,
    [usuarioId, negocioId]);
}

/** Quantas conversas abertas estão não lidas para o usuário (badge do menu). */
export async function contarNaoLidas(usuarioId: number): Promise<number> {
  const r = await one<{ total: number }>(
    `SELECT count(*)::int AS total FROM negocios n
     JOIN contatos c ON c.id = n.contato_id AND c.whatsapp IS NOT NULL
     LEFT JOIN crm_leitura l ON l.usuario_id = $1 AND l.negocio_id = n.id
     WHERE n.status = 'aberto' AND (
       COALESCE(l.marcada_nao_lida,false)
       OR EXISTS (SELECT 1 FROM interacoes i WHERE i.negocio_id = n.id AND i.por = 'cliente'
                    AND i.criado_em > COALESCE(l.ultima_lida_em, 'epoch'::timestamptz))
     )`, [usuarioId]);
  return r?.total ?? 0;
}

// ---------------- Uma conversa (thread + contexto comercial) ----------------
export interface Mensagem { id: number; por: string; direcao: string | null; resumo: string | null; criado_em: string; anexo_url: string | null; anexo_tipo: string | null }

export async function conversa(negocioId: number) {
  const neg = await one<{ id: number; titulo: string; status: string; atendimento_humano: boolean; cidade: string | null; urgencia: string | null; contato_id: number | null; empresa_id: number | null }>(
    `SELECT id, titulo, status, COALESCE(atendimento_humano,false) AS atendimento_humano, cidade, urgencia, contato_id, empresa_id
     FROM negocios WHERE id=$1`, [negocioId]);
  if (!neg) return null;

  const contato = await one<{ nome: string | null; whatsapp: string | null; cargo: string | null }>(
    `SELECT nome, whatsapp, cargo FROM contatos WHERE id=$1`, [neg.contato_id]);
  const empresa = await one<{ nome_fantasia: string | null; cidade: string | null; estado: string | null }>(
    `SELECT nome_fantasia, cidade, estado FROM empresas WHERE id=$1`, [neg.empresa_id]);

  const msgsRaw = await query<{ id: number; por: string; direcao: string | null; resumo: string | null; criado_em: string; anexo: Anexo | null }>(
    `SELECT id, por, direcao, resumo, criado_em, anexo FROM interacoes
     WHERE negocio_id=$1 ORDER BY criado_em ASC, id ASC`, [negocioId]);
  const mensagens: Mensagem[] = msgsRaw.map((m) => ({
    id: m.id, por: m.por, direcao: m.direcao, resumo: m.resumo, criado_em: m.criado_em,
    anexo_url: linkDe(m.anexo), anexo_tipo: m.anexo?.tipo ?? null,
  }));

  const demanda = await one(
    `SELECT id, papel, categoria, specs->>'comprimento_m' AS comprimento_m, specs->>'estado' AS estado,
            preco_min, preco_max, preco_pedido, regiao_uf, regiao_cidade, urgencia, status, verificado
     FROM equip_itens WHERE negocio_id=$1 ORDER BY id LIMIT 1`, [negocioId]) as Record<string, unknown> | null;

  let oportunidades: Record<string, unknown>[] = [];
  if (demanda?.id) {
    oportunidades = await query(
      `SELECT m.comprador_id, m.vendedor_id, m.situacao, m.score, m.justificativa, m.faltando, m.proxima_acao,
              cc.nome AS comprador, cv.nome AS vendedor
       FROM equip_matches m
       LEFT JOIN contatos cc ON cc.id=m.comprador_contato
       LEFT JOIN contatos cv ON cv.id=m.vendedor_contato
       WHERE $1 IN (m.comprador_id, m.vendedor_id)
       ORDER BY (m.situacao='qualificada') DESC, m.score DESC`, [demanda.id]);
  }

  return {
    negocio: { id: neg.id, titulo: neg.titulo, status: neg.status, atendimento_humano: neg.atendimento_humano, cidade: neg.cidade, urgencia: neg.urgencia },
    contato, empresa,
    atendimento: neg.atendimento_humano ? 'vendedor' : 'ia',
    mensagens, demanda, oportunidades,
  };
}

// ---------------- Assumir / devolver ----------------
export async function assumir(negocioId: number, vendedorId?: number): Promise<void> {
  await query(
    `UPDATE negocios SET atendimento_humano=true, assumido_em=now(), vendedor_id=COALESCE($2, vendedor_id) WHERE id=$1`,
    [negocioId, vendedorId ?? null]);
  await query(
    `INSERT INTO interacoes (negocio_id, canal, direcao, por, resumo) VALUES ($1,'whatsapp',NULL,'humano',$2)`,
    [negocioId, 'Vendedor assumiu o atendimento.']);
}

export async function devolver(negocioId: number): Promise<void> {
  await query(`UPDATE negocios SET atendimento_humano=false, assumido_em=NULL WHERE id=$1`, [negocioId]);
  await query(
    `INSERT INTO interacoes (negocio_id, canal, direcao, por, resumo) VALUES ($1,'whatsapp',NULL,'humano',$2)`,
    [negocioId, 'Atendimento devolvido à IA.']);
}

// ---------------- Registrar envio do vendedor (texto) ----------------
/** Registra no histórico a mensagem que o vendedor enviou pelo número comercial. */
export async function registrarEnvioVendedor(p: {
  negocioId: number; contatoId?: number; empresaId?: number; instancia?: string; remoteJid?: string; messageId?: string; texto: string;
}): Promise<void> {
  // Enviar manualmente = assumir: garante atendimento humano (sem repetir o log de "assumiu").
  await query(`UPDATE negocios SET atendimento_humano=true, assumido_em=COALESCE(assumido_em, now()) WHERE id=$1`, [p.negocioId]);
  if (p.messageId) {
    await query(
      `INSERT INTO wa_mensagens (instancia, remote_jid, message_id, from_me, texto)
       VALUES ($1,$2,$3,true,$4) ON CONFLICT (message_id) DO NOTHING`,
      [p.instancia ?? null, p.remoteJid ?? null, p.messageId, p.texto]);
  }
  await query(
    `INSERT INTO interacoes (empresa_id, contato_id, negocio_id, canal, direcao, por, resumo)
     VALUES ($1,$2,$3,'whatsapp','enviada','humano',$4)`,
    [p.empresaId ?? null, p.contatoId ?? null, p.negocioId, p.texto]);
}

// ---------------- Mídia recebida (foto) ----------------
/** Registra a chegada de uma mídia como interação (por cliente) e devolve o id para anexar depois. */
export async function registrarMidiaRecebida(p: { negocioId: number; contatoId?: number; empresaId?: number; legenda?: string; tipo?: string }): Promise<number> {
  const row = await one<{ id: number }>(
    `INSERT INTO interacoes (empresa_id, contato_id, negocio_id, canal, direcao, por, resumo, anexo)
     VALUES ($1,$2,$3,'whatsapp','recebida','cliente',$4,$5::jsonb) RETURNING id`,
    [p.empresaId ?? null, p.contatoId ?? null, p.negocioId,
     p.legenda ? `[${p.tipo ?? 'imagem'}] ${p.legenda}` : `[${p.tipo ?? 'imagem'}]`,
     JSON.stringify({ tipo: p.tipo ?? 'imagem', status: 'pendente' })]);
  return row!.id;
}

/** Depois de guardar no MinIO, grava a chave do objeto no anexo da interação. */
export async function anexarObjeto(interacaoId: number, objeto: string, mime: string, tipo = 'imagem'): Promise<void> {
  await query(
    `UPDATE interacoes SET anexo = $2::jsonb WHERE id=$1`,
    [interacaoId, JSON.stringify({ tipo, objeto, mime, status: 'ok' })]);
}

/** Registra no histórico uma FOTO que o vendedor enviou pelo número comercial (e marca atendimento humano). */
export async function registrarEnvioMidiaVendedor(p: {
  negocioId: number; contatoId?: number; empresaId?: number; messageId?: string; objeto: string; mime: string; legenda?: string; tipo?: string;
}): Promise<void> {
  const tipo = p.tipo || 'imagem';
  const rot = tipo === 'video' ? '[vídeo]' : tipo === 'audio' ? '[áudio]' : '[foto]';
  await query(`UPDATE negocios SET atendimento_humano=true, assumido_em=COALESCE(assumido_em, now()) WHERE id=$1`, [p.negocioId]);
  if (p.messageId) {
    await query(
      `INSERT INTO wa_mensagens (message_id, from_me, texto) VALUES ($1,true,$2) ON CONFLICT (message_id) DO NOTHING`,
      [p.messageId, p.legenda ?? rot]);
  }
  await query(
    `INSERT INTO interacoes (empresa_id, contato_id, negocio_id, canal, direcao, por, resumo, anexo)
     VALUES ($1,$2,$3,'whatsapp','enviada','humano',$4,$5::jsonb)`,
    [p.empresaId ?? null, p.contatoId ?? null, p.negocioId, p.legenda ? `${rot} ${p.legenda}` : rot,
     JSON.stringify({ tipo, objeto: p.objeto, mime: p.mime, status: 'ok' })]);
}

/** Dados do contato/empresa de um negócio (para enviar e para nomear o objeto da mídia). */
export async function contatoDoNegocio(negocioId: number) {
  return one<{ contato_id: number | null; empresa_id: number | null; whatsapp: string | null; remote_jid: string | null }>(
    `SELECT n.contato_id, n.empresa_id, c.whatsapp,
            (SELECT remote_jid FROM wa_mensagens w WHERE w.remote_jid LIKE c.whatsapp || '%' ORDER BY recebido_em DESC LIMIT 1) AS remote_jid
     FROM negocios n LEFT JOIN contatos c ON c.id=n.contato_id WHERE n.id=$1`, [negocioId]);
}
