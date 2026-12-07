import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { sessaoValida, COOKIE_NOME } from '@/lib/ingrid/sessao';
import { aplicarStatusAcao } from '@/lib/financeiro/edicao';

export const dynamic = 'force-dynamic';

// Atualiza o status de uma ação do plano pelo painel (clique). Protegido pela sessão da Ingrid.
export async function POST(req: NextRequest) {
  const jar = await cookies();
  if (!sessaoValida(jar.get(COOKIE_NOME)?.value)) {
    return NextResponse.json({ ok: false, erro: 'não autenticado' }, { status: 401 });
  }
  let id = 0; let status = '';
  try {
    const b = (await req.json()) as { id?: unknown; status?: unknown };
    id = Number(b.id); status = String(b.status ?? '');
  } catch { /* corpo inválido */ }
  if (!id || !['pendente', 'andamento', 'feito'].includes(status)) {
    return NextResponse.json({ ok: false, erro: 'dados inválidos' }, { status: 400 });
  }
  const msg = await aplicarStatusAcao(id, status, 'painel').catch(() => '');
  return NextResponse.json({ ok: true, msg });
}
