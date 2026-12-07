import { NextRequest, NextResponse } from 'next/server';
import { exigirAreaApi } from '@/lib/comercial/acesso';
import { listarConversas, conversa, marcarLida } from '@/lib/atendimento/repo';

// Dados do atendimento (lista de conversas, ou uma conversa com ?id=).
// Fica sob /comercial → o cookie de sessão do painel vale aqui. Nada de segredo na resposta.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const g = await exigirAreaApi('atendimento');
  if ('bloqueio' in g) return g.bloqueio;
  const uid = g.ctx.usuarioId ?? 0; // 0 = admin (leitura por usuário)
  const id = req.nextUrl.searchParams.get('id');
  try {
    if (id) {
      const c = await conversa(Number(id));
      if (!c) return NextResponse.json({ ok: false, erro: 'conversa não encontrada' }, { status: 404 });
      await marcarLida(uid, Number(id)).catch(() => {}); // abrir/ver a conversa = ler (só para este usuário)
      return NextResponse.json({ ok: true, conversa: c });
    }
    const conversas = await listarConversas(uid);
    return NextResponse.json({ ok: true, conversas });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
