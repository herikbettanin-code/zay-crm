import { NextRequest, NextResponse } from 'next/server';
import { autorizadoLeitura } from '@/lib/comercial/api-auth';
import {
  evoConfigured, estadoConexao, conectarInstancia, criarInstancia, definirWebhook,
} from '@/lib/agente/evolution';

export const dynamic = 'force-dynamic';

// Conexão do WhatsApp COMERCIAL: mostra o QR para parear o novo número e o estado da conexão.
// Protegido pelo login do site (cookie) ou pelas chaves de autonomia. Não toca no número do Henrique.
// Abra em /api/wa/conectar (HTML, atualiza sozinho) ou /api/wa/conectar?format=json.

function imgSrc(b64: string): string {
  return b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;
}

function html(titulo: string, qr: string | null, estado: string, extra = ''): NextResponse {
  const corpo = qr
    ? `<img alt="QR" src="${imgSrc(qr)}" style="width:300px;height:300px;image-rendering:pixelated;border:1px solid #ddd;border-radius:12px"/>`
    : '';
  const page = `<!doctype html><html lang="pt-br"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Conectar WhatsApp comercial</title>
${estado === 'open' ? '' : '<meta http-equiv="refresh" content="6">'}
<style>:root{color-scheme:light dark}body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#fafafa}
.card{max-width:380px;text-align:center;padding:28px;border:1px solid #eee;border-radius:16px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.06)}
h1{font-size:18px;margin:0 0 6px}p{color:#555;font-size:14px;line-height:1.4}.estado{font-size:12px;color:#888;margin-top:12px}</style></head>
<body><div class="card"><h1>${titulo}</h1>${corpo ? `<p>${corpo}</p>` : ''}
<p>No celular do número novo: WhatsApp → <b>Aparelhos conectados</b> → <b>Conectar um aparelho</b> → aponte para o QR.</p>
${extra}<div class="estado">estado: ${estado} · a página atualiza sozinha</div></div></body></html>`;
  return new NextResponse(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export async function GET(req: NextRequest) {
  if (!(await autorizadoLeitura(req))) {
    return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  }
  const json = req.nextUrl.searchParams.get('format') === 'json';
  if (!evoConfigured()) {
    return json
      ? NextResponse.json({ ok: false, erro: 'EVOLUTION_* não configurado' }, { status: 503 })
      : html('WhatsApp comercial não configurado', null, 'sem-config');
  }

  // Garante o webhook apontando para o DOMÍNIO PÚBLICO (melhor-esforço; não derruba o fluxo se falhar).
  // Atrás do proxy do EasyPanel, req.nextUrl.origin vem como localhost — por isso usamos o host
  // encaminhado e NUNCA gravamos um host local (senão a Evolution entregaria em localhost).
  const secret = process.env.WA_WEBHOOK_SECRET?.trim();
  const publicBase = process.env.CRM_PUBLIC_URL?.trim().replace(/\/+$/, '');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host;
  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const base = publicBase || (host && !/localhost|127\.0\.0\.1/.test(host) ? `${proto}://${host}` : '');
  let webhookStatus = 0;
  if (base) {
    const webhookUrl = `${base}/api/wa/webhook${secret ? `?k=${secret}` : ''}`;
    try { webhookStatus = (await definirWebhook(webhookUrl)).status; } catch { /* segue */ }
  }

  let { state } = await estadoConexao();
  if (state == null) {
    try { await criarInstancia(); } catch { /* já existe */ }
    ({ state } = await estadoConexao());
  }

  if (state === 'open') {
    return json
      ? NextResponse.json({ ok: true, state, conectado: true, webhookStatus })
      : html('✅ WhatsApp comercial conectado', null, 'open');
  }

  let qrBase64: string | null = null;
  let pairing: string | null = null;
  try { ({ qrBase64, pairing } = await conectarInstancia()); } catch { /* segue */ }

  if (json) {
    return NextResponse.json({ ok: true, state: state ?? 'connecting', conectado: false, qr: qrBase64, pairing, webhookStatus });
  }
  const extra = pairing ? `<p>Ou use o código de pareamento: <b>${pairing}</b></p>` : '';
  return html('Escaneie para conectar', qrBase64, state ?? 'connecting', extra);
}
