import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';

// Credencial ESPECÍFICA e restrita à integração com o Agency Machine.
// Separada da CRM_API_KEY: só serve para o endpoint de recebimento.
// Falha fechada: se AM_INTEGRACAO_KEY não estiver configurada, recusa (não abre em dev).
export function checarIntegracao(req: NextRequest): NextResponse | null {
  const esperada = process.env.AM_INTEGRACAO_KEY?.trim();
  if (!esperada) {
    return NextResponse.json({ ok: false, erro: 'integração não configurada (defina AM_INTEGRACAO_KEY)' }, { status: 503 });
  }
  const dada = req.headers.get('x-am-key') ?? '';
  const a = Buffer.from(dada), b = Buffer.from(esperada);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ ok: false, erro: 'não autorizado' }, { status: 401 });
  }
  return null;
}
