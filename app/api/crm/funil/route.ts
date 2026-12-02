import { NextRequest, NextResponse } from 'next/server';
import { funil } from '@/lib/crm/repo';
import { autorizadoLeitura } from '@/lib/comercial/api-auth';
export const dynamic = 'force-dynamic';
export async function GET(req: NextRequest) {
  if (!(await autorizadoLeitura(req))) return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  try { return NextResponse.json({ ok: true, funil: await funil() }); }
  catch { return NextResponse.json({ ok: false, erro: 'banco indisponível' }, { status: 500 }); }
}
