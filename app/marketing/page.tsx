import Painel from './painel';

// Painel de Anúncios (Meta Ads) — SÓ LEITURA. Acesso pelo login do site (cookie), sem senha na URL.
// O middleware já garante a sessão; aqui é só entregar o painel (componente cliente).
export const dynamic = 'force-dynamic';

export default function MarketingPage() {
  return <Painel />;
}
