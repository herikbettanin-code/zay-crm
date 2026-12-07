import Painel from './painel';
import { exigirAreaPagina } from '@/lib/comercial/acesso';

// Painel de Anúncios (Meta Ads) — SÓ LEITURA. Protegido pela área 'marketing' no servidor.
export const dynamic = 'force-dynamic';

export default async function MarketingPage() {
  await exigirAreaPagina('marketing');
  return <Painel />;
}
