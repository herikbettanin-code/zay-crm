import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';

// Autenticação do painel comercial SEM expor senha na URL.
// Login por formulário (POST) → cookie httpOnly com um token derivado do segredo
// (o cookie NÃO guarda a senha em si). O painel só lê o cookie.

const COOKIE = 'zay_comercial';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 dias (sessão persistente)

// Senha do site: usa CRM_SENHA se existir (dedicada ao login, pode ser trocada à vontade),
// senão cai na AUTONOMIA_SECRET (compatibilidade). NUNCA altera a chave de integração.
function segredo(): string | null {
  return process.env.CRM_SENHA?.trim() || process.env.AUTONOMIA_SECRET?.trim() || null;
}

// token = HMAC-SHA256(rótulo fixo, segredo) em hex. Não revela o segredo.
function tokenFor(s: string): string {
  return createHmac('sha256', s).update('painel-comercial-v1').digest('hex');
}

function igual(a: string, b: string): boolean {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** True se o cookie de sessão do painel for válido. Em dev sem segredo definido, libera. */
export async function autenticado(): Promise<boolean> {
  const s = segredo();
  if (!s) return true; // dev local sem senha configurada
  const c = (await cookies()).get(COOKIE)?.value;
  return !!c && igual(c, tokenFor(s));
}

/** Confere a senha e, se bater, grava o cookie httpOnly. Retorna se entrou.
 *  O cookie só é "secure" quando a conexão é https (atrás do proxy do EasyPanel
 *  o esquema real vem em x-forwarded-proto). Assim funciona tanto em http quanto https. */
export async function entrar(senha: string): Promise<boolean> {
  const s = segredo();
  if (!s) return true;
  if (!igual(senha.trim(), s)) return false;
  const proto = (await headers()).get('x-forwarded-proto') ?? '';
  const https = proto.split(',')[0].trim() === 'https';
  (await cookies()).set(COOKIE, tokenFor(s), {
    httpOnly: true,
    sameSite: 'lax',
    secure: https,
    path: '/', // vale no site inteiro (funil, comercial, marketing e demais páginas)
    maxAge: MAX_AGE,
  });
  return true;
}

export async function sair(): Promise<void> {
  (await cookies()).delete({ name: COOKIE, path: '/' });
}
