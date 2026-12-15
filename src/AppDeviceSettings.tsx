import { useState, useSyncExternalStore } from 'react';
import type { Locale } from './plan';
import { canPromptInstallation, promptInstallation, watchInstallation } from './pwa';
import { pushConfigured, pushEnabled, pushSupported, registerPush, stopPush } from './push';

const messages = {
  en: {
    install: 'Install on this device',
    iphone: 'On iPhone or iPad, open this site in Safari. Tap Share, then Add to Home Screen.',
    android: 'On Android, use your browser’s Install app or Add to Home screen option.',
    push: 'Device notifications',
    summary: 'Get a notification when your partner checks in, sends a message, or proposes a call time. The alert keeps names, messages, and call times private.',
    unavailable: 'Notifications are unavailable on this site.',
    unsupported: 'On iPhone and iPad, open the installed Home Screen app on iOS or iPadOS 16.4 or later.',
    denied: 'Notifications are blocked. You can change access in your device or browser settings.',
    failed: 'Could not update notifications. Try again.',
    enabled: 'Notifications are on for this device.',
    enable: 'Enable notifications', disable: 'Turn off notifications',
  },
  'zh-CN': {
    install: '在此设备上安装',
    iphone: '在 iPhone 或 iPad 上，用 Safari 打开此网站。轻点「分享」，然后选择「添加到主屏幕」。',
    android: '在 Android 上，使用浏览器中的「安装应用」或「添加到主屏幕」。',
    push: '设备通知',
    summary: '祷伴打卡、发来私聊消息或建议通话时间时，您会收到通知。通知不会显示姓名、消息内容或通话时间。',
    unavailable: '此网站暂不提供设备通知。',
    unsupported: '在 iPhone 或 iPad 上，请使用 iOS 或 iPadOS 16.4 或更高版本，并从主屏幕打开已安装的应用。',
    denied: '通知已被阻止。您可以在设备或浏览器设置中更改权限。',
    failed: '无法更新通知设置，请重试。',
    enabled: '此设备已开启通知。',
    enable: '开启通知', disable: '关闭通知',
  },
};

export function InstallSettings({ locale }: { locale: Locale }) {
  const t = messages[locale];
  const canInstall = useSyncExternalStore(watchInstallation, canPromptInstallation);
  return <div className="device-settings">
    {canInstall && <button type="button" onClick={() => void promptInstallation().catch(() => {})}>{t.install}</button>}
    <p>{t.iphone}</p>
    <p>{t.android}</p>
  </div>;
}

export function PushSettings({ locale, uid }: { locale: Locale; uid: string }) {
  const t = messages[locale];
  const [enabled, setEnabled] = useState(() => pushEnabled(uid));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function toggle() {
    setBusy(true);
    setError(undefined);
    try {
      if (enabled) await stopPush(uid);
      else {
        if (await Notification.requestPermission() !== 'granted') {
          setError(t.denied);
          return;
        }
        await registerPush(uid, locale);
      }
      setEnabled(!enabled);
    } catch {
      if (enabled) setEnabled(pushEnabled(uid));
      setError(t.failed);
    } finally { setBusy(false); }
  }
  return <div className="device-settings">
    <p>{t.summary}</p>
    {!pushConfigured ? <p>{t.unavailable}</p> : !pushSupported ? <p>{t.unsupported}</p> : <>
      {enabled && <p role="status">{t.enabled}</p>}
      <button type="button" disabled={busy} onClick={() => void toggle()}>{enabled ? t.disable : t.enable}</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
