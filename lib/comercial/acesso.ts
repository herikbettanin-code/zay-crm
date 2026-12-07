import { createHmac, timingSafeEqual, scryptSync, randomBytes } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { query, one } from '@/lib/db';
import { autenticado as adminAutenticado } from './auth';

// Controle de acesso do CRM. Admin (Herik) = senha-mestra (cookie atual) → vê tudo.
// Funcionários = usuários individuais (crm_usuarios) com áreas liberadas, senha própria (scrypt),
// sessão assinada (cookie crm_user). Permissão verificada NO SERVIDOR em páginas, APIs e mídia.

export const AREAS = ['geral','funil','clientes','atendimento','tarefas','equipamentos','cruzamentos','oportunidades','marketing','desempenho','auditoria','config'] as const;
export type Area = typeof AREAS[number];

const COOKIE = 'crm_user';
const MAX_AGE = 60 * 60 * 24 * 7; // 7 dias

function segredoSessao(): string {
  return process.env.CRM_SESSION_SECRET?.trim() || process.env.CRM_SENHA?.trim() || process.env.AUTONOMIA_SECRET?.trim() || 'crm-dev-secret';
}

/* ---------- senha (scrypt, sem dependência nova) ---------- */
export function hashSenha(senha: string): string {
  const salt = randomBytes(16);
  const h = scryptSync(senha, salt, 64);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
export function conferirSenha(senha: string, guardado: string | null): boolean {
  if (!guardado) return false;
  const [alg, saltHex, hHex] = guardado.split('$');
  if (alg !== 'scrypt' || !saltHex || !hHex) return false;
  const h = scryptSync(senha, Buffer.from(saltHex, 'hex'), 64);
  const a = Buffer.from(hHex, 'hex');
  return a.length === h.length && timingSafeEqual(a, h);
}

/* ---------- sessão assinada do usuário ---------- */
function assinar(payload: string): string {
  return createHmac('sha256', segredoSessao()).update(payload).digest('hex');
}
function tokenSessao(id: number): string {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const base = `${id}.${exp}`;
  return `${base}.${assinar(base)}`;
}
function lerTokenSessao(tok: string | undefined): number | null {
  if (!tok) return null;
  const p = tok.split('.');
  if (p.length !== 3) return null;
  const [id, exp, mac] = p;
  const esperado = assinar(`${id}.${exp}`);
  const a = Buffer.from(mac), b = Buffer.from(esperado);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (Number(exp) * 1000 < Date.now()) return null;
  return Number(id) || null;
}

/* ---------- contexto de permissão ---------- */
export interface Contexto { admin: boolean; usuarioId: number | null; login: string; nome: string; areas: Set<string> }

/** Resolve quem está acessando e o que pode ver. null = não autenticado. */
export async function contexto(): Promise<Contexto | null> {
  // Admin pela senha-mestra (fluxo atual do Herik) → todas as áreas.
  if (await adminAutenticado()) {
    return { admin: true, usuarioId: null, login: 'admin', nome: 'Administrador', areas: new Set(AREAS) };
  }
  // Usuário individual.
  const tok = (await cookies()).get(COOKIE)?.value;
  const id = lerTokenSessao(tok);
  if (!id) return null;
  const u = await one<{ id: number; login: string; nome: string; ativo: boolean; admin: boolean }>(
    `SELECT id, login, nome, ativo, admin FROM crm_usuarios WHERE id=$1`, [id]);
  if (!u || !u.ativo) return null; // desativar = bloqueia na hora
  if (u.admin) return { admin: true, usuarioId: u.id, login: u.login, nome: u.nome, areas: new Set(AREAS) };
  const areas = await query<{ area: string }>(`SELECT area FROM crm_usuario_areas WHERE usuario_id=$1`, [id]);
  return { admin: false, usuarioId: u.id, login: u.login, nome: u.nome, areas: new Set(areas.map((a) => a.area)) };
}

export function podeArea(ctx: Contexto | null, area: Area): boolean {
  return !!ctx && (ctx.admin || ctx.areas.has(area));
}

/* ---------- guardas ---------- */
/** Página: exige a área; redireciona para /entrar (sem sessão) ou /sem-acesso (sem permissão). */
export async function exigirAreaPagina(area: Area): Promise<Contexto> {
  const ctx = await contexto();
  if (!ctx) redirect('/entrar');
  if (!podeArea(ctx, area)) redirect('/sem-acesso');
  return ctx;
}

/** API/mídia: devolve o contexto OU uma resposta 401/403 para curto-circuito. */
export async function exigirAreaApi(area: Area): Promise<{ ctx: Contexto } | { bloqueio: NextResponse }> {
  const ctx = await contexto();
  if (!ctx) return { bloqueio: NextResponse.json({ ok: false, erro: 'não autenticado' }, { status: 401 }) };
  if (!podeArea(ctx, area)) return { bloqueio: NextResponse.json({ ok: false, erro: 'sem permissão' }, { status: 403 }) };
  return { ctx };
}

/* ---------- login / logout individual ---------- */
export async function entrarUsuario(login: string, senha: string): Promise<{ ok: boolean; erro?: string }> {
  const u = await one<{ id: number; senha_hash: string | null; ativo: boolean }>(
    `SELECT id, senha_hash, ativo FROM crm_usuarios WHERE lower(login)=lower($1)`, [login.trim()]);
  if (!u || !u.ativo || !u.senha_hash) return { ok: false, erro: 'Login ou senha inválidos.' };
  if (!conferirSenha(senha, u.senha_hash)) return { ok: false, erro: 'Login ou senha inválidos.' };
  const proto = (await headers()).get('x-forwarded-proto') ?? '';
  const https = proto.split(',')[0].trim() === 'https';
  (await cookies()).set(COOKIE, tokenSessao(u.id), { httpOnly: true, sameSite: 'lax', secure: https, path: '/', maxAge: MAX_AGE });
  await registrarAcao(u.id, login, null, 'login', 'entrou no sistema');
  return { ok: true };
}
export async function sairUsuario(): Promise<void> {
  (await cookies()).delete({ name: COOKIE, path: '/' });
}

/* ---------- convites (criar a própria senha) ---------- */
export interface ConviteInfo { usuarioId: number; nome: string; login: string }
export async function validarConvite(token: string): Promise<ConviteInfo | null> {
  const c = await one<{ usuario_id: number; nome: string; login: string }>(
    `SELECT c.usuario_id, u.nome, u.login FROM crm_convites c JOIN crm_usuarios u ON u.id=c.usuario_id
     WHERE c.token=$1 AND c.usado=FALSE AND c.expira_em > now()`, [token]);
  return c ? { usuarioId: c.usuario_id, nome: c.nome, login: c.login } : null;
}
export async function usarConvite(token: string, senha: string): Promise<{ ok: boolean; erro?: string }> {
  if (senha.length < 6) return { ok: false, erro: 'A senha precisa ter ao menos 6 caracteres.' };
  const info = await validarConvite(token);
  if (!info) return { ok: false, erro: 'Convite inválido ou expirado.' };
  await query(`UPDATE crm_usuarios SET senha_hash=$2, ativo=TRUE WHERE id=$1`, [info.usuarioId, hashSenha(senha)]);
  await query(`UPDATE crm_convites SET usado=TRUE WHERE token=$1`, [token]);
  await registrarAcao(info.usuarioId, info.login, null, 'senha_criada', 'definiu a própria senha pelo convite');
  return { ok: true };
}

/* ---------- auditoria ---------- */
export async function registrarAcao(usuarioId: number | null, usuario: string, area: string | null, acao: string, detalhe?: string): Promise<void> {
  try { await query(`INSERT INTO crm_acoes (usuario_id, usuario, area, acao, detalhe) VALUES ($1,$2,$3,$4,$5)`, [usuarioId, usuario, area, acao, detalhe ?? null]); }
  catch { /* auditoria é best-effort, nunca quebra a ação */ }
}
