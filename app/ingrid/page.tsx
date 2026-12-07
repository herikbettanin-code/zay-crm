import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { sessaoValida, COOKIE_NOME } from '@/lib/ingrid/sessao';
import { dadosPainel } from '@/lib/financeiro/painel';
import PainelCliente from './painel-cliente';

export const dynamic = 'force-dynamic';

export default async function IngridPainel() {
  const jar = await cookies();
  if (!sessaoValida(jar.get(COOKIE_NOME)?.value)) redirect('/ingrid/login');
  const dados = await dadosPainel();
  return <PainelCliente dados={dados} />;
}
