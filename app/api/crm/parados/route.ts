import { NextRequest, NextResponse } from 'next/server';
import { negociosParados, atividadesVencidas } from '@/lib/crm/repo';
import { autorizadoLeitura } from '@/lib/comercial/api-auth';
export const dynamic = 'force-dynamic';
export async function GET(req: NextRequest) {
  if (!(await autorizadoLeitura(req))) return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  try { return NextResponse.json({ ok: true, negocios: await negociosParados(), atividades: await atividadesVencidas() }); }
  catch { return NextResponse.json({ ok: false, erro: 'banco indisponível' }, { status: 500 }); }
}
