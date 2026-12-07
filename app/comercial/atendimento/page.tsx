import { exigirAreaPagina } from '@/lib/comercial/acesso';
import Chat from './Chat';

// Atendimento comercial pelo CRM (estilo WhatsApp Web). Protegido pela área 'atendimento'.
export const dynamic = 'force-dynamic';

export default async function AtendimentoPage() {
  await exigirAreaPagina('atendimento');
  return (
    <>
      <header className="crm-head"><h1>Atendimento</h1></header>
      <Chat />
    </>
  );
}
