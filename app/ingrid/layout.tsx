import type { Metadata } from 'next';

// Título e ícone próprios do painel da Ingrid (sobrepõem o "CRM Truckfort" do layout raiz).
export const metadata: Metadata = {
  title: 'Ingrid | Diretoria Financeira',
};

export default function IngridLayout({ children }: { children: React.ReactNode }) {
  return children;
}
