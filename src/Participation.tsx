import { useEffect, useRef, useState } from 'react';
import { acknowledgeCycle, getParticipation, joinPlan, pairInbox, readPairNotice, saveCycleCheckIn, type PairNotice, type Participation as State } from './firebase';
import { activities, messages, type Activity } from './messages';
import { pairingMessages } from './pairing-messages';
import type { Locale } from './plan';
import type { Cycle, Program, ProgramPlan } from './programs';

type Titles = Pick<Program, 'id' | 'title' | 'plans'>;

export function PairInbox({ locale, catalog }: { locale: Locale; catalog: Titles[] }) {
  const t = pairingMessages[locale];
  const [notices, setNotices] = useState<PairNotice[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const update = useRef(0);
  useEffect(() => {
    let active = true;
    async function refresh() {
      const tick = update.current;
      try {
        const { data } = await pairInbox();
        if (active && tick === update.current) { setNotices(data); setError(false); }
      } catch {
        if (active && tick === update.current) setError(true);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const unread = notices.filter((notice) => !notice.read).length;
  return <details className="card account-panel pairing-inbox">
    <summary>{t.inbox} <span role="status">{t.unread(unread)}</span></summary>
    {error && <p role="alert">{t.unavailable}</p>}
    {!notices.length && !error && <p>{t.emptyInbox}</p>}
    <ul>{notices.map((notice) => {
      const program = catalog.find((item) => item.id === notice.programId);
      const plan = program?.plans.find((item) => item.id === notice.planId);
      return <li key={notice.id}>
        <strong>{notice.kind === 'paired' ? t.pairedNotice : t.pendingNotice}</strong>
        <small>{plan?.title[locale]} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(notice.createdAt)}</small>
        {!notice.read && <button type="button" className="secondary" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            await readPairNotice({ id: notice.id });
            update.current += 1;
            setNotices((previous) => previous.map((item) => item.id === notice.id ? { ...item, read: true } : item));
          } catch { setError(true); } finally { setBusy(false); }
        }}>{t.markRead}</button>}
      </li>;
    })}</ul>
  </details>;
}

export function Participation({ locale, program, plan, cycle, prior }: {
  locale: Locale; program: Program; plan: ProgramPlan; cycle: Cycle; prior: Activity[];
}) {
  const t = pairingMessages[locale];
  const m = messages[locale];
  const [state, setState] = useState<State>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [optimistic, setOptimistic] = useState<{ activity: Activity; checked: boolean }>();
  const mutating = useRef(false);
  const latest = useRef(0);
  const { id: programId } = program;
  const { id: planId } = plan;
  const { id: cycleId } = cycle;
  const scope = { programId, planId, cycleId };
  useEffect(() => {
    let active = true;
    async function poll() {
      if (mutating.current) return;
      const request = ++latest.current;
      try {
        const { data } = await getParticipation({ programId, planId, cycleId });
        if (active && request === latest.current) { setState(data); setError(false); }
      } catch {
        if (active && request === latest.current) setError(true);
      }
    }
    void poll();
    const timer = window.setInterval(poll, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [programId, planId, cycleId]);

  async function run(action: () => Promise<unknown>, change?: { activity: Activity; checked: boolean }) {
    mutating.current = true;
    setBusy(true);
    setError(false);
    setOptimistic(change);
    try {
      ++latest.current;
      await action();
      const request = ++latest.current;
      const { data } = await getParticipation(scope);
      if (request === latest.current) setState(data);
    } catch { setError(true); } finally { mutating.current = false; setOptimistic(undefined); setBusy(false); }
  }

  const archived = state?.archived ?? (program.status === 'archived');
  const done = state?.own?.done ?? prior;
  const partner = state?.partner;
  const pairId = state?.pairId;
  return <section className="card account-panel participation">
    {error && <div role="alert"><p>{t.unavailable}</p><button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {})}>{t.refresh}</button></div>}
    {!state && !error && <p role="status">{t.loading}</p>}
    {state && <>
      {archived && <p>{t.readOnly}</p>}
      {!state.enrolled && !archived && <><p>{t.joinHelp}</p><button type="button" disabled={busy} onClick={() => void run(() => joinPlan(scope))}>{t.join}</button></>}
      {state.enrolled && <div className="pair-status">
        <h2>{partner ? t.paired : t.pending}</h2>
        <p><strong>{t.yourCode}: </strong><code>{state.memberCode}</code></p>
        {partner ? <>
          {partner.displayName ? <p><strong>{t.partnerName}: </strong>{partner.displayName}</p> : <p>{t.nameMissing}</p>}
          <p>{t.call}</p>
        </> : <>
          <p>{t.pendingHelp}</p>
          {!archived && <button className="secondary" type="button" disabled={busy} onClick={() => void run(() => joinPlan(scope))}>{t.retryPair}</button>}
        </>}
      </div>}
      {(state.enrolled || prior.length > 0) && <>
        <h2>{t.checkIn}</h2>
        <div className="tasks">
          {activities.map((activity) => <label className="task" key={activity}>
            <input type="checkbox" checked={optimistic?.activity === activity ? optimistic.checked : done.includes(activity)} disabled={busy || archived || !state.enrolled}
              onChange={(event) => {
                const checked = event.target.checked;
                void run(() => saveCycleCheckIn({ ...scope, activity, checked, prior, pairId: state.pairId }), { activity, checked });
              }} />
            <span><strong>{m.tasks[activity][0]}</strong><small>{m.tasks[activity][1]}</small></span>
          </label>)}
        </div>
        {state.own ? <p>{t.saved}</p> : prior.length > 0 && !archived && <p>{t.legacy}</p>}
        {state.own?.acknowledged && <p>{t.acknowledgedByPartner}</p>}
        {partner && done.length > 0 && !state.own?.shared && !archived && <button type="button" disabled={busy}
          onClick={() => void run(() => saveCycleCheckIn({ ...scope, prior, pairId: state.pairId }))}>{t.share}</button>}
      </>}
      {partner && <div className="partner-progress">
        <h2>{t.theirCheckIn}</h2>
        {partner.checkIn.done.length ? <ul>{partner.checkIn.done.map((activity) => <li key={activity}>{m.tasks[activity][0]}</li>)}</ul> : <p>{t.none}</p>}
        {partner.checkIn.acknowledged && <p>{t.acknowledged}</p>}
        {!archived && pairId && partner.checkIn.done.length > 0 && !partner.checkIn.acknowledged &&
          <button type="button" disabled={busy} onClick={() => void run(() => acknowledgeCycle({ ...scope, pairId }))}>{t.acknowledge}</button>}
      </div>}
    </>}
  </section>;
}
