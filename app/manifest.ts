import type { MetadataRoute } from 'next';

// Manifesto do PWA (servido em /manifest.webmanifest). Instala como "Truckfort CRM".
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Truckfort CRM',
    short_name: 'Truckfort',
    description: 'CRM comercial da Truckfort — atendimento e leads no celular.',
    start_url: '/comercial/atendimento',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#7a1f2b',
    lang: 'pt-BR',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
