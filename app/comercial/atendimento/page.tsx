import { redirect } from 'next/navigation';
import { autenticado } from '@/lib/comercial/auth';
import Chat from './Chat';

// Atendimento comercial pelo CRM (estilo WhatsApp Web). Só com sessão válida.
export const dynamic = 'force-dynamic';

export default async function AtendimentoPage() {
  if (!(await autenticado())) redirect('/comercial/entrar');
  return <Chat />;
}
