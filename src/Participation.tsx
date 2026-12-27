import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { acknowledgeCycle, getParticipation, joinPlan, pairInbox, readPairNotice, saveCycleCheckIn, updateCallPlan, type NoticeAction, type PairNotice, type Participation as State } from './firebase';
import { activities, type Activity } from './messages';
import { pairingMessages } from './pairing-messages';
import type { Locale } from './plan';
import type { Cycle, Program, ProgramPlan } from './programs';
import { PrayerCall } from './PrayerCall';
import { callMessages } from './call-messages';
import { PartnerThread } from './PartnerThread';
import { threadMessages } from './thread-messages';
import { PartnerCheckIn } from './PartnerCheckIn';
import { ActivityChecklist } from './ActivityChecklist';
import { updateAppBadge } from './pwa';

type Titles = Pick<Program, 'id' | 'title' | 'plans'>;

export function PairInbox({ locale, catalog, target, onOpen }: {
  locale: Locale; catalog: Titles[]; target: HTMLElement | null; onOpen: (notice: PairNotice) => void;
}) {
  const t = pairingMessages[locale];
  const calls = callMessages[locale];
  const chat = threadMessages[locale];
  const [notices, setNotices] = useState<PairNotice[]>();
  const [error, setError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [opened, setOpened] = useState<string>();
  const [expanded, setExpanded] = useState(() => new URLSearchParams(window.location.search).has('inbox'));
  const inboxId = useId();
  const inbox = useRef<HTMLDetailsElement>(null);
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
    function dismissActions(event: PointerEvent) {
      const menu = inbox.current?.querySelector<HTMLDetailsElement>('.inbox-actions[open]');
      if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener('pointerdown', dismissActions);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('pointerdown', dismissActions);
    };
  }, []);
  const visibleNotices = (notices ?? []).filter((notice) => notice.kind !== 'partner-upload');
  const unread = visibleNotices.filter((notice) => !notice.read).length;
  useEffect(() => {
    if (notices) updateAppBadge(unread);
  }, [notices, unread]);
  async function changeNotice(notice: PairNotice, action: NoticeAction) {
    setBusy(notice.id);
    setActionError(false);
    update.current += 1;
    try {
      const { data } = await readPairNotice({ id: notice.id, createdAt: notice.createdAt, action });
      update.current += 1;
      if (!data.changed) return;
      const matches = (item: PairNotice) => item.id === notice.id && item.createdAt === notice.createdAt;
      setNotices((previous) => action === 'delete'
        ? previous?.filter((item) => !matches(item))
        : previous?.map((item) => matches(item) ? { ...item, read: data.read } : item));
    } catch { setActionError(true); } finally { setBusy(undefined); }
  }
  return <>
    {target && createPortal(<button type="button" className="inbox-shortcut"
      aria-label={unread ? `${t.inbox}, ${t.unread(unread)}` : t.inbox}
      title={t.inbox} aria-controls={inboxId} aria-expanded={expanded}
      onClick={() => {
        const panel = inbox.current;
        if (!panel) return;
        setExpanded(true);
        panel.querySelector('summary')?.focus({ preventScroll: true });
        panel.scrollIntoView({ block: 'start' });
      }}>
      <span aria-hidden="true">✉︎</span>
      {unread > 0 && <span className="inbox-unread-dot" aria-hidden="true" />}
    </button>, target)}
    <details id={inboxId} ref={inbox} className="card account-panel pairing-inbox" open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary className="inbox-heading">{t.inbox} <span role="status">{t.unread(unread)}</span></summary>
    {error && <p role="alert">{t.unavailable}</p>}
    {actionError && <p role="alert">{t.unavailable}</p>}
    {!notices && !error && <p role="status">{t.loading}</p>}
    {notices && !visibleNotices.length && !error && <p>{t.emptyInbox}</p>}
    <ul className="inbox-list" role="list">{visibleNotices.map((notice) => {
      const program = catalog.find((item) => item.id === notice.programId);
      const plan = program?.plans.find((item) => item.id === notice.planId);
      const review = notice.kind === 'partner-check-in';
      const opensCycle = notice.kind === 'cycle-started' || notice.kind === 'plan-started' || notice.kind === 'first-pair-completed';
      let label: string;
      switch (notice.kind) {
        case 'paired': label = notice.partnerName ? t.pairedWithName(notice.partnerName) : t.pairedNotice; break;
        case 'pending': label = t.pendingNotice; break;
        case 'partner-message': label = chat.notice; break;
        case 'partner-check-in': label = t.completedNotice; break;
        case 'cycle-started': label = t.cycleStartedNotice; break;
        case 'plan-started': label = notice.partnerAssigned ? t.planStartedPaired : t.planStartedPending; break;
        case 'first-pair-completed': label = t.firstPairCompleted(notice.pairNames ?? []); break;
        case 'partner-upload': return null;
        default: label = calls[notice.kind];
      }
      const title = t.inboxTitles[notice.kind];
      const detailId = `${inboxId}-${notice.id}`;
      const isOpen = opened === notice.id;
      return <li key={notice.id} className="inbox-item" data-unread={!notice.read}>
        <button type="button" className="inbox-row" aria-expanded={isOpen} aria-controls={detailId}
          aria-label={notice.read ? title : `${title}, ${t.unreadNotice}`}
          aria-disabled={Boolean(busy && !isOpen && !notice.read)}
          onClick={() => {
            if (busy && !isOpen && !notice.read) return;
            setOpened(isOpen ? undefined : notice.id);
            if (!isOpen && !notice.read) void changeNotice(notice, 'read');
          }}>
          <span className="inbox-row-title">{title}</span>
          <span className="inbox-preview">{label}</span>
        </button>
        <details className="inbox-actions" name={`${inboxId}-actions`} onKeyDown={(event) => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary')?.focus();
          }
        }}>
          <summary aria-label={t.noticeActions(title)}>⋯</summary>
          <div className="inbox-actions-panel">
            {([notice.read ? 'unread' : 'read', 'delete'] as const).map((action) => <button type="button"
              key={action} aria-disabled={Boolean(busy)} onClick={(event) => {
                if (busy) return;
                const menu = event.currentTarget.closest('details');
                if (menu) menu.open = false;
                if (action === 'delete') inbox.current?.querySelector('summary')?.focus();
                else menu?.querySelector('summary')?.focus();
                void changeNotice(notice, action);
              }}>{action === 'delete' ? t.deleteNotice : action === 'read' ? t.markRead : t.markUnread}</button>)}
          </div>
        </details>
        <div id={detailId} className="inbox-detail" hidden={!isOpen}>
          <p>{label}</p>
          <small>{[plan?.title[locale], new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(notice.createdAt)].filter(Boolean).join(' · ')}</small>
          {notice.cycleId && plan && <button type="button" className="secondary" onClick={() => {
            setExpanded(false);
            onOpen(notice);
          }}>{opensCycle ? t.openCycle : review ? t.openReview : notice.kind === 'partner-message' ? chat.open : calls.open}</button>}
        </div>
      </li>;
    })}</ul>
    </details>
  </>;
}

export function Participation({ locale, program, plan, cycle, prior, callFocus, threadFocus, ownFocus, reviewFocus, planOpen }: {
  locale: Locale; program: Program; plan: ProgramPlan; cycle: Cycle; prior: Activity[]; callFocus?: number;
  threadFocus?: { request: number; pairId?: string; review: boolean }; ownFocus?: number; reviewFocus?: number; planOpen: boolean;
}) {
  const t = pairingMessages[locale];
  const calls = callMessages[locale];
  const [state, setState] = useState<State>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [callError, setCallError] = useState<'invalidTime' | 'changed' | 'unavailable'>();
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
  const visibleDone = optimistic ? activities.filter((item) => item === optimistic.activity ? optimistic.checked : done.includes(item)) : done;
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
      {(state.enrolled || prior.length > 0) && <section className="own-check-in" aria-label={t.checkIn}>
        <div className="check-in-heading">
          <h2 ref={ownHeading} tabIndex={-1}>{t.checkIn}</h2>
          <span className="progress" role="status">{t.activityCount(done.length)}</span>
        </div>
        {!archived && state.enrolled && !complete && <p>{t.checkInHelp}</p>}
        <ActivityChecklist locale={locale} done={visibleDone} confirmed={state.own?.confirmed ?? []} shared={Boolean(state.own?.shared)}
          disabled={busy || archived || !state.enrolled}
          onChange={(activity, checked) => void run(() => saveCycleCheckIn({ ...scope, activity, checked, prior, pairId: state.pairId }), { activity, checked })} />
        {!state.own && prior.length > 0 && !archived && <p>{t.legacy}</p>}
        {partner && <p role="status">{t.ownConfirmationCount(state.own?.confirmed.length ?? 0)}</p>}
        {partner && done.length > 0 && !state.own?.shared && !archived && <button type="button" disabled={busy}
          onClick={() => void run(() => saveCycleCheckIn({ ...scope, prior, pairId: state.pairId }))}>{t.share}</button>}
      </section>}
      {partner && pairId && <PartnerCheckIn key={`review:${pairId}`} locale={locale}
        name={partner.displayName} checkIn={partner.checkIn} busy={busy} archived={archived}
        focusRequest={reviewFocus ?? (focusReview ? threadFocus?.request : undefined)}
        onAcknowledge={(activity) => void run(() => acknowledgeCycle({ ...scope, pairId, activity }))} />}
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
      <PartnerThread {...scope} locale={locale} activePair={archived ? null : pairId ?? null}
        focusRequest={focusReview ? undefined : threadFocus?.request} focusPair={threadFocus?.pairId} />
    </>}
  </section>;
}
