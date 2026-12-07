import type { Metadata, Viewport } from 'next';
import './globals.css';
import AppChrome from './AppChrome';
import RegistrarSW from './RegistrarSW';
import { contexto } from '@/lib/comercial/acesso';

export const metadata: Metadata = {
  title: 'Truckfort CRM',
  description: 'CRM comercial da Truckfort, operado pela ZAY e pela equipe de vendas.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Truckfort CRM', statusBarStyle: 'default' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  themeColor: '#7a1f2b',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Casca global centralizada: menu lateral e identidade bordô para todas as páginas.
  // A permissão define quais áreas aparecem. Ingrid e telas de login renderizam sem a casca.
  let logado = false, nome = '', areas: string[] = [];
  try {
    const ctx = await contexto();
    if (ctx) { logado = true; nome = ctx.nome; areas = Array.from(ctx.areas); }
  } catch { /* banco indisponível: segue sem casca preenchida */ }

  return (
    <html lang="pt-BR">
      <body>
        <RegistrarSW />
        <AppChrome logado={logado} nome={nome} areas={areas}>{children}</AppChrome>
      </body>
    </html>
  );
}
