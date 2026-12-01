import { NextRequest, NextResponse } from 'next/server';
import { checarIntegracao } from '@/lib/comercial/am-auth';
import { receberPacote } from '@/lib/comercial/receber';

// Recebimento automático de um pacote do Agency Machine.
// Recebe o JSON cru (o mesmo arquivo de am-para-zay/), valida, deduplica e cadastra.
// Confirma 'recebido' SOMENTE após o cadastro no CRM.
// Protegido por credencial PRÓPRIA da integração (x-am-key / AM_INTEGRACAO_KEY).
export async function POST(req: NextRequest) {
  const bloqueio = checarIntegracao(req);
  if (bloqueio) return bloqueio;

  const arquivo = req.nextUrl.searchParams.get('arquivo') ?? '';
  const raw = await req.text();
  if (!raw.trim()) return NextResponse.json({ ok: false, erro: 'corpo vazio' }, { status: 400 });

  try {
    const r = await receberPacote(raw, arquivo);
    // status http: recebido/duplicado = 200; rejeitado = 422 (não cadastrou nada)
    const http = r.status === 'rejeitado' ? 422 : 200;
    return NextResponse.json({ ok: r.status !== 'rejeitado', ...r }, { status: http });
  } catch (e) {
    // erro no cadastro: NÃO confirma recebido; o AM reenvia no próximo ciclo
    return NextResponse.json({ ok: false, status: 'erro', erro: e instanceof Error ? e.message : 'erro no cadastro' }, { status: 500 });
  }
}
