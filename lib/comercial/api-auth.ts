import type { NextRequest } from 'next/server';
import { autenticado } from './auth';

// Autorização para APIs de LEITURA de dados comerciais/financeiros.
// Aceita, nesta ordem: segredo da autonomia (?k= ou x-autonomia-key), chave do
// agente (x-crm-key) OU o cookie de sessão do site. Em produção (com AUTONOMIA_SECRET
// definida) isso FECHA o acesso anônimo; preserva integrações que usam as chaves.
export async function autorizadoLeitura(req: NextRequest): Promise<boolean> {
  const aut = process.env.AUTONOMIA_SECRET?.trim();
  if (aut && (req.nextUrl.searchParams.get('k') === aut || req.headers.get('x-autonomia-key') === aut)) return true;
  const crm = process.env.CRM_API_KEY?.trim();
  if (crm && req.headers.get('x-crm-key') === crm) return true;
  return autenticado();
}
