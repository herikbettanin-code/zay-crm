import { NextRequest, NextResponse } from 'next/server';
import { checarChave } from '@/lib/crm/auth';
import { oportunidadeVirarTarefa } from '@/lib/comercial/repo';

// Transforma uma oportunidade do painel em tarefa comercial (responsável, prazo, acompanhamento).
// Protegida pela chave do CRM (igual às outras rotas de escrita).
export async function POST(req: NextRequest) {
  const bloqueio = checarChave(req);
  if (bloqueio) return bloqueio;

  let body: { empresa_id?: number; negocio_id?: number; descricao?: string; responsavel_id?: number; prazo?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, erro: 'json inválido' }, { status: 400 }); }
  if (!body.descricao) return NextResponse.json({ ok: false, erro: 'descricao é obrigatória' }, { status: 400 });

  try {
    const id = await oportunidadeVirarTarefa({
      empresa_id: body.empresa_id,
      negocio_id: body.negocio_id,
      descricao: body.descricao,
      responsavel_id: body.responsavel_id,
      prazo: body.prazo,
    });
    return NextResponse.json({ ok: true, id, duplicada: id === 0 });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
