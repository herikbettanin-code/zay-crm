import { NextRequest, NextResponse } from 'next/server';
import { checarIntegracao } from '@/lib/comercial/am-auth';
import { garantirBucket, subirObjeto, linkTemporario, minioConfigured } from '@/lib/comercial/minio';

// Sobe UMA imagem no MinIO e devolve um link GET temporário (24 h).
// Credenciais só na VPS (env); nunca vão na resposta. Bucket não fica público.
// Protegido pela credencial da integração (x-am-key).
export const dynamic = 'force-dynamic';

const limparNome = (s: string) => s.replace(/[\\/]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

export async function POST(req: NextRequest) {
  const bloqueio = checarIntegracao(req);
  if (bloqueio) return bloqueio;
  if (!minioConfigured()) return NextResponse.json({ ok: false, erro: 'MinIO não configurado (defina MINIO_ENDPOINT/ACCESS_KEY/SECRET_KEY)' }, { status: 503 });

  const nomeBruto = req.nextUrl.searchParams.get('nome');
  if (!nomeBruto) return NextResponse.json({ ok: false, erro: 'parâmetro nome obrigatório' }, { status: 400 });
  const nome = limparNome(nomeBruto);
  const prefix = (req.nextUrl.searchParams.get('prefix') || new Date().toISOString().slice(0, 10)).replace(/[^a-zA-Z0-9/_-]/g, '');
  const ct = req.headers.get('content-type') || 'application/octet-stream';

  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length === 0) return NextResponse.json({ ok: false, erro: 'corpo vazio (sem imagem)' }, { status: 400 });

  try {
    await garantirBucket();
    const objeto = `${prefix}/${nome}`;
    await subirObjeto(objeto, bytes, ct);
    const url = linkTemporario(objeto, 86400);
    return NextResponse.json({ ok: true, nome, objeto, url, expira_horas: 24, bytes: bytes.length, content_type: ct });
  } catch (e) {
    return NextResponse.json({ ok: false, erro: e instanceof Error ? e.message : 'erro' }, { status: 500 });
  }
}
