import { useEffect, useRef, useState } from 'react';
import { listPartnerUploads, type CheckInRecord, type PartnerMessage } from './firebase';
import { activities, messages } from './messages';
import { pairingMessages } from './pairing-messages';
import { PartnerMessageItem } from './PartnerThread';
import type { Locale } from './plan';

type Scope = { programId: string; planId: string; cycleId: string; pairId: string };

export function PartnerCheckIn({ scope, locale, checkIn, archived, busy, focusRequest, onAcknowledge }: {
  scope: Scope; locale: Locale; checkIn: CheckInRecord; archived: boolean; busy: boolean;
  focusRequest?: number; onAcknowledge: () => void;
}) {
  const t = pairingMessages[locale];
  const [uploads, setUploads] = useState<PartnerMessage[]>();
  const [error, setError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { programId, planId, cycleId, pairId } = scope;
  const complete = activities.every((activity) => checkIn.done.includes(activity));

  useEffect(() => {
    let active = true;
    let loading = false;
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const { data } = await listPartnerUploads({ programId, planId, cycleId, pairId });
        if (active) { setUploads(data); setError(false); }
      } catch {
        if (active) { setUploads(undefined); setError(true); }
      } finally { loading = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [programId, planId, cycleId, pairId, focusRequest]);

  useEffect(() => {
    if (focusRequest) heading.current?.focus();
  }, [focusRequest]);

  return <section className="partner-progress">
    <h2 ref={heading} tabIndex={-1}>{t.theirCheckIn}</h2>
    <p className="partner-review-status">{complete ? t.partnerComplete : checkIn.done.length ? t.partnerInProgress : t.none}</p>
    {checkIn.done.length > 0 && <ul className="partner-activities">
      {checkIn.done.map((activity) => <li key={activity}>{messages[locale].tasks[activity][0]}</li>)}
    </ul>}
    <h3>{t.partnerUploads}</h3>
    {error ? <p role="alert">{t.uploadsUnavailable}</p> : !uploads ? <p role="status">{t.loadingUploads}</p> : uploads.length === 0 ? <p>{t.noUploads}</p> :
      <ul className="partner-uploads">{uploads.map((item) => <PartnerMessageItem key={item.id} item={item} locale={locale} scope={scope} />)}</ul>}
    {checkIn.acknowledged ? <p className="share-confirmation" role="status">{t.acknowledged}</p> : !archived && complete &&
      <button type="button" disabled={busy || error || !uploads} onClick={onAcknowledge}>{t.acknowledge}</button>}
  </section>;
}
