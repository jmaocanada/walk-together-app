import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '../docs/Open Bible, Walking Together.png';
import { activities, messages } from './messages';
import type { Locale } from './plan';
import { Accounts } from './Accounts';
import { ProgramParticipant } from './ProgramParticipant';
import { textSizes, themes, type Appearance } from './AppearanceSettings';
import './style.css';

declare const __APP_BUILD_ID__: string;

const localeKey = 'walk-together:locale';
const themeKey = 'walk-together:theme';
const textSizeKey = 'walk-together:text-size';

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function App() {
  const [menuTarget, setMenuTarget] = useState<HTMLDivElement | null>(null);
  const [inboxTarget, setInboxTarget] = useState<HTMLDivElement | null>(null);
  const [appearance, setAppearance] = useState<Appearance>(() => {
    const storedTheme = read(themeKey);
    const storedSize = read(textSizeKey);
    return {
      theme: themes.find((choice) => choice === storedTheme) ?? 'light',
      textSize: textSizes.find((choice) => choice === storedSize) ?? 'standard',
    };
  });
  const [locale, setLocale] = useState<Locale>(() => {
    const stored = read(localeKey);
    if (stored === 'en' || stored === 'zh-CN') return stored;
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  });
  const t = messages[locale];

  useEffect(() => {
    window.dispatchEvent(new Event('walk-together:rendered'));
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.textSize = appearance.textSize;
    if (appearance.theme !== 'system') {
      document.documentElement.dataset.theme = appearance.theme;
      return;
    }
    const device = window.matchMedia('(prefers-color-scheme: dark)');
    function followDevice() {
      document.documentElement.dataset.theme = device.matches ? 'dark' : 'light';
    }
    followDevice();
    device.addEventListener('change', followDevice);
    return () => device.removeEventListener('change', followDevice);
  }, [appearance]);

  function chooseAppearance(next: Appearance) {
    setAppearance(next);
    save(themeKey, next.theme);
    save(textSizeKey, next.textSize);
  }

  function chooseLocale(language: Locale) {
    setLocale(language);
    save(localeKey, language);
  }

  const loadPreferred = useCallback((language: Locale) => {
    if (!read(localeKey)) setLocale(language);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = t.app;
  }, [locale, t.app]);

  return (
    <>
      <header className="masthead">
        <div className="masthead-inner">
          <div className="brand"><img src={logo} width="48" height="48" alt="" /><span>{t.app}</span></div>
          <div className="masthead-actions"><div className="languages" role="group" aria-label={t.language}>
            {(['en', 'zh-CN'] as const).map((language) => (
              <button key={language} type="button" lang={language} aria-pressed={locale === language} onClick={() => chooseLocale(language)}>{language === 'en' ? 'English' : '简体中文'}</button>
            ))}
          </div><div ref={setInboxTarget} /><div ref={setMenuTarget} /></div>
        </div>
      </header>
      <main>
        <Accounts locale={locale} onLocale={chooseLocale} onPreferred={loadPreferred} menuTarget={menuTarget}
          appearance={appearance} onAppearance={chooseAppearance}>
          {(uid, history, onHome) => <ProgramParticipant key={`${uid}:${history}`} locale={locale} history={history} onHome={onHome} inboxTarget={inboxTarget}
            earlierCheckIn={(id) => {
              const stored = read(`walk-together:check-in:${uid}:${id}`)?.split(',') ?? [];
              return activities.filter((activity) => stored.includes(activity));
            }} />}
        </Accounts>
      </main>
      <footer className="app-footer">
        <small>{t.build} <code>{__APP_BUILD_ID__}</code></small>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
