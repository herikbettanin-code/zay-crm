import { NextRequest, NextResponse } from 'next/server';
import { checarIntegracao } from '@/lib/comercial/am-auth';
import { registrarOportunidade, analisarOportunidade } from '@/lib/financeiro/oportunidades';
import { enviarAoDono } from '@/lib/autonomia/alerta';

export const dynamic = 'force-dynamic';

// Recebe uma OPORTUNIDADE do Agency Machine (ex.: Espião) para a Ingrid avaliar.
// Reaproveita a MESMA credencial de integração do AM (x-am-key). O AM só ENVIA; nunca lê o financeiro pessoal.
// Fluxo: registra → Ingrid analisa (best-effort) → se recomendar seguir, avisa o Herik no WhatsApp.
export async function POST(req: NextRequest) {
  const bloqueio = checarIntegracao(req);
  if (bloqueio) return bloqueio;

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ ok: false, erro: 'JSON inválido' }, { status: 400 }); }

  const titulo = typeof body.titulo === 'string' ? body.titulo : '';
  if (!titulo.trim()) return NextResponse.json({ ok: false, erro: 'título obrigatório' }, { status: 400 });

  const capital = typeof body.capital === 'number' ? body.capital
    : (typeof body.capital === 'string' && body.capital.trim() ? Number(String(body.capital).replace(/[^\d.,]/g, '').replace(/\./g, '').replace(',', '.')) : null);

  try {
    const id = await registrarOportunidade({
      titulo,
      descricao: typeof body.descricao === 'string' ? body.descricao : undefined,
      capital: Number.isFinite(capital as number) ? (capital as number) : null,
      margem_estimada: typeof body.margem_estimada === 'string' ? body.margem_estimada : null,
      risco: typeof body.risco === 'string' ? body.risco : null,
      prazo_retorno: typeof body.prazo_retorno === 'string' ? body.prazo_retorno : null,
      fonte: typeof body.fonte === 'string' ? body.fonte : 'agency_machine',
      chave_unica: typeof body.chave_unica === 'string' ? body.chave_unica : null,
    });

    if (id == null) return NextResponse.json({ ok: true, status: 'duplicada' });

    const res = await analisarOportunidade(id).catch(() => null);
    // Avisa o Herik só quando vale a pena (recomendação de seguir) — evita notificação à toa.
    if (res && res.recomendacao === 'seguir') {
      await enviarAoDono(`💡 *Ingrid — oportunidade* (#${id}): ${titulo}\n${res.analise}\n\nMinha recomendação: avançar. Quer que eu detalhe?`).catch(() => null);
    }
    return NextResponse.json({ ok: true, status: 'registrada', id, recomendacao: res?.recomendacao ?? 'pendente' });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'falha' }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, servico: 'ingrid/oportunidade', dica: 'POST (x-am-key) {titulo, descricao, capital, margem_estimada, risco, prazo_retorno, chave_unica}' });
}
