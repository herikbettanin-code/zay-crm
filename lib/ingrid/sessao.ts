// Sessão do PAINEL exclusivo da INGRID. Proteção real (não só visual): cookie assinado (HMAC),
// httpOnly/secure, com expiração. Falha fechada se faltar segredo/senha. Senhas nunca vão em log/URL.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const COOKIE_NOME = 'ingrid_sessao';
const DURACAO_MS = 8 * 60 * 60 * 1000; // 8 horas

function segredo(): string {
  return process.env.INGRID_SESSION_SECRET?.trim() || '';
}

/** Painel só funciona com senha E segredo de sessão configurados (falha fechada). */
export function senhaConfigurada(): boolean {
  return !!(process.env.INGRID_SENHA && segredo());
}

function assinar(exp: string): string {
  return createHmac('sha256', segredo()).update(exp).digest('hex');
}

function comparaSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Confere a senha informada contra INGRID_SENHA (comparação de tempo constante). */
export function verificarSenha(senha: string): boolean {
  const esperada = process.env.INGRID_SENHA ?? '';
  if (!esperada || !senha) return false;
  return comparaSeguro(senha, esperada);
}

/** Cria o valor do cookie de sessão: "<expira_ms>.<hmac>". */
export function criarSessao(): { valor: string; maxAgeSeg: number } {
  const exp = String(Date.now() + DURACAO_MS);
  return { valor: `${exp}.${assinar(exp)}`, maxAgeSeg: Math.floor(DURACAO_MS / 1000) };
}

/** Valida o cookie: assinatura íntegra E não expirado. */
export function sessaoValida(valor: string | undefined | null): boolean {
  if (!valor || !segredo()) return false;
  const i = valor.indexOf('.');
  if (i < 0) return false;
  const exp = valor.slice(0, i);
  const sig = valor.slice(i + 1);
  if (!comparaSeguro(sig, assinar(exp))) return false;
  const expMs = parseInt(exp, 10);
  return Number.isFinite(expMs) && Date.now() < expMs;
}
