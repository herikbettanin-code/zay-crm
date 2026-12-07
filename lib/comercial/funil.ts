import { query, one } from '@/lib/db';

// Funil comercial em Kanban (Fase 2). Reaproveita funil_etapas + negocios. Só leitura aqui;
// o movimento entre etapas é feito por moverNegocio (atualiza etapa e status no banco).

export interface CardFunil {
  id: number; titulo: string; contato_id: number | null; contato: string | null; whatsapp: string | null;
  empresa: string | null; cidade: string | null; valor: number | null;
  proxima_acao: string | null; proxima_acao_em: string | null; sem_acao: boolean; origem: string | null;
}
export interface EtapaFunil { id: number; nome: string; ordem: number; cards: CardFunil[]; soma: number }

export async function funilKanban(): Promise<EtapaFunil[]> {
  const etapas = await query<{ id: number; nome: string; ordem: number }>(
    `SELECT id, nome, ordem FROM funil_etapas ORDER BY ordem, id`);
  if (!etapas.length) return [];
  const primeiraId = etapas[0].id;

  const negs = await query<{
    id: number; titulo: string; etapa_id: number | null; valor_estimado: string | null;
    proxima_acao: string | null; proxima_acao_em: string | null; origem: string | null;
    contato_id: number | null; contato: string | null; whatsapp: string | null; empresa: string | null; cidade: string | null; status: string;
  }>(
    `SELECT n.id, n.titulo, n.etapa_id, n.valor_estimado, n.proxima_acao, n.status, n.origem, n.contato_id,
            to_char(n.proxima_acao_em, 'DD/MM') AS proxima_acao_em,
            c.nome AS contato, c.whatsapp, e.nome_fantasia AS empresa, e.cidade
     FROM negocios n
     LEFT JOIN contatos c ON c.id = n.contato_id
     LEFT JOIN empresas e ON e.id = n.empresa_id
     WHERE n.status = 'aberto'
        OR (n.status IN ('ganho','perdido') AND n.atualizado_em > now() - interval '30 days')
     ORDER BY n.proxima_acao_em NULLS LAST, n.atualizado_em DESC`);

  return etapas.map((et) => {
    const cards = negs.filter((n) => (n.etapa_id ?? primeiraId) === et.id).map((n) => ({
      id: n.id, titulo: n.titulo, contato_id: n.contato_id, contato: n.contato, whatsapp: n.whatsapp,
      empresa: n.empresa, cidade: n.cidade,
      valor: n.valor_estimado != null ? Number(n.valor_estimado) : null,
      proxima_acao: n.proxima_acao, proxima_acao_em: n.proxima_acao_em,
      sem_acao: n.status === 'aberto' && !n.proxima_acao, origem: n.origem,
    }));
    return { id: et.id, nome: et.nome, ordem: et.ordem, cards, soma: cards.reduce((s, c) => s + (c.valor ?? 0), 0) };
  });
}

/** Move um negócio para outra etapa. Ganho/Perdido ajustam o status; o resto fica 'aberto'. */
export async function moverNegocio(negocioId: number, etapaId: number): Promise<{ ok: boolean; etapa?: string }> {
  const et = await one<{ nome: string }>(`SELECT nome FROM funil_etapas WHERE id=$1`, [etapaId]);
  if (!et) return { ok: false };
  const status = et.nome === 'Ganho' ? 'ganho' : et.nome === 'Perdido' ? 'perdido' : 'aberto';
  await query(`UPDATE negocios SET etapa_id=$1, status=$2, atualizado_em=now() WHERE id=$3`, [etapaId, status, negocioId]);
  return { ok: true, etapa: et.nome };
}
