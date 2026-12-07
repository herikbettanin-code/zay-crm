import { NextRequest, NextResponse } from 'next/server';

// Porta de entrada do CRM (edge). Deixa passar quem tem sessão VÁLIDA — admin (senha-mestra)
// OU usuário individual (cookie crm_user assinado). A autorização POR ÁREA é feita nas páginas
// e APIs (com o banco). Aqui só confirma que há sessão; sem ela, manda para /entrar.
// NÃO protege /api (integrações têm proteção própria), as telas de login/convite, nem /ingrid
// (que tem o próprio login confidencial).

const COOKIE_ADMIN = 'zay_comercial';
const COOKIE_USER = 'crm_user';
const LABEL = 'painel-comercial-v1';

function segredoAdmin(): string | null {
  return process.env.CRM_SENHA?.trim() || process.env.AUTONOMIA_SECRET?.trim() || null;
}
function segredoSessao(): string {
  return process.env.CRM_SESSION_SECRET?.trim() || process.env.CRM_SENHA?.trim() || process.env.AUTONOMIA_SECRET?.trim() || 'crm-dev-secret';
}

async function hmacHex(secret: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sessaoUsuarioValida(tok: string | undefined): Promise<boolean> {
  if (!tok) return false;
  const p = tok.split('.');
  if (p.length !== 3) return false;
  const [id, exp, mac] = p;
  if (Number(exp) * 1000 < Date.now()) return false;
  const esperado = await hmacHex(segredoSessao(), `${id}.${exp}`);
  return mac === esperado;
}

export async function middleware(req: NextRequest) {
  const secret = segredoAdmin();
  if (!secret) return NextResponse.next(); // dev sem senha → libera

  const admin = req.cookies.get(COOKIE_ADMIN)?.value;
  if (admin && admin === (await hmacHex(secret, LABEL))) return NextResponse.next();

  if (await sessaoUsuarioValida(req.cookies.get(COOKIE_USER)?.value)) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = '/entrar';
  url.search = '';
  url.searchParams.set('next', req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

// Protege tudo, menos: /api, estáticos, favicon, /ingrid (login próprio) e as telas de login/convite.
export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|ingrid|entrar|acesso|sem-acesso|comercial/entrar).*)'],
};
