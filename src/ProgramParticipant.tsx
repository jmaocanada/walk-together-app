import { useEffect, useState, type ReactNode } from 'react';
import { listPrograms, type ScriptureEdition } from './firebase';
import type { Locale } from './plan';
import { programMessages } from './program-messages';
import { cycleDates, type Program } from './programs';
import { PairInbox, Participation } from './Participation';
import type { Activity } from './messages';
import { ScriptureText } from './ScriptureText';

export function ProgramParticipant({ locale, sample, earlierCheckIn }: {
  locale: Locale; sample: ReactNode; earlierCheckIn: (id: string) => Activity[];
}) {
  const t = programMessages[locale];
  const [catalog, setCatalog] = useState<Program[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [programId, setProgramId] = useState<string>();
  const [planId, setPlanId] = useState('');
  const [cycleId, setCycleId] = useState('');
  const [callFocus, setCallFocus] = useState<{ id: string; request: number }>();
  const [threadFocus, setThreadFocus] = useState<{ id: string; pairId?: string; request: number }>();
  const [edition, setEdition] = useState<ScriptureEdition | ''>('');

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
  const assignmentId = `${program.id}:${plan.id}:${assignment.id}`;
  return <>
    <PairInbox locale={locale} catalog={catalog} onOpen={(notice) => {
      setProgramId(notice.programId);
      setPlanId(notice.planId);
      setCycleId(notice.cycleId ?? '');
      if (notice.cycleId) {
        const id = `${notice.programId}:${notice.planId}:${notice.cycleId}`;
        if (notice.kind === 'partner-message') setThreadFocus((previous) => ({ id, pairId: notice.threadId, request: (previous?.request ?? 0) + 1 }));
        else setCallFocus((previous) => ({ id, request: (previous?.request ?? 0) + 1 }));
      }
    }} />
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
          <p>{cycleDates(locale, assignment.start, assignment.end)}</p>
          <ScriptureText key={assignmentId} programId={program.id} planId={plan.id} cycle={assignment} locale={locale} edition={edition} onEdition={setEdition} />
        </section>
        <Participation key={assignmentId} locale={locale} program={program} plan={plan} cycle={assignment}
          prior={earlierCheckIn(assignmentId)} callFocus={callFocus?.id === assignmentId ? callFocus.request : undefined}
          threadFocus={threadFocus?.id === assignmentId ? threadFocus : undefined} />
      </div>
    </>}
  </>;
}
