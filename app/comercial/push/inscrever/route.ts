import { NextRequest, NextResponse } from 'next/server';
import { exigirAreaApi } from '@/lib/comercial/acesso';
import { salvarInscricao, vapidConfigured, type Inscricao } from '@/lib/push';

// Salva a inscrição de push do usuário atual (por usuário, respeitando permissão de atendimento).
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const g = await exigirAreaApi('atendimento');
  if ('bloqueio' in g) return g.bloqueio;
  if (!vapidConfigured()) return NextResponse.json({ ok: false, erro: 'push não configurado' }, { status: 503 });
  const sub = (await req.json().catch(() => null)) as Inscricao | null;
  if (!sub?.endpoint) return NextResponse.json({ ok: false, erro: 'inscrição inválida' }, { status: 400 });
  await salvarInscricao(g.ctx.usuarioId ?? 0, sub);
  return NextResponse.json({ ok: true });
}
