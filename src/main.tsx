import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import logo from '../docs/Open Bible, Walking Together.png';
import { activities, messages, type Activity } from './messages';
import { season, type Locale } from './plan';
import { Accounts } from './Accounts';
import { ProgramParticipant } from './ProgramParticipant';
import type { Cadence } from './programs';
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

function dateRange(locale: Locale, dates: [string, string], options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  return format.formatRange(new Date(dates[0]), new Date(dates[1]));
}

function CheckIn({ assignmentId, locale, uid, cadence = 'weekly' }: { assignmentId: string; locale: Locale; uid: string; cadence?: Cadence }) {
  const t = messages[locale];
  const key = `walk-together:check-in:${uid}:${assignmentId}`;
  const [done, setDone] = useState(() => {
    const stored = read(key)?.split(',') ?? [];
    return activities.filter((activity) => stored.includes(activity));
  });
  const [saved, setSaved] = useState(true);

  function toggle(activity: Activity, checked: boolean) {
    const next = checked ? [...done, activity] : done.filter((item) => item !== activity);
    setDone(next);
    setSaved(save(key, next.join(',')));
  }

  return (
    <section className="card check-in" aria-labelledby="check-in-title">
      <div className="check-in-heading">
        <h2 id="check-in-title">{cadence === 'weekly' ? t.checkIn : t.cycleCheckIn}</h2>
        <p className="progress" role="status">{t.progress(done.length)}</p>
      </div>
      <div className="tasks">
        {activities.map((activity) => (
          <label className="task" key={activity}>
            <input type="checkbox" checked={done.includes(activity)} onChange={(event) => toggle(activity, event.target.checked)} />
            <span><strong>{t.tasks[activity][0]}</strong><small>{t.tasks[activity][1]}</small></span>
          </label>
        ))}
      </div>
      <p className="storage" role="status">{saved ? t.local : t.storageError}</p>
    </section>
  );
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
          {(uid) => <ProgramParticipant key={uid} locale={locale} sample={<Participant uid={uid} locale={locale} />}
            earlierCheckIn={(id) => {
              const stored = read(`walk-together:check-in:${uid}:${id}`)?.split(',') ?? [];
              return activities.filter((activity) => stored.includes(activity));
            }} />}
        </Accounts>
      </main>
    </>
  );
}

function Participant({ uid, locale }: { uid: string; locale: Locale }) {
  const planKey = `walk-together:plan:${uid}`;
  const [planId, setPlanId] = useState(() => read(planKey));
  const plan = season.plans.find((item) => item.id === planId) ?? season.plans[0];
  const assignment = plan.assignments[0];
  const t = messages[locale];
  return (
    <>
        <h1>{season.title[locale]}</h1>
        <fieldset className="plans">
          <legend>{t.plans}</legend>
          <div className="plan-options">
            {season.plans.map((item) => (
              <label className="plan" key={item.id}>
                <input type="radio" name="plan" checked={plan.id === item.id} onChange={() => {
                  setPlanId(item.id);
                  save(planKey, item.id);
                }} />
                <span><small>{dateRange(locale, item.dates, { month: 'short' })}</small><strong>{item.theme[locale]}</strong></span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="weekly">
          <div className="context">
            <section className="assignment" aria-labelledby="assignment-title">
              <h2 id="assignment-title">{t.assignment}</h2>
              <ul>{assignment.references.map((reference) => <li key={reference}>{t.book} {reference}</li>)}</ul>
              <p>{dateRange(locale, assignment.dates, { month: 'short', day: 'numeric', year: 'numeric' })}</p>
            </section>
            <section className="card partner" aria-labelledby="partner-title">
              <h2 id="partner-title">{t.partner}</h2>
              <p><strong>{t[plan.pairing]}</strong></p>
              <p>{plan.pairing === 'paired' ? t.call : t.waiting}</p>
            </section>
          </div>
          <CheckIn key={assignment.id} assignmentId={assignment.id} locale={locale} uid={uid} />
        </div>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
