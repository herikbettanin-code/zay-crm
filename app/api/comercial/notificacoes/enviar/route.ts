import { NextRequest, NextResponse } from 'next/server';
import { checarChave } from '@/lib/crm/auth';
import { enviarPendentes } from '@/lib/comercial/notif-whatsapp';

// Dispara o envio das notificações pendentes pelo WhatsApp do dono.
// Protegido pela chave do CRM. Depois, um agendador chama isto de tempos em tempos.
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const bloqueio = checarChave(req);
  if (bloqueio) return bloqueio;
  try {
    const r = await enviarPendentes();
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
