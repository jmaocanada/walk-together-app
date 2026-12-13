import { useEffect, useRef, useState } from 'react';
import { callMessages } from './call-messages';
import type { CallAction, CallPlan } from './firebase';
import type { Locale } from './plan';

export function PrayerCall({ locale, call, churchTimeZone, open, busy, error, focusRequest, onAction }: {
  locale: Locale; call: CallPlan | null; churchTimeZone: string; open: boolean; busy: boolean; error: string;
  focusRequest?: number;
  onAction: (action: CallAction, startsAt?: number) => Promise<boolean>;
}) {
  const t = callMessages[locale];
  const [editing, setEditing] = useState(false);
  const [entry, setEntry] = useState('');
  const [inputError, setInputError] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focusRequest) title.current?.focus(); }, [focusRequest]);
  const future = Boolean(call && call.startsAt > Date.now());
  const respond = open && future && call?.status === 'proposed' && !call.proposedByYou;
  const cancel = open && future && (call?.status === 'accepted' || (call?.status === 'proposed' && call.proposedByYou));
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const clock = new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

  return <div className="prayer-call">
    <h2 id="prayer-call" ref={title} tabIndex={-1}>{t.title}</h2>
    {call ? <div className="call-summary">
      <p><strong>{t[call.status]}</strong></p>
      <p><time dateTime={new Date(call.startsAt).toISOString()}>{clock.format(call.startsAt)}</time></p>
      {call.status === 'proposed' && <p>{!future ? t.expired : call.proposedByYou ? t.pendingYou : t.pendingThem}</p>}
    </div> : <p>{t.help}</p>}
    {!open && <p>{t.closedCycle}</p>}
    <div className="account-links">
      {respond && <>
        <button type="button" disabled={busy} onClick={() => void onAction('accept')}>{t.accept}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void onAction('decline')}>{t.decline}</button>
      </>}
      {cancel && <button type="button" className="secondary" disabled={busy} onClick={() => void onAction('cancel')}>{t.cancel}</button>}
      {open && !editing && <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(true)}>{call ? t.proposeAnother : t.propose}</button>}
    </div>
    {open && editing && <form onSubmit={async (event) => {
      event.preventDefault();
      const startsAt = new Date(entry).getTime();
      if (!Number.isFinite(startsAt) || startsAt <= Date.now()) { setInputError(true); return; }
      if (await onAction('propose', startsAt)) { setEditing(false); setEntry(''); }
    }}>
      <label>{t.time}<input type="datetime-local" required value={entry} onChange={(event) => { setEntry(event.target.value); setInputError(false); }} /></label>
      <small>{t.timing} {zone} → {churchTimeZone}</small>
      {inputError && <p role="alert">{t.invalidTime}</p>}
      <div className="account-links">
        <button type="submit" disabled={busy}>{t.send}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => { setEditing(false); setInputError(false); }}>{t.close}</button>
      </div>
    </form>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
