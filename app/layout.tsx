import type { Metadata } from 'next';
import './globals.css';
import AppChrome from './AppChrome';
import { contexto } from '@/lib/comercial/acesso';

export const metadata: Metadata = {
  title: 'CRM Truckfort',
  description: 'CRM comercial da Truckfort, operado pela ZAY e pela equipe de vendas.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Casca global centralizada: o menu lateral e a identidade bordô valem para todas as páginas.
  // A permissão define quais áreas aparecem. Ingrid e telas de login renderizam sem a casca.
  let logado = false, nome = '', areas: string[] = [];
  try {
    const ctx = await contexto();
    if (ctx) { logado = true; nome = ctx.nome; areas = Array.from(ctx.areas); }
  } catch { /* banco indisponível: segue sem casca preenchida */ }

  return (
    <html lang="pt-BR">
      <body>
        <AppChrome logado={logado} nome={nome} areas={areas}>{children}</AppChrome>
      </body>
    </html>
  );
}
