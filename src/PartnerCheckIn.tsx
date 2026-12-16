import { useEffect, useId, useRef } from 'react';
import type { CheckInRecord } from './firebase';
import { activities, messages, type Activity } from './messages';
import { pairingMessages } from './pairing-messages';
import type { Locale } from './plan';

export function PartnerCheckIn({ locale, name, checkIn, archived, busy, focusRequest, onAcknowledge }: {
  locale: Locale; name: string | null; checkIn: CheckInRecord; archived: boolean; busy: boolean;
  focusRequest?: number; onAcknowledge: (activity: Activity) => void;
}) {
  const t = pairingMessages[locale];
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = !archived && checkIn.done.some((activity) => !checkIn.confirmed.includes(activity));

  useEffect(() => {
    if (focusRequest) heading.current?.focus();
  }, [focusRequest]);

  return <section className="partner-progress" data-ready={ready} aria-labelledby={headingId}>
    <h2 id={headingId} ref={heading} tabIndex={-1}>{t.theirCheckIn}</h2>
    {name && <p className="check-in-partner-name">{name}</p>}
    <p role="status">{checkIn.done.length ? t.partnerConfirmationCount(checkIn.confirmed.length) : t.none}</p>
    {ready && <p>{t.acknowledgeHelp}</p>}
    <ul className="partner-activities">
      {activities.map((activity) => {
        const title = messages[locale].tasks[activity][0];
        return <li key={activity}>
          <strong>{title}</strong>
          {checkIn.confirmed.includes(activity) ? <small className="share-confirmation">{t.confirmedByYou}</small>
            : checkIn.done.includes(activity) && !archived
              ? <button type="button" disabled={busy} aria-label={t.confirmActivity(title)} onClick={() => onAcknowledge(activity)}>{t.acknowledge}</button>
              : <small>{checkIn.done.includes(activity) ? t.waitingYourConfirmation : t.waitingPartnerCheckIn}</small>}
        </li>;
      })}
    </ul>
  </section>;
}
