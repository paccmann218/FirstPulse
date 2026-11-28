// FirstSignal service worker: shows wrist alerts. On Android, Chrome notifications mirror to a paired Galaxy Watch.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'FirstSignal', body: event.data && event.data.text() }; }
  const urgent = data.priority === 'P1';
  event.waitUntil(self.registration.showNotification(data.title || 'FirstSignal alert', {
    body: data.body || '',
    tag: data.tag || undefined,
    renotify: true,
    requireInteraction: urgent,
    vibrate: urgent ? [400, 120, 400, 120, 800] : [200, 100, 200],
    icon: '/icon.svg',
    badge: '/icon.svg',
    timestamp: data.createdAtMs || Date.now(),
    data: { url: data.url || '/console' },
    actions: [{ action: 'open', title: 'Open' }],
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/console';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) { c.navigate(url); return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
