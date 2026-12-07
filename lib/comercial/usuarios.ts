import { randomBytes } from 'node:crypto';
import { query, one } from '@/lib/db';

// Administração de usuários do CRM (só o admin usa). Reaproveita crm_usuarios/áreas/convites/ações.

export interface UsuarioAdmin { id: number; nome: string; login: string; admin: boolean; ativo: boolean; tem_senha: boolean; areas: string[]; criado_em: string }

export async function listarUsuarios(): Promise<UsuarioAdmin[]> {
  const us = await query<{ id: number; nome: string; login: string; admin: boolean; ativo: boolean; tem_senha: boolean; criado_em: string }>(
    `SELECT id, nome, login, admin, ativo, (senha_hash IS NOT NULL) AS tem_senha,
            to_char(criado_em AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY') AS criado_em
     FROM crm_usuarios ORDER BY admin DESC, nome`);
  const areas = await query<{ usuario_id: number; area: string }>(`SELECT usuario_id, area FROM crm_usuario_areas`);
  return us.map((u) => ({ ...u, areas: areas.filter((a) => a.usuario_id === u.id).map((a) => a.area) }));
}

/** Cria usuário (inativo, sem senha) + áreas + convite de uso único. Retorna o token do convite. */
export async function criarUsuario(nome: string, login: string, areas: string[]): Promise<{ usuarioId: number; token: string }> {
  const u = await one<{ id: number }>(
    `INSERT INTO crm_usuarios (nome, login, admin, ativo) VALUES ($1, lower($2), FALSE, FALSE) RETURNING id`,
    [nome.trim(), login.trim()]);
  const usuarioId = u!.id;
  await definirAreas(usuarioId, areas);
  const token = await gerarConvite(usuarioId);
  return { usuarioId, token };
}

/** Novo convite (uso único, 30 dias). Invalida convites anteriores não usados do mesmo usuário. */
export async function gerarConvite(usuarioId: number): Promise<string> {
  await query(`UPDATE crm_convites SET usado=TRUE WHERE usuario_id=$1 AND usado=FALSE`, [usuarioId]);
  const token = randomBytes(24).toString('base64url');
  await query(`INSERT INTO crm_convites (token, usuario_id, expira_em) VALUES ($1,$2, now() + interval '30 days')`, [token, usuarioId]);
  return token;
}

export async function definirAreas(usuarioId: number, areas: string[]): Promise<void> {
  await query(`DELETE FROM crm_usuario_areas WHERE usuario_id=$1`, [usuarioId]);
  for (const a of areas) {
    await query(`INSERT INTO crm_usuario_areas (usuario_id, area) VALUES ($1,$2) ON CONFLICT (usuario_id, area) DO NOTHING`, [usuarioId, a]);
  }
}

export async function definirAtivo(usuarioId: number, ativo: boolean): Promise<void> {
  await query(`UPDATE crm_usuarios SET ativo=$2 WHERE id=$1 AND admin=FALSE`, [usuarioId, ativo]);
}

export async function conviteAtivo(usuarioId: number): Promise<string | null> {
  const c = await one<{ token: string }>(
    `SELECT token FROM crm_convites WHERE usuario_id=$1 AND usado=FALSE AND expira_em > now() ORDER BY criado_em DESC LIMIT 1`, [usuarioId]);
  return c?.token ?? null;
}

export interface AcaoLog { usuario: string | null; area: string | null; acao: string; detalhe: string | null; data: string }
export async function listarAcoes(limite = 50): Promise<AcaoLog[]> {
  return await query<AcaoLog>(
    `SELECT usuario, area, acao, detalhe,
            to_char(criado_em AT TIME ZONE 'America/Sao_Paulo','DD/MM HH24:MI') AS data
     FROM crm_acoes ORDER BY criado_em DESC LIMIT $1`, [limite]);
}
