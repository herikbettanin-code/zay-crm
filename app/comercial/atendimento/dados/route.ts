import { NextRequest, NextResponse } from 'next/server';
import { autenticado } from '@/lib/comercial/auth';
import { listarConversas, conversa } from '@/lib/atendimento/repo';

// Dados do atendimento (lista de conversas, ou uma conversa com ?id=).
// Fica sob /comercial → o cookie de sessão do painel vale aqui. Nada de segredo na resposta.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!(await autenticado())) return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  const id = req.nextUrl.searchParams.get('id');
  try {
    if (id) {
      const c = await conversa(Number(id));
      if (!c) return NextResponse.json({ ok: false, erro: 'conversa não encontrada' }, { status: 404 });
      return NextResponse.json({ ok: true, conversa: c });
    }
    const conversas = await listarConversas();
    return NextResponse.json({ ok: true, conversas });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
