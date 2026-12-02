import { NextRequest, NextResponse } from 'next/server';

// Login único e persistente para TODO o site do CRM.
// Protege as páginas internas (funil, comercial, marketing e futuras) com o cookie de sessão.
// NÃO toca em /api (as integrações/webhooks mantêm a própria proteção) nem na página de login.
// Valida o mesmo token que o login grava (HMAC-SHA256 via Web Crypto — funciona em edge e Node).

const COOKIE = 'zay_comercial';
const LABEL = 'painel-comercial-v1';

function segredo(): string | null {
  return process.env.CRM_SENHA?.trim() || process.env.AUTONOMIA_SECRET?.trim() || null;
}

async function tokenEsperado(secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(LABEL));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function middleware(req: NextRequest) {
  const secret = segredo();
  if (!secret) return NextResponse.next(); // sem senha configurada (dev) → libera

  const cookie = req.cookies.get(COOKIE)?.value;
  if (cookie && cookie === (await tokenEsperado(secret))) return NextResponse.next();

  // Não autenticado → manda para o login, lembrando para onde a pessoa queria ir.
  const url = req.nextUrl.clone();
  const destino = req.nextUrl.pathname;
  url.pathname = '/comercial/entrar';
  url.search = '';
  url.searchParams.set('next', destino);
  return NextResponse.redirect(url);
}

// Protege tudo, menos: /api (integrações), estáticos do Next, favicon e a própria página de login.
export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|comercial/entrar).*)'],
};
