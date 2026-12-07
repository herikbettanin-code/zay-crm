// O CONECTOR LOCAL (PC do Herik) chama este endpoint para pegar o próximo Pix a gerar.
// Protegido por segredo (RECARGA_CONECTOR_SECRET). Só leitura/claim; não paga nada.
import { NextRequest, NextResponse } from 'next/server';
import { reivindicarProximo } from '@/lib/recarga/fila';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function autorizado(req: NextRequest): boolean {
  const seg = process.env.RECARGA_CONECTOR_SECRET?.trim();
  if (!seg) return false;
  const k = req.nextUrl.searchParams.get('k') || req.headers.get('x-conector-secret');
  return k === seg;
}

export async function GET(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  try {
    const pedido = await reivindicarProximo();
    if (!pedido) return NextResponse.json({ ok: true, vazio: true });
    return NextResponse.json({ ok: true, vazio: false, id: pedido.id, valor: pedido.valor, numero: pedido.numero });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'falha' }, { status: 500 });
  }
}
