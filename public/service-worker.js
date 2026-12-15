const offlineCache = 'walk-together-offline-v1';
const inbox = new URL('/?inbox=1', self.location.origin).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(offlineCache).then((cache) => cache.add('/offline.html')));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith('walk-together-offline-') && key !== offlineCache)
      .map((key) => caches.delete(key)))),
  ]));
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate' || event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request).catch(async () =>
    (await caches.match('/offline.html', { cacheName: offlineCache })) ?? Response.error()));
});

self.addEventListener('push', (event) => {
  let notification;
  try { notification = event.data?.json().data; } catch { return; }
  if (notification?.app !== 'walk-together' || !notification.title || !notification.body) return;
  event.waitUntil(caches.match('/device-push-enabled', { cacheName: 'walk-together-push' }).then((enabled) => {
    if (enabled) return self.registration.showNotification(notification.title, {
      body: notification.body,
      icon: '/icon-192.png',
      tag: notification.tag,
    });
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const existing = windows.find((window) => window.url === inbox);
    return existing ? existing.focus() : self.clients.openWindow(inbox);
  }));
});
