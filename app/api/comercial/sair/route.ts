import { NextResponse } from 'next/server';
import { sairUsuario } from '@/lib/comercial/acesso';
import { sair as sairAdmin } from '@/lib/comercial/auth';

// Logout: limpa a sessão individual e, se houver, a de admin. Volta para o login.
export const dynamic = 'force-dynamic';

export async function POST() {
  try { await sairUsuario(); } catch { /* ignore */ }
  try { await sairAdmin(); } catch { /* ignore */ }
  return NextResponse.json({ ok: true });
}
