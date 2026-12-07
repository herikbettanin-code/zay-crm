import { exigirAreaPagina } from '@/lib/comercial/acesso';
import { funilKanban } from '@/lib/comercial/funil';
import Kanban from './Kanban';

// Funil comercial em Kanban (Fase 2). Protegido pela área 'funil'.
export const dynamic = 'force-dynamic';

export default async function FunilPage() {
  await exigirAreaPagina('funil');
  let etapas: Awaited<ReturnType<typeof funilKanban>> = [];
  try { etapas = await funilKanban(); } catch { /* banco indisponível */ }
  if (!etapas.length) {
    return (<><header className="crm-head"><h1>Funil comercial</h1></header><p className="crm-vazio">Sem etapas ou negócios para exibir.</p></>);
  }
  return <Kanban etapas={etapas} />;
}
