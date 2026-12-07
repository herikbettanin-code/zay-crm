import { NextRequest, NextResponse } from 'next/server';
import { exigirAreaApi } from '@/lib/comercial/acesso';
import { assumir, devolver, registrarEnvioVendedor, registrarEnvioMidiaVendedor, contatoDoNegocio, marcarNaoLida } from '@/lib/atendimento/repo';
import { enviarTexto, enviarMidia, evoConfigured } from '@/lib/agente/evolution';
import { subirObjeto, minioConfigured } from '@/lib/comercial/minio';

// Ações do atendimento: assumir, devolver e enviar mensagem pelo número comercial.
// Protegido pelo cookie do painel (rota sob /comercial).
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const g = await exigirAreaApi('atendimento');
  if ('bloqueio' in g) return g.bloqueio;
  const body = (await req.json().catch(() => null)) as { acao?: string; negocio_id?: number; texto?: string; base64?: string; mime?: string } | null;
  const acao = body?.acao;
  const negocioId = Number(body?.negocio_id);
  if (!negocioId || !acao) return NextResponse.json({ ok: false, erro: 'informe acao e negocio_id' }, { status: 400 });

  try {
    if (acao === 'assumir') { await assumir(negocioId); return NextResponse.json({ ok: true }); }
    if (acao === 'devolver') { await devolver(negocioId); return NextResponse.json({ ok: true }); }
    if (acao === 'marcar_nao_lida') { await marcarNaoLida(g.ctx.usuarioId ?? 0, negocioId); return NextResponse.json({ ok: true }); }
    if (acao === 'enviar') {
      const texto = String(body?.texto ?? '').trim();
      if (!texto) return NextResponse.json({ ok: false, erro: 'texto vazio' }, { status: 400 });
      const c = await contatoDoNegocio(negocioId);
      if (!c?.whatsapp) return NextResponse.json({ ok: false, erro: 'contato sem WhatsApp' }, { status: 400 });
      if (!evoConfigured()) return NextResponse.json({ ok: false, erro: 'WhatsApp comercial não conectado' }, { status: 503 });
      const env = await enviarTexto(c.whatsapp, texto);
      await registrarEnvioVendedor({
        negocioId, contatoId: c.contato_id ?? undefined, empresaId: c.empresa_id ?? undefined,
        remoteJid: c.remote_jid ?? undefined, messageId: env.messageId, texto,
      });
      return NextResponse.json({ ok: true, enviado: true, messageId: env.messageId ?? null });
    }
    if (acao === 'enviar_foto') {
      const base64 = String(body?.base64 ?? '');
      const mime = String(body?.mime ?? 'image/jpeg');
      const legenda = String(body?.texto ?? '').trim();
      if (!base64) return NextResponse.json({ ok: false, erro: 'imagem vazia' }, { status: 400 });
      const c = await contatoDoNegocio(negocioId);
      if (!c?.whatsapp) return NextResponse.json({ ok: false, erro: 'contato sem WhatsApp' }, { status: 400 });
      if (!evoConfigured()) return NextResponse.json({ ok: false, erro: 'WhatsApp comercial não conectado' }, { status: 503 });
      const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
      let objeto = '';
      if (minioConfigured()) {
        try {
          objeto = `atendimento/${negocioId}/env-${Date.now()}.${ext}`;
          await subirObjeto(objeto, Buffer.from(base64, 'base64'), mime);
        } catch { objeto = ''; }
      }
      const env = await enviarMidia(c.whatsapp, base64, `foto.${ext}`, legenda || undefined);
      await registrarEnvioMidiaVendedor({
        negocioId, contatoId: c.contato_id ?? undefined, empresaId: c.empresa_id ?? undefined,
        messageId: env.messageId, objeto, mime, legenda: legenda || undefined,
      });
      return NextResponse.json({ ok: true, enviado: true, messageId: env.messageId ?? null });
    }
    return NextResponse.json({ ok: false, erro: 'ação desconhecida' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
