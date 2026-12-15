import { activities, messages, type Activity } from './messages';
import { pairingMessages } from './pairing-messages';
import type { Locale } from './plan';

export function ActivityChecklist({ locale, done, confirmed, shared, disabled, onChange }: {
  locale: Locale; done: Activity[]; confirmed: Activity[]; shared: boolean; disabled: boolean;
  onChange: (activity: Activity, checked: boolean) => void;
}) {
  const tasks = messages[locale].tasks;
  const t = pairingMessages[locale];
  return <div className="tasks" role="group" aria-label={t.checkIn}>
    {activities.map((activity) => <label className="task" key={activity}>
      <input type="checkbox" checked={done.includes(activity)} disabled={disabled}
        onChange={(event) => onChange(activity, event.target.checked)} />
      <span><strong>{tasks[activity][0]}</strong><small>{tasks[activity][1]}</small>
        {done.includes(activity) && <small className={confirmed.includes(activity) ? 'share-confirmation' : undefined}>
          {confirmed.includes(activity) ? t.partnerConfirmed : shared ? t.awaitingConfirmation : t.savedForYou}
        </small>}
      </span>
    </label>)}
  </div>;
}
