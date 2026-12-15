import { app, auth, isStaging, registerPushDevice, unregisterPushDevice } from './firebase';
import { worker } from './pwa';
import type { Locale } from './plan';

const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
export const pushConfigured = isStaging && Boolean(vapidKey);
export const pushSupported = isSecureContext && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
const key = (uid: string) => `walk-together:push:${uid}`;

async function allowDelivery(enabled: boolean) {
  if (!('caches' in window)) return;
  const preferences = await caches.open('walk-together-push');
  if (enabled) await preferences.put('/device-push-enabled', new Response('yes'));
  else await preferences.delete('/device-push-enabled');
}

function savedDevice(uid: string) {
  try { return localStorage.getItem(key(uid)); } catch { return null; }
}

export function pushEnabled(uid: string) {
  return pushSupported && Notification.permission === 'granted' && Boolean(savedDevice(uid));
}

let pending: Promise<void> = Promise.resolve();

export function registerPush(uid: string, locale: Locale) {
  const operation = pending.catch(() => {}).then(async () => {
    if (auth.currentUser?.uid !== uid || !pushConfigured || !pushSupported || Notification.permission !== 'granted') {
      throw new Error('push-unavailable');
    }
    // Confirm the browser can remember the opt-out identifier before registering it.
    const previous = savedDevice(uid);
    localStorage.setItem(key(uid), previous ?? '');
    if (!(await worker)) throw new Error('push-unavailable');
    const registration = await navigator.serviceWorker.ready;
    const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
    if (!(await isSupported())) throw new Error('push-unavailable');
    const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
    if (!token || auth.currentUser?.uid !== uid) throw new Error('push-unavailable');
    const { data } = await registerPushDevice({ token, locale });
    localStorage.setItem(key(uid), data.id);
    await allowDelivery(true);
    if (previous && previous !== data.id) await unregisterPushDevice({ id: previous }).catch(() => {});
  });
  pending = operation;
  return operation;
}

export function stopPush(uid: string) {
  const operation = pending.catch(() => {}).then(async () => {
    const id = savedDevice(uid);
    if (!id) return;
    await allowDelivery(false).catch(() => {});
    localStorage.removeItem(key(uid));
    const server = unregisterPushDevice({ id });
    const browser = import('firebase/messaging').then(({ deleteToken, getMessaging }) => deleteToken(getMessaging(app)));
    const results = await Promise.allSettled([server, browser]);
    if (results.every((result) => result.status === 'rejected')) throw new Error('push-unavailable');
  });
  pending = operation;
  return operation;
}
