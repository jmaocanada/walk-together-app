import { useCallback, useEffect, useRef, useState } from 'react';
import { CurrentCycleCard, type CycleDestination } from './CurrentCycleCard';
import { joinPlan, participantHome, type PairNotice, type ParticipantSchedule, type PlanScope, type ScriptureEdition } from './firebase';
import type { Activity } from './messages';
import { pairingMessages } from './pairing-messages';
import { participantMessages } from './participant-messages';
import type { Locale } from './plan';
import { programMessages } from './program-messages';
import { cycleDates } from './programs';
import { PairInbox, Participation } from './Participation';
import { ScriptureText } from './ScriptureText';
import { withStartupTimeout } from './startup';

type Selection = PlanScope & { cycleId: string; destination: CycleDestination; notice?: PairNotice; request: number };

export function ProgramParticipant({ locale, earlierCheckIn, history, onHome, inboxTarget }: {
  locale: Locale; earlierCheckIn: (id: string) => Activity[]; history: boolean; onHome: () => void; inboxTarget: HTMLElement | null;
}) {
  const t = participantMessages[locale];
  const p = programMessages[locale];
  const [schedule, setSchedule] = useState<ParticipantSchedule>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((count) => count + 1), []);
  const [selection, setSelection] = useState<Selection>();
  const [edition, setEdition] = useState<ScriptureEdition | ''>();
  const [joining, setJoining] = useState<string>();
  const [joinError, setJoinError] = useState(false);
  const revision = useRef(0);
  const focusRequest = useRef(0);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const historyReady = history && Boolean(schedule);
  const pageRequest = selection?.destination === 'cycle' && (!selection.notice ||
    ['cycle-started', 'plan-started', 'first-pair-completed'].includes(selection.notice.kind))
    ? selection.request : undefined;
  useEffect(() => {
    if (pageRequest || (!selection && (historyReady || focusRequest.current > 0))) pageTitle.current?.focus();
  }, [pageRequest, selection, historyReady]);

  useEffect(() => {
    let active = true;
    async function load() {
      const version = ++revision.current;
      try {
        const { data } = await withStartupTimeout(participantHome());
        if (active && version === revision.current) { setSchedule(data); setError(false); }
      } catch {
        if (active && version === revision.current) setError(true);
      }
    }
    void load();
    const timer = window.setInterval(load, 30000);
    function resume() {
      if (document.visibilityState === 'visible') void load();
    }
    document.addEventListener('visibilitychange', resume);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [attempt]);

  function open(scope: PlanScope, cycleId: string, destination: CycleDestination = 'cycle', notice?: PairNotice) {
    setSelection({ ...scope, cycleId, destination, notice, request: ++focusRequest.current });
  }

  async function join(scope: PlanScope) {
    setJoining(planKey(scope));
    setJoinError(false);
    try {
      await joinPlan(scope);
      ++revision.current;
      setSchedule((current) => current && ({
        ...current,
        plans: current.plans.map((plan) => planKey(plan) === planKey(scope) ? { ...plan, enrolled: true, active: true } : plan),
      }));
    } catch {
      setJoinError(true);
    } finally {
      refresh();
      setJoining(undefined);
    }
  }

  if (!schedule) return error ? <section className="card account-panel">
    <p role="alert">{p.unavailable}</p><button type="button" onClick={() => { setError(false); setAttempt(attempt + 1); }}>{p.retry}</button>
  </section> : <p role="status">{p.loading}</p>;

  const { programs, today } = schedule;
  const items = programs.flatMap((program) => program.plans.flatMap((plan) => {
    const scope = { programId: program.id, planId: plan.id };
    const membership = schedule.plans.find((row) => planKey(row) === planKey(scope));
    return membership ? [{ scope, membership, program, plan }] : [];
  }));
  const enrolled = items.filter(({ membership }) => membership.active && membership.visible);
  const current = enrolled.filter(({ plan }) => plan.start <= today);
  const upcoming = enrolled.filter(({ plan }) => plan.start > today);
  const available = items.filter(({ membership }) => !membership.enrolled && membership.visible);
  const previous = items.flatMap((item) => {
    if (!item.membership.enrolled) return [];
    const cycles = item.plan.cycles.filter((cycle) => cycle.start <= today && (!item.membership.open || !item.membership.active || cycle.end < today));
    return cycles.length ? [{ ...item, cycle: cycles.at(-1)! }] : [];
  });
  const selected = selection && items.find(({ scope }) => planKey(scope) === planKey(selection));
  const assignment = selected?.plan.cycles.find((cycle) => cycle.id === selection?.cycleId);
  const review = selection?.notice?.kind === 'partner-check-in';
  const thread = review || selection?.notice?.kind === 'partner-message';

  return <>
    {!history && (!selected || !assignment) && <h1 className="participant-title" ref={pageTitle} tabIndex={-1}>{current.length
      ? (current.length === 1 ? t.current : t.currentPlural) : upcoming.length ? t.upcoming : available.length ? t.available : t.welcome}</h1>}
    {selection && selected && assignment ? <>
      <div className="card account-panel participant-cycle-nav">
        <button className="secondary" type="button" onClick={() => { setSelection(undefined); refresh(); }}>{history ? t.history : t.home}</button>
        <div><small>{selected.program.title[locale]}</small><h1 ref={pageTitle} tabIndex={-1}>{selected.plan.title[locale]}</h1></div>
        <label>{p.cycle}<select value={assignment.id} onChange={(event) => open(selected.scope, event.target.value)}>
          {selected.plan.cycles.filter((cycle) => cycle.start <= today || cycle.id === assignment.id).map((cycle) => (
            <option key={cycle.id} value={cycle.id}>{p.unnamedCycle(selected.plan.cycles.indexOf(cycle) + 1)} · {cycleDates(locale, cycle.start, cycle.end)}</option>
          ))}
        </select></label>
      </div>
      <div className="weekly">
        <section className="assignment" aria-label={t.scripture}>
          <h2>{t.scripture}</h2>
          <p>{cycleDates(locale, assignment.start, assignment.end)}</p>
          <ScriptureText key={assignment.id} scope={{ ...selected.scope, cycleId: assignment.id }} references={assignment.references}
            locale={locale} edition={edition} onEdition={setEdition} />
        </section>
        <Participation key={`${planKey(selected.scope)}:${assignment.id}`} locale={locale} program={selected.program} plan={selected.plan} cycle={assignment}
          prior={earlierCheckIn(`${planKey(selected.scope)}:${assignment.id}`)} planOpen={selected.membership.open}
          ownFocus={selection.destination === 'own' ? selection.request : undefined}
          reviewFocus={selection.destination === 'review' ? selection.request : undefined}
          callFocus={selection.notice?.kind.startsWith('call-') ? selection.request : undefined}
          threadFocus={thread ? { request: selection.request, pairId: selection.notice?.threadId, review } : undefined} />
      </div>
    </> : history ? <section className="card account-panel cycle-history account-page">
      <button className="secondary" type="button" onClick={onHome}>{t.home}</button>
      <h1 ref={pageTitle} tabIndex={-1}>{t.history}</h1>
      {previous.length ? <ul>{previous.map(({ program, plan, scope, cycle }) => <li key={planKey(scope)}>
        <small>{program.title[locale]}</small>
        <button className="secondary" type="button" onClick={() => open(scope, cycle.id)}>{plan.title[locale]}</button>
      </li>)}</ul> : <p>{t.historyEmpty}</p>}
    </section> : <>
      {Number.isFinite(schedule.streak) && (current.length > 0 || schedule.streak > 0) && <div className="streak-summary">
        <p className="check-in-streak" role="status">{t.streak(schedule.streak)}</p>
        {schedule.streak === 0 && <small>{t.streakHelp}</small>}
      </div>}
      {error && <p role="alert">{p.unavailable}</p>}
      {joinError && <p role="alert">{t.joinFailed}</p>}
      {current.length > 0 && <div className="participant-home-grid">
        {current.map(({ program, plan, scope }) => {
          const cycle = plan.cycles.find((item) => item.start <= today && today <= item.end);
          return cycle ? <CurrentCycleCard key={`${planKey(scope)}:${cycle.id}`} program={program} plan={plan} cycle={cycle} locale={locale}
            prior={earlierCheckIn(`${planKey(scope)}:${cycle.id}`)}
            onCompletionChange={refresh}
            onOpen={(destination) => open(scope, cycle.id, destination)} />
            : <article key={planKey(scope)} className="card account-panel home-plan"><h2>{plan.title[locale]}</h2><p>{t.noCycle}</p></article>;
        })}
      </div>}
      {upcoming.length > 0 && <section>
        {current.length > 0 && <h2 className="home-section-heading">{t.upcoming}</h2>}
        <div className="participant-home-grid">
          {upcoming.map(({ program, plan, scope, membership }) => <article key={planKey(scope)} className="card account-panel home-plan">
            <div><small>{program.title[locale]}</small><h2>{plan.title[locale]}</h2><p>{cycleDates(locale, plan.start, plan.end)}</p></div>
            {membership.partnerName ? <p><strong>{pairingMessages[locale].partnerName}</strong> · {membership.partnerName}</p> : <p>{t.upcomingEnrolled}</p>}
          </article>)}
        </div>
      </section>}
      {available.length > 0 && <section>
        {enrolled.length > 0 && <h2 className="home-section-heading">{t.available}</h2>}
        <div className="participant-home-grid">
          {available.map(({ program, plan, scope }) => <article key={planKey(scope)} className="card account-panel home-plan">
            <div><small>{program.title[locale]}</small><h2>{plan.title[locale]}</h2><p>{cycleDates(locale, plan.start, plan.end)}</p></div>
            <button type="button" disabled={Boolean(joining)} onClick={() => void join(scope)}>{pairingMessages[locale].join}</button>
          </article>)}
        </div>
      </section>}
      {enrolled.length === 0 && available.length === 0 && <section className="card account-panel home-plan"><p>{t.wait}</p></section>}
    </>}
    {!history && <PairInbox locale={locale} catalog={programs} target={inboxTarget} onOpen={(notice) => {
      if (notice.cycleId) open({ programId: notice.programId, planId: notice.planId }, notice.cycleId, 'cycle', notice);
    }} />}
  </>;
}

function planKey(scope: PlanScope) {
  return `${scope.programId}:${scope.planId}`;
}
