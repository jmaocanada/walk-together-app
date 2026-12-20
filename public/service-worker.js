const offlineCache = 'walk-together-offline-v1';
const inbox = new URL('/?inbox=1', self.location.origin).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(offlineCache).then((cache) => cache.add(new Request('/offline.html', { cache: 'reload' }))));
  // This worker only intercepts navigations, so open pages can keep using their existing bundles.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  // Keep the shared fallback and the device's push preference available across updates.
  event.waitUntil(self.clients.claim());
});

async function navigate(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    return await fetch(request, { cache: 'no-store', signal: controller.signal });
  } catch {
    return (await caches.match('/offline.html', { cacheName: offlineCache })) ?? Response.error();
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate' || event.request.method !== 'GET') return;
  event.respondWith(navigate(event.request));
});

self.addEventListener('push', (event) => {
  let notification;
  try { notification = event.data?.json().data; } catch { return; }
  if (notification?.app !== 'walk-together' || !notification.title || !notification.body) return;
  event.waitUntil(caches.match('/device-push-enabled', { cacheName: 'walk-together-push' }).then(async (enabled) => {
    if (!enabled) return;
    const unread = typeof notification.unread === 'string' && /^\d+$/.test(notification.unread)
      ? Number(notification.unread) : NaN;
    await Promise.all([
      self.registration.showNotification(notification.title, {
        body: notification.body,
        icon: '/icon-192.png',
        tag: notification.tag,
      }),
      Number.isSafeInteger(unread)
        ? self.navigator.setAppBadge?.(unread).catch(() => {})
        : undefined,
    ]);
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const existing = windows.find((window) => window.url === inbox);
    return existing ? existing.focus() : self.clients.openWindow(inbox);
  }));
});
