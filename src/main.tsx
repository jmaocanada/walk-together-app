import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '../docs/Open Bible, Walking Together.png';
import { activities, messages } from './messages';
import type { Locale } from './plan';
import { Accounts } from './Accounts';
import { ProgramParticipant } from './ProgramParticipant';
import { TermsNotice } from './TermsNotice';
import { accountMessages } from './account-messages';
import './style.css';

const localeKey = 'walk-together:locale';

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
  const [locale, setLocale] = useState<Locale>(() => {
    const stored = read(localeKey);
    if (stored === 'en' || stored === 'zh-CN') return stored;
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  });
  const t = messages[locale];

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
          <div className="languages" role="group" aria-label={t.language}>
            {(['en', 'zh-CN'] as const).map((language) => (
              <button key={language} type="button" lang={language} aria-pressed={locale === language} onClick={() => chooseLocale(language)}>{language === 'en' ? 'English' : '简体中文'}</button>
            ))}
          </div>
        </div>
      </header>
      <main>
        <Accounts locale={locale} onLocale={chooseLocale} onPreferred={loadPreferred}>
          {(uid) => <ProgramParticipant key={uid} locale={locale}
            earlierCheckIn={(id) => {
              const stored = read(`walk-together:check-in:${uid}:${id}`)?.split(',') ?? [];
              return activities.filter((activity) => stored.includes(activity));
            }} />}
        </Accounts>
        <details className="terms-footer">
          <summary>{accountMessages[locale].termsTitle}</summary>
          <TermsNotice locale={locale} />
        </details>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
