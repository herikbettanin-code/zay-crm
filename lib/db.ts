import { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Conexão com o PostgreSQL do CRM. A string de conexão vem da variável DATABASE_URL
// (configurada no EasyPanel, no VPS, ou no .env.local no PC durante os testes). Nunca no código.
// Na primeira vez, aplica o schema.sql sozinho (idempotente: pode rodar de novo sem quebrar).

let pool: Pool | null = null;
let schemaAplicado = false;
let aplicando: Promise<void> | null = null;

export function getPool(): Pool {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não configurada. Veja o LEIA-ME.');
  pool = new Pool({
    connectionString: url,
    // Alguns provedores exigem SSL; ligue com DATABASE_SSL=1 se precisar.
    ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
    max: 5,
    idleTimeoutMillis: 30_000,
  });
  return pool;
}

/** Aplica os schemas uma vez por processo (cria as tabelas se não existirem).
 *  Base (schema.sql) + inteligência comercial (schema-comercial.sql).
 *  Ambos são ADITIVOS e idempotentes: só criam o que falta, nunca apagam. */
export async function ensureSchema(): Promise<void> {
  if (schemaAplicado) return;
  // Uma única aplicação por processo (evita corrida entre chamadas concorrentes no boot).
  if (!aplicando) aplicando = aplicarSchema();
  await aplicando;
}

async function aplicarSchema(): Promise<void> {
  // Lock de aviso do Postgres: serializa a criação do schema entre conexões/containers
  // (evita "tuple concurrently updated" quando dois containers sobem ao mesmo tempo no deploy).
  const client = await getPool().connect();
  try {
    await client.query('SELECT pg_advisory_lock(918273645)');
    const base = await readFile(path.join(process.cwd(), 'schema.sql'), 'utf8');
    await client.query(base);
    // Módulos opcionais: se o arquivo não existir, segue sem quebrar.
    for (const arquivo of ['schema-comercial.sql', 'schema-atendimento.sql', 'schema-admin.sql', 'schema-recarga.sql', 'schema-memoria.sql', 'schema-financeiro.sql', 'schema-usuarios.sql', 'schema-seguimentos.sql']) {
      try {
        const sql = await readFile(path.join(process.cwd(), arquivo), 'utf8');
        await client.query(sql);
      } catch (e) {
        if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
      }
    }
    schemaAplicado = true;
  } catch (e) {
    aplicando = null; // permite nova tentativa num próximo request se falhar
    throw e;
  } finally {
    try { await client.query('SELECT pg_advisory_unlock(918273645)'); } catch { /* ignore */ }
    client.release();
  }
}

/** Consulta com parâmetros ($1, $2, ...). Garante o schema na primeira chamada. */
export async function query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const res = await getPool().query(text, params);
  return res.rows as T[];
}

/** Uma linha só (ou null). */
export async function one<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}
