// O CONECTOR LOCAL devolve aqui o resultado (código copiado ou erro). O servidor VALIDA
// o código e entrega ao Herik pelo WhatsApp. Protegido por segredo. Nunca paga.
import { NextRequest, NextResponse } from 'next/server';
import { pedidoPorId, salvarResultadoFila } from '@/lib/recarga/fila';
import { entregarResultado } from '@/lib/recarga/entrega';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function autorizado(req: NextRequest): boolean {
  const seg = process.env.RECARGA_CONECTOR_SECRET?.trim();
  if (!seg) return false;
  const k = req.nextUrl.searchParams.get('k') || req.headers.get('x-conector-secret');
  return k === seg;
}

export async function POST(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  let body: { id?: number; codigo?: string; erro?: string; etapa?: string; validade?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, erro: 'corpo inválido' }, { status: 400 }); }

  const id = Number(body.id);
  if (!id) return NextResponse.json({ ok: false, erro: 'id ausente' }, { status: 400 });

  try {
    const pedido = await pedidoPorId(id);
    if (!pedido) return NextResponse.json({ ok: false, erro: 'pedido não encontrado' }, { status: 404 });

    const codigo = (body.codigo || '').trim() || null;
    await salvarResultadoFila(id, {
      status: codigo ? 'concluido' : 'erro',
      codigo, erro: body.erro ?? null, etapa: body.etapa ?? null,
    });

    const r = await entregarResultado({
      numero: pedido.numero, valor: pedido.valor,
      codigo, erro: body.erro ?? null, etapa: body.etapa ?? null, validade: body.validade ?? null,
    });
    return NextResponse.json({ ok: true, enviado: r.enviado, valido: r.valido });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'falha' }, { status: 500 });
  }
}
