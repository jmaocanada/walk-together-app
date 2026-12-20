type InstallPrompt = Event & { prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }> };
let installPrompt: InstallPrompt | undefined;
const listeners = new Set<() => void>();

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event as InstallPrompt;
  listeners.forEach((listener) => listener());
});

export const canPromptInstallation = () => Boolean(installPrompt);
export function watchInstallation(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function promptInstallation() {
  const prompt = installPrompt;
  installPrompt = undefined;
  listeners.forEach((listener) => listener());
  return (await prompt?.prompt())?.outcome;
}

export const worker = 'serviceWorker' in navigator && isSecureContext
  ? navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }).catch(() => undefined)
  : Promise.resolve(undefined);

export function updateAppBadge(unread: number) {
  void navigator.setAppBadge?.(unread).catch(() => {});
}

function checkForUpdate() {
  if (document.visibilityState === 'visible') {
    void worker.then((registration) => registration?.update()).catch(() => {});
  }
}

document.addEventListener('visibilitychange', checkForUpdate);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) checkForUpdate();
});
