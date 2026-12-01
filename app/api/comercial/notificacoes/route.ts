import { NextRequest, NextResponse } from 'next/server';
import { checarChave } from '@/lib/crm/auth';
import { listar, responder } from '@/lib/comercial/notificacoes';

// Central de notificações/aprovações (base).
// GET  /api/comercial/notificacoes?status=&categoria=  -> lista
// POST /api/comercial/notificacoes  { id, opcao, comentario }  -> registra a resposta do dono
export async function GET(req: NextRequest) {
  const bloqueio = checarChave(req);
  if (bloqueio) return bloqueio;
  const sp = req.nextUrl.searchParams;
  try {
    const itens = await listar({ status: sp.get('status') ?? undefined, categoria: sp.get('categoria') ?? undefined });
    return NextResponse.json({ ok: true, itens });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const bloqueio = checarChave(req);
  if (bloqueio) return bloqueio;
  let body: { id?: number; opcao?: string; comentario?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, erro: 'json inválido' }, { status: 400 }); }
  if (!body.id || !body.opcao) return NextResponse.json({ ok: false, erro: 'id e opcao são obrigatórios' }, { status: 400 });
  try {
    const ok = await responder(body.id, body.opcao, body.comentario);
    return NextResponse.json({ ok });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
