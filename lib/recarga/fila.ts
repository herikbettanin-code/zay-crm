// Fila de pedidos de recarga Pix (processados pelo CONECTOR LOCAL no PC do Herik).
import { query, one } from '@/lib/db';

export interface PedidoFila {
  id: number;
  numero: string;
  valor: number;
  status: string;
  codigo: string | null;
  erro: string | null;
  etapa: string | null;
}

/** Enfileira um pedido de Pix. Devolve o id. */
export async function enfileirarPix(numero: string, valor: number): Promise<number> {
  const r = await query<{ id: number }>(
    `INSERT INTO pix_fila (numero, valor) VALUES ($1,$2) RETURNING id`,
    [numero, valor]);
  return r[0]!.id;
}

/**
 * Reivindica o próximo pedido pendente de forma atômica (um conector só pega cada pedido).
 * Também recupera pedidos "processando" presos há mais de 5 min (conector caiu no meio).
 */
export async function reivindicarProximo(): Promise<PedidoFila | null> {
  // devolve presos ao estado pendente
  await query(`UPDATE pix_fila SET status='pendente', atualizado_em=now()
               WHERE status='processando' AND atualizado_em < now() - interval '5 minutes'`);
  const row = await one<PedidoFila>(
    `UPDATE pix_fila SET status='processando', tentativas=tentativas+1, atualizado_em=now()
     WHERE id = (
       SELECT id FROM pix_fila WHERE status='pendente'
       ORDER BY criado_em ASC LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     RETURNING id, numero, valor, status, codigo, erro, etapa`);
  if (row) row.valor = Number(row.valor);
  return row;
}

/** Marca o resultado de um pedido. */
export async function salvarResultadoFila(
  id: number, dados: { status: 'concluido' | 'erro'; codigo?: string | null; erro?: string | null; etapa?: string | null },
): Promise<void> {
  await query(
    `UPDATE pix_fila SET status=$2, codigo=$3, erro=$4, etapa=$5, atualizado_em=now() WHERE id=$1`,
    [id, dados.status, dados.codigo ?? null, dados.erro ?? null, dados.etapa ?? null]);
}

export async function pedidoPorId(id: number): Promise<PedidoFila | null> {
  const row = await one<PedidoFila>(
    `SELECT id, numero, valor, status, codigo, erro, etapa FROM pix_fila WHERE id=$1`, [id]);
  if (row) row.valor = Number(row.valor);
  return row;
}

/** Há quanto tempo (segundos) um conector reivindicou algo? Serve para avisar se parece offline. */
export async function conectorVivoRecentemente(segundos = 90): Promise<boolean> {
  const r = await one<{ existe: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM pix_fila WHERE atualizado_em > now() - make_interval(secs => $1::int) AND status <> 'pendente') AS existe`,
    [segundos]);
  return !!r?.existe;
}
