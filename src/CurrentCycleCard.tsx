import { useEffect, useRef, useState } from 'react';
import { getParticipation, saveCycleCheckIn, type Participation } from './firebase';
import { activities, type Activity } from './messages';
import { ActivityChecklist } from './ActivityChecklist';
import { pairingMessages } from './pairing-messages';
import { participantMessages } from './participant-messages';
import { programMessages } from './program-messages';
import { cycleDates, type Cycle, type Program, type ProgramPlan } from './programs';
import type { Locale } from './plan';

export type CycleDestination = 'cycle' | 'own' | 'review';

export function CurrentCycleCard({ program, plan, cycle, locale, prior, onOpen }: {
  program: Program; plan: ProgramPlan; cycle: Cycle; locale: Locale; prior: Activity[]; onOpen: (destination: CycleDestination) => void;
}) {
  const t = participantMessages[locale];
  const [state, setState] = useState<Participation>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<{ activity: Activity; checked: boolean }>();
  const [saveFailed, setSaveFailed] = useState(false);
  const mutation = useRef({ busy: false, revision: 0 });
  const { id: programId } = program;
  const { id: planId } = plan;
  const { id: cycleId } = cycle;
  useEffect(() => {
    let active = true;
    let loading = false;
    async function refresh() {
      if (loading || mutation.current.busy) return;
      const revision = mutation.current.revision;
      loading = true;
      try {
        const { data } = await getParticipation({ programId, planId, cycleId });
        if (active && revision === mutation.current.revision) { setState(data); setFailed(false); }
      } catch {
        if (active && revision === mutation.current.revision) setFailed(true);
      } finally { loading = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [programId, planId, cycleId]);

  const own = state?.own;
  const done = own?.done ?? prior;
  const visibleDone = pending ? activities.filter((item) => item === pending.activity ? pending.checked : done.includes(item)) : done;
  const partner = state?.partner?.checkIn;
  const ownComplete = activities.every((activity) => done.includes(activity));
  const ownConfirmed = own?.confirmed ?? [];
  const ownAcknowledged = ownConfirmed.length === activities.length;
  const partnerAcknowledged = partner?.confirmed.length === activities.length;
  const needsReview = partner?.done.some((activity) => !partner.confirmed.includes(activity)) ?? false;
  const needsShare = Boolean(state?.partner && done.length && !own?.shared);
  const needsOwn = !ownComplete || needsShare;
  const showChecklist = Boolean(state?.enrolled && !state.archived && !ownAcknowledged);
  const status = ownAcknowledged && partnerAcknowledged ? 'bothChecked' : needsReview ? 'partnerSubmitted'
    : ownAcknowledged ? 'partnerChecked' : ownComplete && !needsOwn ? 'submitted'
    : done.length ? 'inProgress' : partnerAcknowledged ? 'yourTurn' : 'allOutstanding';
  const message = status === 'bothChecked' ? t.complete : needsReview ? t.canReview
    : status === 'partnerChecked' ? t.checkedByPartner
    : ownComplete && !state?.partner ? t.savedPending
    : needsShare ? t.sharePrevious
    : status === 'submitted' ? (partnerAcknowledged ? t.waitingReview : t.waitingSubmit) : t.outstanding;

  async function check(activity: Activity, checked: boolean) {
    if (!state || mutation.current.busy) return;
    mutation.current.busy = true;
    mutation.current.revision++;
    setPending({ activity, checked });
    setSaveFailed(false);
    try {
      const scope = { programId, planId, cycleId };
      const save = (pairId: string | null) => saveCycleCheckIn({ ...scope, activity, checked, prior, pairId });
      let current = state;
      const { data } = await save(current.pairId).catch(async (error: unknown) => {
        if ((error as { message?: string })?.message !== 'pairing-changed') throw error;
        current = (await getParticipation(scope)).data;
        setState(current);
        return save(current.pairId);
      });
      setState({ ...current, own: data });
    } catch {
      setSaveFailed(true);
    } finally {
      mutation.current.busy = false;
      setPending(undefined);
    }
  }

  return <article className="card account-panel home-plan">
    <div>
      <small>{program.title[locale]}</small>
      <h2>{plan.title[locale]}</h2>
      <p>{cycleDates(locale, cycle.start, cycle.end)}</p>
    </div>
    {failed ? <p role="alert">{programMessages[locale].unavailable}</p> : state ? <>
      <strong className="cycle-state" data-state={status}>{t[status]}</strong>
      <p>{message}</p>
      <small role="status">{t.yourProgress(done.length)}{!state.partner && !ownComplete ? ` · ${t.waitingPair}` : ''}</small>
      <small>{pairingMessages[locale].confirmationCount(ownConfirmed.length)}</small>
      {showChecklist && <ActivityChecklist locale={locale} done={visibleDone} confirmed={ownConfirmed}
        shared={Boolean(own?.shared)} disabled={Boolean(pending)} onChange={check} />}
      {saveFailed && <p role="alert">{pairingMessages[locale].unavailable}</p>}
    </> : <p role="status">{t.refreshing}</p>}
    <div className="home-actions">
      {!failed && state && needsReview && <button type="button" onClick={() => onOpen('review')}>{t.review}</button>}
      {!failed && state && (needsShare || (needsOwn && !showChecklist)) && <button type="button" className={needsReview ? 'secondary' : undefined} onClick={() => onOpen('own')}>{t.activities}</button>}
      <button type="button" className="secondary" onClick={() => onOpen('cycle')}>{t.open}</button>
    </div>
  </article>;
}
