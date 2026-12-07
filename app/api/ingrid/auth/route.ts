import { NextRequest, NextResponse } from 'next/server';
import { verificarSenha, criarSessao, senhaConfigurada, COOKIE_NOME } from '@/lib/ingrid/sessao';

export const dynamic = 'force-dynamic';

// Login do painel da Ingrid. Senha vai no CORPO (nunca na URL). Cookie assinado httpOnly/secure.
export async function POST(req: NextRequest) {
  if (!senhaConfigurada()) {
    return NextResponse.json({ ok: false, erro: 'Painel ainda não configurado (defina INGRID_SENHA e INGRID_SESSION_SECRET no servidor).' }, { status: 503 });
  }
  let senha = '';
  try { senha = String(((await req.json()) as { senha?: unknown }).senha ?? ''); } catch { /* corpo inválido */ }
  if (!verificarSenha(senha)) {
    return NextResponse.json({ ok: false, erro: 'Senha incorreta.' }, { status: 401 });
  }
  const { valor, maxAgeSeg } = criarSessao();
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NOME, valor, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: maxAgeSeg });
  return res;
}

// Logout.
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE_NOME, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 });
  return res;
}
