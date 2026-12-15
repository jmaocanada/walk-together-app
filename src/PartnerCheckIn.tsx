import { useEffect, useRef } from 'react';
import type { CheckInRecord } from './firebase';
import { activities, messages, type Activity } from './messages';
import { pairingMessages } from './pairing-messages';
import type { Locale } from './plan';

export function PartnerCheckIn({ locale, name, checkIn, archived, busy, focusRequest, onAcknowledge }: {
  locale: Locale; name: string | null; checkIn: CheckInRecord; archived: boolean; busy: boolean;
  focusRequest?: number; onAcknowledge: (activity: Activity) => void;
}) {
  const t = pairingMessages[locale];
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = !archived && checkIn.done.some((activity) => !checkIn.confirmed.includes(activity));

  useEffect(() => {
    if (focusRequest) heading.current?.focus();
  }, [focusRequest]);

  return <section className="partner-progress" data-ready={ready}>
    <h2 ref={heading} tabIndex={-1}>{name ? t.namedCheckIn(name) : t.theirCheckIn}</h2>
    <p>{ready ? t.acknowledgeHelp : checkIn.done.length === 0 ? t.none : t.confirmationCount(checkIn.confirmed.length)}</p>
    <ul className="partner-activities">
      {activities.map((activity) => {
        const title = messages[locale].tasks[activity][0];
        return <li key={activity}>
          <strong>{title}</strong>
          {checkIn.confirmed.includes(activity) ? <small className="share-confirmation" role="status">{t.confirmed}</small>
            : checkIn.done.includes(activity) && !archived
              ? <button type="button" disabled={busy} aria-label={t.confirmActivity(title)} onClick={() => onAcknowledge(activity)}>{t.acknowledge}</button>
              : <small>{checkIn.done.includes(activity) ? t.awaitingConfirmation : t.waitingSelfCheckIn}</small>}
        </li>;
      })}
    </ul>
  </section>;
}
