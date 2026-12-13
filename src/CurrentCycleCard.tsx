import { useEffect, useState } from 'react';
import { getParticipation, type Participation } from './firebase';
import { activities } from './messages';
import { participantMessages } from './participant-messages';
import { programMessages } from './program-messages';
import { cycleDates, type Cycle, type Program, type ProgramPlan } from './programs';
import type { Locale } from './plan';

export type CycleDestination = 'cycle' | 'own' | 'review';

export function CurrentCycleCard({ program, plan, cycle, locale, onOpen }: {
  program: Program; plan: ProgramPlan; cycle: Cycle; locale: Locale; onOpen: (destination: CycleDestination) => void;
}) {
  const t = participantMessages[locale];
  const [state, setState] = useState<Participation>();
  const [failed, setFailed] = useState(false);
  const { id: programId } = program;
  const { id: planId } = plan;
  const { id: cycleId } = cycle;
  useEffect(() => {
    let active = true;
    let loading = false;
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const { data } = await getParticipation({ programId, planId, cycleId });
        if (active) { setState(data); setFailed(false); }
      } catch {
        if (active) setFailed(true);
      } finally { loading = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [programId, planId, cycleId]);

  const own = state?.own;
  const partner = state?.partner?.checkIn;
  const ownComplete = activities.every((activity) => own?.done.includes(activity));
  const partnerComplete = activities.every((activity) => partner?.done.includes(activity));
  const ownAcknowledged = ownComplete && own?.acknowledged;
  const partnerAcknowledged = partnerComplete && partner?.acknowledged;
  const needsReview = partnerComplete && !partnerAcknowledged;
  const needsOwn = !ownComplete || Boolean(state?.partner && !own?.shared);
  const status = ownAcknowledged && partnerAcknowledged ? 'bothChecked' : ownAcknowledged ? 'partnerChecked'
    : needsReview ? 'partnerSubmitted' : ownComplete && !needsOwn ? 'submitted' : partnerComplete ? 'partnerSubmitted' : 'allOutstanding';
  const message = status === 'bothChecked' ? t.complete : needsReview ? t.canReview
    : status === 'partnerChecked' ? t.checkedByPartner
    : ownComplete && !state?.partner ? t.savedPending
    : ownComplete && needsOwn ? t.sharePrevious
    : status === 'submitted' ? (partnerAcknowledged ? t.waitingReview : t.waitingSubmit) : t.outstanding;

  return <article className="card account-panel home-plan">
    <div>
      <small>{program.title[locale]}</small>
      <h2>{plan.title[locale]}</h2>
      <p>{cycleDates(locale, cycle.start, cycle.end)}</p>
    </div>
    {failed ? <p role="alert">{programMessages[locale].unavailable}</p> : state ? <>
      <strong className="cycle-state" data-state={status}>{t[status]}</strong>
      <p>{message}</p>
      <small>{t.yourProgress(own?.done.length ?? 0)}{!state.partner && !ownComplete ? ` · ${t.waitingPair}` : ''}</small>
    </> : <p role="status">{t.refreshing}</p>}
    <div className="home-actions">
      {!failed && state && needsReview && <button type="button" onClick={() => onOpen('review')}>{t.review}</button>}
      {!failed && state && needsOwn && <button type="button" className={needsReview ? 'secondary' : undefined} onClick={() => onOpen('own')}>{t.activities}</button>}
      <button type="button" className="secondary" onClick={() => onOpen('cycle')}>{t.open}</button>
    </div>
  </article>;
}
