import { NextResponse } from 'next/server';
import { exigirAreaApi } from '@/lib/comercial/acesso';
import { contarNaoLidas } from '@/lib/atendimento/repo';

// Quantidade de conversas não lidas do usuário atual — para o badge do menu Atendimento.
export const dynamic = 'force-dynamic';

export async function GET() {
  const g = await exigirAreaApi('atendimento');
  if ('bloqueio' in g) return g.bloqueio;
  const total = await contarNaoLidas(g.ctx.usuarioId ?? 0).catch(() => 0);
  return NextResponse.json({ ok: true, total });
}
