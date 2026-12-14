import { useEffect, useRef, useState } from 'react';
import { acknowledgeCycle, getParticipation, joinPlan, pairInbox, readPairNotice, saveCycleCheckIn, sendPartnerMessage, updateCallPlan, type PairNotice, type Participation as State } from './firebase';
import { activities, messages, type Activity } from './messages';
import { pairingMessages } from './pairing-messages';
import type { Locale } from './plan';
import type { Cycle, Program, ProgramPlan } from './programs';
import { PrayerCall } from './PrayerCall';
import { callMessages } from './call-messages';
import { PartnerThread } from './PartnerThread';
import { threadMessages } from './thread-messages';
import { PartnerCheckIn } from './PartnerCheckIn';
import { PartnerAttachment } from './PartnerAttachment';

type Titles = Pick<Program, 'id' | 'title' | 'plans'>;

export function PairInbox({ locale, catalog, onOpen }: { locale: Locale; catalog: Titles[]; onOpen: (notice: PairNotice) => void }) {
  const t = pairingMessages[locale];
  const calls = callMessages[locale];
  const chat = threadMessages[locale];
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
  async function markRead(id: string) {
    setBusy(true);
    try {
      await readPairNotice({ id });
      update.current += 1;
      setNotices((previous) => previous.map((item) => item.id === id ? { ...item, read: true } : item));
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <details className="card account-panel pairing-inbox">
    <summary>{t.inbox} <span role="status">{t.unread(unread)}</span></summary>
    {error && <p role="alert">{t.unavailable}</p>}
    {!notices.length && !error && <p>{t.emptyInbox}</p>}
    <ul>{notices.map((notice) => {
      const program = catalog.find((item) => item.id === notice.programId);
      const plan = program?.plans.find((item) => item.id === notice.planId);
      const review = notice.kind === 'partner-check-in' || notice.kind === 'partner-upload';
      let label: string;
      switch (notice.kind) {
        case 'paired': label = t.pairedNotice; break;
        case 'pending': label = t.pendingNotice; break;
        case 'partner-message': label = chat.notice; break;
        case 'partner-check-in': label = t.completedNotice; break;
        case 'partner-upload': label = t.uploadNotice; break;
        default: label = calls[notice.kind];
      }
      return <li key={notice.id}>
        <strong>{label}</strong>
        <small>{plan?.title[locale]} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(notice.createdAt)}</small>
        {notice.cycleId && plan && <button type="button" className="secondary" disabled={busy && !notice.read} onClick={() => {
          onOpen(notice);
          if (!notice.read) void markRead(notice.id);
        }}>{review ? t.openReview : notice.kind === 'partner-message' ? chat.open : calls.open}</button>}
        {!notice.read && <button type="button" className="secondary" disabled={busy} onClick={() => void markRead(notice.id)}>{t.markRead}</button>}
      </li>;
    })}</ul>
  </details>;
}

export function Participation({ locale, program, plan, cycle, prior, callFocus, threadFocus, ownFocus, reviewFocus, planOpen }: {
  locale: Locale; program: Program; plan: ProgramPlan; cycle: Cycle; prior: Activity[]; callFocus?: number;
  threadFocus?: { request: number; pairId?: string; review: boolean }; ownFocus?: number; reviewFocus?: number; planOpen: boolean;
}) {
  const t = pairingMessages[locale];
  const m = messages[locale];
  const calls = callMessages[locale];
  const chat = threadMessages[locale];
  const [state, setState] = useState<State>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [callError, setCallError] = useState<'invalidTime' | 'changed' | 'unavailable'>();
  const [shared, setShared] = useState(0);
  const [attachmentPair, setAttachmentPair] = useState<string>();
  const [optimistic, setOptimistic] = useState<{ activity: Activity; checked: boolean }>();
  const mutating = useRef(false);
  const latest = useRef(0);
  const ownHeading = useRef<HTMLHeadingElement>(null);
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
  useEffect(() => {
    if (ownFocus && state?.enrolled) ownHeading.current?.focus();
  }, [ownFocus, state?.enrolled]);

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
  const complete = activities.every((activity) => done.includes(activity));
  const partner = state?.partner;
  const pairId = state?.pairId;
  const focusReview = threadFocus?.review && threadFocus.pairId === pairId;
  return <section className="card account-panel participation">
    {error && <div role="alert"><p>{t.unavailable}</p><button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {})}>{t.refresh}</button></div>}
    {!state && !error && <p role="status">{t.loading}</p>}
    {state && <>
      {archived && <p>{t.readOnly}</p>}
      {!state.enrolled && !archived && planOpen && <><p>{t.joinHelp}</p><button type="button" disabled={busy} onClick={() => void run(() => joinPlan(scope))}>{t.join}</button></>}
      {state.enrolled && <div className="pair-status">
        <h2>{partner ? t.paired : t.pending}</h2>
        <p><strong>{t.yourCode}: </strong><code>{state.memberCode}</code></p>
        {partner ? <>
          {partner.displayName ? <p><strong>{t.partnerName}: </strong>{partner.displayName}</p> : <p>{t.nameMissing}</p>}
          <p>{t.call}</p>
        </> : <>
          <p>{t.pendingHelp}</p>
          {!archived && planOpen && <button className="secondary" type="button" disabled={busy} onClick={() => void run(() => joinPlan(scope))}>{t.retryPair}</button>}
        </>}
      </div>}
      {(state.enrolled || prior.length > 0) && <section className="own-check-in">
        <div className="check-in-heading">
          <h2 ref={ownHeading} tabIndex={-1}>{t.checkIn}</h2>
          <span className="progress" role="status">{t.activityCount(done.length)}</span>
        </div>
        {!archived && state.enrolled && !complete && <p>{t.checkInHelp}</p>}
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
        {!state.own && prior.length > 0 && !archived && <p>{t.legacy}</p>}
        {state.own?.shared && complete && !state.own.acknowledged && !archived && <p className="share-confirmation" role="status">{t.yourCompletionShared}</p>}
        {state.own?.acknowledged && <p className="share-confirmation" role="status">{t.acknowledgedByPartner}</p>}
        {partner && done.length > 0 && !state.own?.shared && !archived && <button type="button" disabled={busy}
          onClick={() => void run(() => saveCycleCheckIn({ ...scope, prior, pairId: state.pairId }))}>{t.share}</button>}
        {partner && pairId && !archived && <details key={pairId} className="optional-share"
          onToggle={(event) => setAttachmentPair(event.currentTarget.open ? pairId : undefined)}>
          <summary>{chat.shareTitle}</summary>
          {attachmentPair === pairId && <PartnerAttachment locale={locale} partnerName={partner.displayName} onSend={async (kind, mime, base64) => {
            await sendPartnerMessage({ ...scope, pairId, kind, mime, base64 });
            setShared((count) => count + 1);
          }} />}
        </details>}
      </section>}
      {partner && pairId && <PartnerCheckIn key={`review:${pairId}`} scope={{ ...scope, pairId }} locale={locale}
        name={partner.displayName} checkIn={partner.checkIn} busy={busy} archived={archived}
        focusRequest={reviewFocus ?? (focusReview ? threadFocus?.request : undefined)}
        onAcknowledge={() => void run(() => acknowledgeCycle({ ...scope, pairId }))} />}
      {partner && pairId && <PrayerCall key={`call:${pairId}`} locale={locale} call={state.call} churchTimeZone={state.churchTimeZone}
        open={state.callSchedulingOpen} busy={busy} error={callError ? calls[callError] : ''} focusRequest={callFocus}
        onAction={async (action, startsAt) => {
          let saved = false;
          setCallError(undefined);
          await run(async () => {
            try {
              await updateCallPlan({ ...scope, action, startsAt, pairId, revision: state.call?.revision ?? 0 });
              saved = true;
            } catch (failure) {
              const detail = (failure as { message?: string }).message;
              setCallError(detail === 'call-outside-cycle' ? 'invalidTime' : detail === 'call-changed' || detail === 'pairing-changed' ? 'changed' : 'unavailable');
            }
          });
          return saved;
        }} />}
      <PartnerThread {...scope} locale={locale} activePair={archived ? null : pairId ?? null} shared={shared}
        focusRequest={focusReview ? undefined : threadFocus?.request} focusPair={threadFocus?.pairId} />
    </>}
  </section>;
}
