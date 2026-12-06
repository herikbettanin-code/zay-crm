// Endpoint de TESTE/diagnóstico da geração de Pix (NÃO envia WhatsApp, NÃO paga).
// Protegido por segredo (?k=WA_WEBHOOK_SECRET). Só liga quando RECARGA_TEST=1 — desligar após validar.
// Uso: GET /api/recarga/testar?k=<segredo>&valor=300[&dbg=1]
import { NextRequest, NextResponse } from 'next/server';
import { gerarPixMeta } from '@/lib/recarga/gerar';
import { infoConexao } from '@/lib/recarga/navegador';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  if (process.env.RECARGA_TEST !== '1') {
    return NextResponse.json({ ok: false, erro: 'desligado (defina RECARGA_TEST=1 para habilitar)' }, { status: 404 });
  }
  const segredo = process.env.WA_WEBHOOK_SECRET?.trim();
  const k = req.nextUrl.searchParams.get('k');
  if (!segredo || k !== segredo) {
    return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  }
  const valor = Number(req.nextUrl.searchParams.get('valor') || '300');
  const dbg = req.nextUrl.searchParams.get('dbg') === '1';

  try {
    const r = await gerarPixMeta(valor, { diagnostico: dbg });
    // Não devolve o screenshot inteiro no JSON (fica enorme) — só indica tamanho.
    const screenshotLen = r.screenshotB64 ? r.screenshotB64.length : 0;
    return NextResponse.json({ conexao: infoConexao(), screenshotLen, ...r, screenshotB64: undefined });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : String(e), conexao: infoConexao() }, { status: 500 });
  }
}
