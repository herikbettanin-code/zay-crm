import { NextRequest, NextResponse } from 'next/server';
import { exigirAreaApi } from '@/lib/comercial/acesso';
import { one } from '@/lib/db';
import { linkTemporario, minioConfigured } from '@/lib/comercial/minio';

// Proxy de mídia do atendimento: URL ESTÁVEL por interação (?m=<id>) que redireciona para um
// link temporário fresco do MinIO. Estabilizar a URL evita recarregar a imagem a cada polling
// (bug que travava conversas com muitas fotos). Protegido pela área 'atendimento'.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const g = await exigirAreaApi('atendimento');
  if ('bloqueio' in g) return g.bloqueio;

  const id = Number(req.nextUrl.searchParams.get('m'));
  if (!id) return new NextResponse('parâmetro m obrigatório', { status: 400 });

  const row = await one<{ objeto: string | null; status: string | null }>(
    `SELECT anexo->>'objeto' AS objeto, anexo->>'status' AS status FROM interacoes WHERE id=$1`, [id]);
  if (!row?.objeto || row.status !== 'ok' || !minioConfigured()) {
    return new NextResponse('mídia indisponível', { status: 404 });
  }
  try {
    return NextResponse.redirect(linkTemporario(row.objeto, 3600));
  } catch {
    return new NextResponse('falha ao gerar link', { status: 502 });
  }
}
