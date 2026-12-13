import { useEffect, useState, type ReactNode } from 'react';
import { displayReference } from '../functions/scripture.mjs';
import { listPrograms } from './firebase';
import type { Locale } from './plan';
import { programMessages } from './program-messages';
import { cycleDates, type Cadence, type Program } from './programs';

export function ProgramParticipant({ locale, sample, checkIn }: {
  locale: Locale; sample: ReactNode; checkIn: (id: string, cadence: Cadence) => ReactNode;
}) {
  const t = programMessages[locale];
  const [catalog, setCatalog] = useState<Program[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [programId, setProgramId] = useState<string>();
  const [planId, setPlanId] = useState('');
  const [cycleId, setCycleId] = useState('');

  useEffect(() => {
    let active = true;
    listPrograms({}).then(({ data }) => { if (active) setCatalog(data); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [attempt]);
  if (!catalog) return error ? <section className="card account-panel">
    <p role="alert">{t.unavailable}</p><button type="button" onClick={() => { setError(false); setAttempt(attempt + 1); }}>{t.retry}</button>
  </section> : <p role="status">{t.loading}</p>;
  if (!catalog.length) return sample;

  const program = catalog.find((item) => item.id === programId) ?? catalog.find((item) => item.status === 'published') ?? catalog[0];
  const plan = program.plans.find((item) => item.id === planId) ?? program.plans[0];
  const assignment = plan.cycles.find((item) => item.id === cycleId) ?? plan.cycles[0];
  return <>
    <div className="card account-panel participant-picker">
      <label>{t.seasons}<select value={programId === 'sample' ? 'sample' : program.id} onChange={(event) => {
        setProgramId(event.target.value);
        setPlanId('');
        setCycleId('');
      }}>
        {catalog.map((item) => <option key={item.id} value={item.id}>{item.title[locale]}{item.status === 'archived' ? ` · ${t.archived}` : ''}</option>)}
        <option value="sample">{locale === 'en' ? 'Sample schedule' : '示例安排'}</option>
      </select></label>
    </div>
    {programId === 'sample' ? sample : <>
      <h1>{program.title[locale]}</h1>
      <div className="card account-panel program-fields participant-picker">
        <label>{t.plan}<select value={plan.id} onChange={(event) => { setPlanId(event.target.value); setCycleId(''); }}>
          {program.plans.map((item) => <option key={item.id} value={item.id}>{item.title[locale]}</option>)}
        </select></label>
        <label>{t.cycle}<select value={assignment.id} onChange={(event) => setCycleId(event.target.value)}>
          {plan.cycles.map((cycle, index) => <option key={cycle.id} value={cycle.id}>{t.unnamedCycle(index + 1)} · {cycleDates(locale, cycle.start, cycle.end)}</option>)}
        </select></label>
      </div>
      <div className="weekly">
        <section className="assignment" aria-label={t.passages}>
          <h2>{t.passages}</h2>
          <ul>{assignment.references.map((reference, index) => <li key={index}>{displayReference(reference, locale)}</li>)}</ul>
          <p>{cycleDates(locale, assignment.start, assignment.end)}</p>
        </section>
        {checkIn(`${program.id}:${plan.id}:${assignment.id}`, plan.cadence)}
      </div>
    </>}
  </>;
}
