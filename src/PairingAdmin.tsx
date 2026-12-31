import { useEffect, useState } from 'react';
import { announcePairings, listPrograms, pairingRoster, reassignPair, type RosterEntry } from './firebase';
import { pairingMessages } from './pairing-messages';
import { accountMessages } from './account-messages';
import { programMessages } from './program-messages';
import type { Locale } from './plan';
import { preferredSeason, type Program } from './programs';

export function PairingAdmin({ locale }: { locale: Locale }) {
  const t = pairingMessages[locale];
  const labels = programMessages[locale];
  const groups = accountMessages[locale];
  const [programs, setPrograms] = useState<Program[]>();
  const [programId, setProgramId] = useState('');
  const [planId, setPlanId] = useState('');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [roster, setRoster] = useState<RosterEntry[]>();
  const [refresh, setRefresh] = useState(0);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [announced, setAnnounced] = useState<number>();
  const [status, setStatus] = useState<'assigned' | 'pairingChanged' | 'unavailable'>();
  const program = preferredSeason(programs, programId);
  const plan = program?.plans.find((item) => item.id === planId) ?? program?.plans[0];
  const activeProgram = program?.id;
  const activePlan = plan?.id;

  useEffect(() => {
    let active = true;
    listPrograms({ admin: true }).then(({ data }) => {
      if (active) setPrograms(data.filter((item) => item.status !== 'draft'));
    }).catch(() => { if (active) setStatus('unavailable'); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    if (activeProgram && activePlan) pairingRoster({ programId: activeProgram, planId: activePlan }).then(({ data }) => {
      if (active) setRoster(data);
    }).catch(() => { if (active) setStatus('unavailable'); });
    return () => { active = false; };
  }, [activeProgram, activePlan, refresh]);

  function reset() {
    setFirst('');
    setSecond('');
    setReview(false);
    setRoster(undefined);
    setStatus(undefined);
    setAnnounced(undefined);
  }

  const a = roster?.find((item) => item.id === first);
  const b = roster?.find((item) => item.id === second);
  const valid = a && b && a.id !== b.id && a.group === b.group;
  const byId = new Map(roster?.map((item) => [item.id, item]));
  const duplicateNames = new Map<string, number>();
  for (const item of roster ?? []) {
    if (item.displayName) duplicateNames.set(item.displayName, (duplicateNames.get(item.displayName) ?? 0) + 1);
  }
  function name(item: RosterEntry | undefined) {
    if (!item) return t.unnamed;
    if (!item.displayName) return `${t.unnamed} (${item.code})`;
    return (duplicateNames.get(item.displayName) ?? 0) > 1 ? `${item.displayName} (${item.code})` : item.displayName;
  }
  const sortedRoster = [...(roster ?? [])].sort((left, right) => name(left).localeCompare(name(right), locale));
  const pairedIds = new Set<string>();
  const rows: Array<{ first: RosterEntry; second?: RosterEntry }> = [];
  const waiting: RosterEntry[] = [];
  for (const item of sortedRoster) {
    if (pairedIds.has(item.id)) continue;
    const partner = item.partnerId ? byId.get(item.partnerId) : undefined;
    if (partner && partner.partnerId === item.id && partner.pairId === item.pairId && item.pairId) {
      rows.push({ first: item, second: partner });
      pairedIds.add(item.id);
      pairedIds.add(partner.id);
    } else {
      waiting.push(item);
    }
  }
  const displaced = [a?.partnerId, b?.partnerId].filter((id): id is string => Boolean(id && id !== a?.id && id !== b?.id));
  const options = (items: RosterEntry[]) => items.map((item) => <option key={item.id} value={item.id}>{name(item)} · {groups[item.group]}</option>);

  return <section className="card account-panel pairing-admin">
    <h2>{t.workspace}</h2>
    <button type="button" className="secondary" disabled={busy} onClick={() => { reset(); setRefresh(refresh + 1); }}>{t.refresh}</button>
    {!programs && !status && <p role="status">{t.loading}</p>}
    {programs && !program && <p>{t.noProgram}</p>}
    {program && plan && <>
      <div className="program-fields">
        <label>{labels.seasons}<select aria-label={labels.seasons} value={program.id} disabled={busy} onChange={(event) => { reset(); setProgramId(event.target.value); setPlanId(''); }}>
          {programs?.map((item) => <option key={item.id} value={item.id}>{item.title[locale]} · {labels[item.status]}</option>)}
        </select></label>
        <label>{labels.plan}<select aria-label={labels.plan} value={plan.id} disabled={busy} onChange={(event) => { reset(); setPlanId(event.target.value); }}>
          {program.plans.map((item) => <option key={item.id} value={item.id}>{item.title[locale]}</option>)}
        </select></label>
      </div>
      {roster?.length === 0 && <p>{t.noEnrollment}</p>}
      {rows.length > 0 && <div className="pairing-roster">
        <h3>{t.paired}</h3>
        <ul>{rows.map(({ first: person, second: partner }) => <li key={person.id}>
          <span>{name(person)} <small>{groups[person.group]}</small></span>
          <span>{name(partner)} <small>{partner && groups[partner.group]}</small></span>
        </li>)}</ul>
      </div>}
      {waiting.length > 0 && <div className="pairing-roster">
        <h3>{t.pending}</h3>
        <ul>{waiting.map((item) => <li key={item.id}><span>{name(item)} <small>{groups[item.group]}</small></span>
          <span>{item.partnerId ? `${t.pairedWith} ${name(byId.get(item.partnerId))}` : t.pending}</span>
        </li>)}</ul>
      </div>}
      {program.status === 'archived' && <p>{t.archivedRoster}</p>}
      {program.status === 'published' && <div>
        <p>{t.announceHelp}</p>
        <button type="button" className="secondary" disabled={busy || !roster?.some((item) => item.pairId)} onClick={async () => {
          setBusy(true);
          setStatus(undefined);
          setAnnounced(undefined);
          try {
            const { data } = await announcePairings({ programId: program.id, planId: plan.id });
            setAnnounced(data.sent);
          } catch { setStatus('unavailable'); } finally { setBusy(false); }
        }}>{t.announce}</button>
        {announced !== undefined && <p role="status">{t.announced(announced)}</p>}
      </div>}
      {program.status === 'published' && roster && roster.length >= 2 && <>
        <p>{t.choosePair}</p>
        <div className="program-fields">
          <label>{t.first}<select aria-label={t.first} disabled={busy || review} value={first} onChange={(event) => { setFirst(event.target.value); setSecond(''); }}>
            <option value="">{t.choose}</option>{options(sortedRoster)}
          </select></label>
          <label>{t.second}<select aria-label={t.second} disabled={!a || busy || review} value={second} onChange={(event) => setSecond(event.target.value)}>
            <option value="">{t.choose}</option>{options(sortedRoster.filter((item) => item.id !== first && item.group === a?.group))}
          </select></label>
        </div>
        <div className="account-links">
          {review && valid ? <>
            <p>{name(a)} ↔ {name(b)}. {displaced.length ? `${t.pendingAfter} ${displaced.map((id) => name(byId.get(id))).join(', ')}` : t.noDisplacement}</p>
            <button type="button" disabled={busy} onClick={async () => {
              setBusy(true);
              setStatus(undefined);
              try {
                await reassignPair({ programId: program.id, planId: plan.id, first, second, firstPair: a.pairId, secondPair: b.pairId });
                reset();
                setStatus('assigned');
                setRefresh(refresh + 1);
              } catch (error) {
                setStatus((error as { message?: string })?.message === 'pairing-changed' ? 'pairingChanged' : 'unavailable');
              } finally { setBusy(false); }
            }}>{t.assign}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setReview(false)}>{t.cancel}</button>
          </> : <button type="button" disabled={!valid || busy} onClick={() => setReview(true)}>{t.review}</button>}
        </div>
      </>}
    </>}
    {status && <p role={status === 'assigned' ? 'status' : 'alert'}>{t[status]}</p>}
  </section>;
}
