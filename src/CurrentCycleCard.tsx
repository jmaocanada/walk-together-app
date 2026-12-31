import { useEffect, useRef, useState } from 'react';
import { getParticipation, saveCycleCheckIn, type Participation } from './firebase';
import { activities, type Activity } from './messages';
import { ActivityChecklist } from './ActivityChecklist';
import { pairingMessages } from './pairing-messages';
import { participantMessages } from './participant-messages';
import { programMessages } from './program-messages';
import { cycleDates, type Cycle, type Program, type ProgramPlan } from './programs';
import type { Locale } from './plan';
import { displayReference } from '../functions/scripture.mjs';
import { ScriptureText } from './ScriptureText';

export type CycleDestination = 'cycle' | 'own' | 'review';

export function CurrentCycleCard({ program, plan, cycle, locale, prior, onOpen, onCompletionChange }: {
  program: Program; plan: ProgramPlan; cycle: Cycle; locale: Locale; prior: Activity[];
  onOpen: (destination: CycleDestination) => void; onCompletionChange: () => void;
}) {
  const t = participantMessages[locale];
  const p = pairingMessages[locale];
  const [state, setState] = useState<Participation>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<{ activity: Activity; checked: boolean }>();
  const [saveFailed, setSaveFailed] = useState(false);
  const mutation = useRef({ busy: false, revision: 0 });
  const previousCompletion = useRef(false);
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
        const { data } = await getParticipation({ programId, planId, cycleId, includePairCount: true });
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
  const ownConfirmed = own?.confirmed ?? [];
  const complete = ownConfirmed.some((activity) => partner?.confirmed.includes(activity));
  useEffect(() => {
    if (previousCompletion.current === complete) return;
    previousCompletion.current = complete;
    onCompletionChange();
  }, [complete, onCompletionChange]);
  const pendingReview = partner?.done.filter((activity) => !partner.confirmed.includes(activity)).length ?? 0;
  const needsReview = !state?.archived && pendingReview > 0;
  const needsShare = Boolean(state?.partner && !state.archived && done.length && !own?.shared);
  const showChecklist = Boolean(state?.enrolled && !state.archived && ownConfirmed.length < activities.length);
  const nextCycle = plan.cycles.find((item) => item.start > cycle.end);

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
        current = (await getParticipation({ ...scope, includePairCount: true })).data;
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
    {state?.completedPairs !== undefined && <p className="cycle-pair-count" role="status">{t.completedPairs(state.completedPairs)}</p>}
    {failed ? <p role="alert">{programMessages[locale].unavailable}</p> : state ? <>
      {partner && <section className="partner-progress" data-ready={needsReview} aria-label={p.theirCheckIn}>
        <h3>{p.theirCheckIn}</h3>
        {state.partner?.displayName && <p className="check-in-partner-name">{state.partner.displayName}</p>}
        <p role="status">{needsReview ? p.pendingConfirmation(pendingReview)
          : partner.done.length ? p.partnerConfirmationCount(partner.confirmed.length) : p.none}</p>
        {needsReview && <button type="button" onClick={() => onOpen('review')}>{p.openReview}</button>}
      </section>}
      <section className="own-check-in" aria-label={p.checkIn}>
        <div className="check-in-heading">
          <h3>{p.checkIn}</h3>
          <span className="progress" role="status">{p.activityCount(done.length)}</span>
        </div>
        {showChecklist && done.length < activities.length && <p>{p.checkInHelp}</p>}
        {showChecklist && <ActivityChecklist locale={locale} done={visibleDone} confirmed={ownConfirmed}
          shared={Boolean(own?.shared)} disabled={Boolean(pending)} onChange={check} />}
        <p role="status">{state.partner ? p.ownConfirmationCount(ownConfirmed.length) : t.waitingPair}</p>
        {needsShare && <button type="button" className="secondary" onClick={() => onOpen('own')}>{t.sharePrevious}</button>}
        {saveFailed && <p role="alert">{p.unavailable}</p>}
      </section>
    </> : <p role="status">{t.refreshing}</p>}
    <button type="button" className="secondary" onClick={() => onOpen('cycle')}>{t.open}</button>
    {nextCycle && <section className="next-cycle-scripture">
      <h3>{t.nextScripture}</h3>
      <p>{cycleDates(locale, nextCycle.start, nextCycle.end)}</p>
      <p>{nextCycle.references.map((reference) => displayReference(reference, locale)).join('; ')}</p>
      <details>
        <summary>{t.readNextScripture}</summary>
        <ScriptureText scope={{ programId, planId, cycleId: nextCycle.id }} references={nextCycle.references} locale={locale} />
      </details>
    </section>}
  </article>;
}
