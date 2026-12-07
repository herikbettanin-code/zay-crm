// Service worker do Truckfort CRM (PWA). Instalação + Web Push.
// NÃO faz cache de dados sensíveis (apenas habilita instalação e recebe push).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Pass-through: sem cache de respostas (sem guardar dados do cliente no dispositivo).
self.addEventListener('fetch', () => {});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { corpo: e.data && e.data.text() }; }
  const titulo = d.titulo || 'Truckfort CRM';
  const corpo = d.corpo || 'Nova mensagem';
  const negocioId = d.negocioId || null;
  e.waitUntil(self.registration.showNotification(titulo, {
    body: corpo,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: negocioId ? ('conv-' + negocioId) : 'crm',   // colapsa por conversa (evita duplicadas)
    renotify: true,
    data: { negocioId, url: negocioId ? ('/comercial/atendimento?c=' + negocioId) : '/comercial/atendimento' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const data = e.notification.data || {};
  const url = data.url || '/comercial/atendimento';
  e.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of abertas) {
      if (c.url.includes('/comercial/atendimento')) { await c.focus(); c.postMessage({ tipo: 'abrir-conversa', negocioId: data.negocioId }); return; }
    }
    await self.clients.openWindow(url);
  })());
});
