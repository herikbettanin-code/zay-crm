import { NextRequest, NextResponse } from 'next/server';
import { autenticado } from '@/lib/comercial/auth';
import { assumir, devolver, registrarEnvioVendedor, contatoDoNegocio } from '@/lib/atendimento/repo';
import { enviarTexto, evoConfigured } from '@/lib/agente/evolution';

// Ações do atendimento: assumir, devolver e enviar mensagem pelo número comercial.
// Protegido pelo cookie do painel (rota sob /comercial).
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!(await autenticado())) return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { acao?: string; negocio_id?: number; texto?: string } | null;
  const acao = body?.acao;
  const negocioId = Number(body?.negocio_id);
  if (!negocioId || !acao) return NextResponse.json({ ok: false, erro: 'informe acao e negocio_id' }, { status: 400 });

  try {
    if (acao === 'assumir') { await assumir(negocioId); return NextResponse.json({ ok: true }); }
    if (acao === 'devolver') { await devolver(negocioId); return NextResponse.json({ ok: true }); }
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
    return NextResponse.json({ ok: false, erro: 'ação desconhecida' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
