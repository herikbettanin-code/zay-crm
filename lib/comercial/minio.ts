import { createHash, createHmac } from 'node:crypto';

// MinIO/S3 em Node puro (sem dependência nova): links GET pré-assinados (SigV4) + upload.
// Assinatura validada contra o vetor oficial da AWS. O bucket NÃO fica público —
// só os links pré-assinados (com validade) funcionam. Credenciais só em env, nunca saem da VPS.

interface Cfg { endpoint: string; host: string; protocol: string; accessKey: string; secretKey: string; bucket: string; region: string; }

function cfg(): Cfg {
  const endpoint = (process.env.MINIO_ENDPOINT ?? '').trim();
  const accessKey = (process.env.MINIO_ACCESS_KEY ?? '').trim();
  const secretKey = (process.env.MINIO_SECRET_KEY ?? '').trim();
  const bucket = (process.env.MINIO_BUCKET ?? 'meta-criativos').trim();
  const region = (process.env.MINIO_REGION ?? 'us-east-1').trim();
  if (!endpoint || !accessKey || !secretKey) throw new Error('MinIO não configurado (MINIO_ENDPOINT/ACCESS_KEY/SECRET_KEY)');
  const u = new URL(endpoint);
  return { endpoint, host: u.host, protocol: u.protocol.replace(':', ''), accessKey, secretKey, bucket, region };
}

export function minioConfigured(): boolean {
  return !!(process.env.MINIO_ENDPOINT && process.env.MINIO_ACCESS_KEY && process.env.MINIO_SECRET_KEY);
}

const sha256hex = (d: Buffer | string) => createHash('sha256').update(d).digest('hex');
const hmac = (key: Buffer | string, d: string) => createHmac('sha256', key).update(d).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!*'()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = (p: string) => p.split('/').map(enc).join('/');
const amzNow = () => new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');

// URL pré-assinada (GET ou PUT). Só 'host' é assinado; payload = UNSIGNED-PAYLOAD.
function presign(method: 'GET' | 'PUT', path: string, expires: number): string {
  const c = cfg();
  const amzDate = amzNow();
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${c.region}/s3/aws4_request`;
  const q: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${c.accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(q).sort().map((k) => `${enc(k)}=${enc(q[k])}`).join('&');
  const canonicalRequest = [method, encPath(path), canonicalQuery, `host:${c.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + c.secretKey, dateStamp), c.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return `${c.protocol}://${c.host}${encPath(path)}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Garante que o bucket existe (cria se faltar). Idempotente. */
export async function garantirBucket(): Promise<void> {
  const c = cfg();
  const url = presign('PUT', `/${c.bucket}`, 120);
  const r = await fetch(url, { method: 'PUT' });
  // 200 = criado; 409 BucketAlreadyOwnedByYou = já existe → ok
  if (!r.ok && r.status !== 409) {
    const txt = await r.text().catch(() => '');
    if (!/BucketAlreadyOwnedByYou|BucketAlreadyExists/i.test(txt)) {
      throw new Error(`falha ao garantir bucket (${r.status}): ${txt.slice(0, 160)}`);
    }
  }
}

/** Sobe um objeto (PUT pré-assinado) com o Content-Type correto. */
export async function subirObjeto(objeto: string, bytes: Buffer, contentType: string): Promise<void> {
  const c = cfg();
  const url = presign('PUT', `/${c.bucket}/${objeto}`, 300);
  const r = await fetch(url, { method: 'PUT', body: bytes, headers: { 'content-type': contentType } });
  if (!r.ok) {
    const txt = await r.text().catch(() => '');
    throw new Error(`upload falhou (${r.status}): ${txt.slice(0, 160)}`);
  }
}

/** Link GET temporário (padrão 24 h). Só serve este objeto; não lista o bucket. */
export function linkTemporario(objeto: string, expiraSeg = 86400): string {
  const c = cfg();
  return presign('GET', `/${c.bucket}/${objeto}`, expiraSeg);
}
