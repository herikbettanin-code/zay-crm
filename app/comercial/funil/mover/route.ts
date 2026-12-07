import { NextRequest, NextResponse } from 'next/server';
import { exigirAreaApi, registrarAcao } from '@/lib/comercial/acesso';
import { moverNegocio } from '@/lib/comercial/funil';

// Move um negócio entre etapas do funil. Protegido pela área 'funil' no servidor.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const g = await exigirAreaApi('funil');
  if ('bloqueio' in g) return g.bloqueio;
  const b = (await req.json().catch(() => null)) as { negocioId?: number; etapaId?: number } | null;
  const negocioId = Number(b?.negocioId); const etapaId = Number(b?.etapaId);
  if (!negocioId || !etapaId) return NextResponse.json({ ok: false, erro: 'dados inválidos' }, { status: 400 });
  const r = await moverNegocio(negocioId, etapaId);
  if (!r.ok) return NextResponse.json({ ok: false, erro: 'etapa inválida' }, { status: 400 });
  await registrarAcao(g.ctx.usuarioId ?? 0, g.ctx.login, 'funil', 'mover_negocio', `negócio ${negocioId} → ${r.etapa}`);
  return NextResponse.json({ ok: true });
}
