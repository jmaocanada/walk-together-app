import { useEffect, useState } from 'react';
import { displayReference, parseReferences } from '../functions/scripture.mjs';
import { archiveProgram, importEphesians, listPrograms, saveProgram } from './firebase';
import type { Locale } from './plan';
import { programMessages } from './program-messages';
import { bookOptions, cycleDates, generateCycles, newPlan, newProgram, referenceLine, type Cadence, type Cycle, type Program, type ProgramPlan } from './programs';
import { ScriptureText } from './ScriptureText';
import { withStartupTimeout } from './startup';

type T = (typeof programMessages)['en'];

function errorMessage(error: unknown, t: T) {
  switch ((error as { message?: string } | null)?.message) {
    case 'missing-title': return t.titles;
    case 'invalid-dates': return t.dates;
    case 'overlapping-cycles': return t.overlap;
    case 'missing-assignments': return t.incomplete;
    case 'invalid-reference': return t.badReference;
    case 'revision-conflict': return t.conflict;
    case 'program-locked': return t.locked;
    default: return t.unavailable;
  }
}

function DetailsFields({ item, change, t }: {
  item: Pick<Program, 'title' | 'start' | 'end'>; change: (item: Pick<Program, 'title' | 'start' | 'end'>) => void; t: T;
}) {
  return <div className="program-fields">
    <label>{t.titleEn}<input value={item.title.en} maxLength={120} onChange={(event) => change({ ...item, title: { ...item.title, en: event.target.value } })} /></label>
    <label>{t.titleZh}<input value={item.title['zh-CN']} maxLength={120} onChange={(event) => change({ ...item, title: { ...item.title, 'zh-CN': event.target.value } })} /></label>
    <label>{t.start}<input type="date" value={item.start} onChange={(event) => change({ ...item, start: event.target.value })} /></label>
    <label>{t.end}<input type="date" value={item.end} onChange={(event) => change({ ...item, end: event.target.value })} /></label>
  </div>;
}

function BulkAssign({ plan, locale, onApply }: { plan: ProgramPlan; locale: Locale; onApply: (cycles: Cycle[]) => void }) {
  const t = programMessages[locale];
  const firstEmpty = plan.cycles.findIndex((cycle) => !cycle.references.length);
  const [start, setStart] = useState(firstEmpty < 0 ? 0 : firstEmpty);
  const [text, setText] = useState('');
  const [replace, setReplace] = useState(false);
  const [preview, setPreview] = useState(false);
  const [applied, setApplied] = useState(false);
  const lines = text.trimEnd().split(/\r?\n/);
  if (lines.length === 1) lines.splice(0, 1, ...lines[0].replace(/。$/, '').split(/[,，、]/));
  const rows = lines.slice(0, plan.cycles.length - start).map((line, index) => ({ index: start + index, references: parseReferences(line, plan.defaultBook) }));
  const overflow = start + lines.length > plan.cycles.length;
  const error = overflow || rows.some((row) => row.references === null) || !text.trim();
  const changes = rows.filter((row) => row.references?.length && plan.cycles[row.index] && (replace || !plan.cycles[row.index].references.length));

  return <details className="bulk-assign">
    <summary>{t.pasteTitle}</summary>
    <p>{t.bulkHelp}</p>
    <label>{t.paste}<textarea rows={5} value={text} maxLength={50_000} placeholder={'1:3\n1:4; 1:5\n2:4–5'} onChange={(event) => { setText(event.target.value); setPreview(false); setApplied(false); }} /></label>
    <label>{t.from}<select value={start} onChange={(event) => { setStart(Number(event.target.value)); setPreview(false); setApplied(false); }}>
      {plan.cycles.map((cycle, index) => <option key={cycle.id} value={index}>{t.unnamedCycle(index + 1)} · {cycleDates(locale, cycle.start, cycle.end)}</option>)}
    </select></label>
    <label className="remember"><input type="checkbox" checked={replace} onChange={(event) => { setReplace(event.target.checked); setApplied(false); }} />{t.replace}</label>
    <button type="button" className="secondary" onClick={() => { setPreview(true); setApplied(false); }}>{t.pastePreview}</button>
    {preview && <div className="paste-results">
      {overflow && <p role="alert">{t.overflow}</p>}
      {!text.trim() && <p role="alert">{t.emptyPaste}</p>}
      <ul>{rows.filter((row) => row.references === null || row.references.length).map((row) => <li key={row.index}>
        <strong>{t.unnamedCycle(row.index + 1)} · {cycleDates(locale, plan.cycles[row.index].start, plan.cycles[row.index].end)} </strong>
        {row.references === null ? <span role="alert">{t.badPaste} {lines[row.index - start]}</span> :
          plan.cycles[row.index]?.references.length && !replace ? t.skipped : row.references.map((reference) => displayReference(reference, locale)).join('; ')}
      </li>)}</ul>
      <button type="button" disabled={error || !changes.length} onClick={() => {
        const assignments = new Map(changes.map((row) => [row.index, row.references]));
        onApply(plan.cycles.map((cycle, index) => ({ ...cycle, references: assignments.get(index) ?? cycle.references })));
        setText('');
        setPreview(false);
        setApplied(true);
      }}>{t.apply}</button>
    </div>}
    {applied && <p role="status">{t.assigned}</p>}
  </details>;
}

function CycleTextPreview({ cycle, locale }: { cycle: Cycle; locale: Locale }) {
  const [open, setOpen] = useState(false);
  return <details className="admin-scripture" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{programMessages[locale].versePreview}</summary>
    {open && <ScriptureText references={cycle.references} locale={locale} />}
  </details>;
}

function SchedulePreview({ program, locale }: { program: Program; locale: Locale }) {
  const t = programMessages[locale];
  return <div className="schedule-preview">
    <h2>{t.audience}</h2>
    <p>{program.title[locale] || t.unnamed} · {cycleDates(locale, program.start, program.end)}</p>
    {program.plans.map((plan) => <details key={plan.id} open>
      <summary>{plan.title[locale] || t.unnamed} · {t.assignmentCount(plan.cycles.filter((cycle) => cycle.references.length).length, plan.cycles.length)}</summary>
      <ol>{plan.cycles.map((cycle) => <li key={cycle.id}>
        <span>{cycleDates(locale, cycle.start, cycle.end)} </span>
        {cycle.references.map((reference) => displayReference(reference, locale)).join('; ') || t.empty}
        {cycle.references.length > 0 && <CycleTextPreview cycle={cycle} locale={locale} />}
      </li>)}</ol>
    </details>)}
  </div>;
}

export function ProgramAdmin({ locale }: { locale: Locale }) {
  const t = programMessages[locale];
  const [catalog, setCatalog] = useState<Program[]>();
  const [program, setProgram] = useState<Program>();
  const [planId, setPlanId] = useState('');
  const [rowEdits, setRowEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState<unknown>();
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [review, setReview] = useState(false);
  const [generationFailed, setGenerationFailed] = useState(false);

  useEffect(() => {
    let active = true;
    withStartupTimeout(listPrograms({ admin: true })).then(({ data }) => { if (active) setCatalog(data); })
      .catch((failure: unknown) => { if (active) setError(failure); });
    return () => { active = false; };
  }, [loadAttempt]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try { await action(); } catch (failure) { setError(failure); } finally { setBusy(false); }
  }

  function open(next: Program) {
    setProgram(next);
    setPlanId(next.plans[0]?.id ?? '');
    setRowEdits({});
    setReview(false);
    setDirty(false);
    setSaved(false);
    setError(undefined);
    setGenerationFailed(false);
  }

  function remember(next: Program) {
    setCatalog((previous) => [...(previous ?? []).filter((item) => item.id !== next.id), next].sort((a, b) => a.start.localeCompare(b.start)));
    const activePlan = planId;
    open(next);
    if (next.plans.some((item) => item.id === activePlan)) setPlanId(activePlan);
  }

  function edit(next: Program) {
    setDirty(true);
    setSaved(false);
    setProgram(next);
    setReview(false);
  }

  const plan = program?.plans.find((item) => item.id === planId);
  const mayLeave = () => !dirty || window.confirm(t.discard);
  const invalidRow = program?.plans.some((item) => item.cycles.some((cycle) => cycle.id in rowEdits && parseReferences(rowEdits[cycle.id], item.defaultBook) === null));
  const editable = program?.status === 'draft';

  function changePlan(next: ProgramPlan) {
    if (program) edit({ ...program, plans: program.plans.map((item) => item.id === next.id ? next : item) });
  }

  function changeCycle(next: Cycle) {
    if (plan) changePlan({ ...plan, cycles: plan.cycles.map((cycle) => cycle.id === next.id ? next : cycle) });
  }

  function clearEdits(cycles: Cycle[]) {
    const updated = { ...rowEdits };
    cycles.forEach((cycle) => delete updated[cycle.id]);
    setRowEdits(updated);
  }

  return <section className="card account-panel program-admin">
    <h2>{t.workspace}</h2>
    <div className="account-links">
      <button type="button" disabled={busy || !catalog} onClick={() => { if (mayLeave()) open(newProgram()); }}>{t.newProgram}</button>
      <button type="button" className="secondary" disabled={busy || !catalog} onClick={() => {
        if (mayLeave()) void run(async () => remember((await importEphesians()).data));
      }}>{t.import}</button>
    </div>
    {!catalog && !error && <p role="status">{t.loading}</p>}
    {catalog?.length ? <label>{t.seasons}<select value={catalog.some((item) => item.id === program?.id) ? program?.id : ''} disabled={busy}
      onChange={(event) => {
        const selected = catalog.find((item) => item.id === event.target.value);
        if (selected && mayLeave()) open(selected);
      }}>
      <option value="" disabled>{t.open}</option>
      {catalog.map((item) => <option key={item.id} value={item.id}>{item.title[locale]} · {t[item.status]}</option>)}
    </select></label> : null}
    {program && <>
      {editable && !review ? <fieldset className="program-editor" disabled={busy}>
        <legend>{t.draft}</legend>
        <DetailsFields item={program} change={(values) => edit({ ...program, ...values })} t={t} />
        <div className="account-links">
          <button type="button" className="secondary" disabled={program.plans.length >= 12} onClick={() => {
            const next = newPlan(program);
            edit({ ...program, plans: [...program.plans, next] });
            setPlanId(next.id);
            setGenerationFailed(false);
          }}>{t.addPlan}</button>
        </div>
        {plan && <>
          <label>{t.plan}<select aria-label={t.plan} value={plan.id} onChange={(event) => { setPlanId(event.target.value); setGenerationFailed(false); }}>
            {program.plans.map((item, index) => <option key={item.id} value={item.id}>{index + 1}. {item.title[locale] || t.unnamed}</option>)}
          </select></label>
          <div className="plan-editor">
            <DetailsFields item={plan} change={(values) => changePlan({ ...plan, ...values })} t={t} />
            <div className="program-fields">
              <label>{t.cadence}<select value={plan.cadence} onChange={(event) => changePlan({ ...plan, cadence: event.target.value as Cadence })}>
                {(['daily', 'weekly', 'biweekly'] as const).map((cadence) => <option key={cadence} value={cadence}>{t[cadence]}</option>)}
              </select></label>
              <label>{t.defaultBook}<select value={plan.defaultBook} onChange={(event) => {
                if (plan.cycles.some((cycle) => cycle.id in rowEdits && parseReferences(rowEdits[cycle.id], plan.defaultBook) === null)) return;
                clearEdits(plan.cycles);
                changePlan({ ...plan, defaultBook: event.target.value });
              }}>{bookOptions(locale).map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}</select></label>
            </div>
            <div className="account-links">
              <button type="button" disabled={invalidRow} onClick={() => {
                if (plan.cycles.length && !window.confirm(t.regenerate)) return;
                const cycles = generateCycles(plan);
                setGenerationFailed(!cycles);
                if (cycles) changePlan({ ...plan, cycles });
              }}>{t.generate}</button>
              <button type="button" className="secondary" onClick={() => {
                if (!window.confirm(t.remove)) return;
                const plans = program.plans.filter((item) => item.id !== plan.id);
                clearEdits(plan.cycles);
                edit({ ...program, plans });
                setPlanId(plans[0]?.id ?? '');
              }}>{t.removePlan}</button>
            </div>
            {generationFailed && <p role="alert">{t.generationFailed}</p>}
            <h3>{t.passages}</h3>
            {!plan.cycles.length ? <p>{t.noCycles}</p> : <>
              <p>{t.assignmentCount(plan.cycles.filter((cycle) => cycle.references.length).length, plan.cycles.length)}</p>
              <BulkAssign key={plan.id} plan={plan} locale={locale} onApply={(cycles) => {
                clearEdits(cycles.filter((cycle, index) => cycle.references !== plan.cycles[index].references));
                changePlan({ ...plan, cycles });
              }} />
              <ol className="cycle-rows">
                {plan.cycles.map((cycle, index) => {
                  const raw = rowEdits[cycle.id] ?? referenceLine(cycle.references, plan.defaultBook, locale);
                  const invalid = parseReferences(raw, plan.defaultBook) === null;
                  return <li key={cycle.id} className="cycle-row">
                    <label><strong>{t.unnamedCycle(index + 1)} · {cycleDates(locale, cycle.start, cycle.end)}</strong>
                      <input value={raw} placeholder="1:3; 2:4–5" aria-invalid={invalid}
                        onChange={(event) => {
                          const text = event.target.value;
                          const references = parseReferences(text, plan.defaultBook);
                          setRowEdits({ ...rowEdits, [cycle.id]: text });
                          setDirty(true);
                          if (references) changeCycle({ ...cycle, references });
                        }} /></label>
                    {invalid && <small role="alert">{t.badReference}</small>}
                    {!invalid && cycle.references.length > 0 && <CycleTextPreview cycle={cycle} locale={locale} />}
                    <details><summary>{t.editDates}</summary><div className="program-fields">
                      <label>{t.start}<input type="date" value={cycle.start} onChange={(event) => changeCycle({ ...cycle, start: event.target.value })} /></label>
                      <label>{t.end}<input type="date" value={cycle.end} onChange={(event) => changeCycle({ ...cycle, end: event.target.value })} /></label>
                    </div></details>
                  </li>;
                })}
              </ol>
            </>}
          </div>
        </>}
      </fieldset> : <SchedulePreview program={program} locale={locale} />}
      <div className="account-links">
        {editable && <>
          {!review && <button type="button" disabled={busy || invalidRow} onClick={() => void run(async () => {
            remember((await saveProgram({ ...program, publish: false })).data);
            setSaved(true);
          })}>{t.save}</button>}
          {review && <button type="button" className="secondary" disabled={busy} onClick={() => setReview(false)}>{t.draft}</button>}
          <button type="button" disabled={busy || invalidRow} onClick={() => {
            if (!review) { setReview(true); return; }
            void run(async () => remember((await saveProgram({ ...program, publish: true })).data));
          }}>{review ? t.publish : t.review}</button>
        </>}
        {program.status === 'published' && <button type="button" className="secondary" disabled={busy} onClick={() => {
          if (window.confirm(t.archiveConfirm)) void run(async () => remember((await archiveProgram({ id: program.id })).data));
        }}>{t.archive}</button>}
      </div>
      {review && <p>{t.publishHelp} {t.reviewDates}</p>}
    </>}
    {error != null && <p role="alert">{errorMessage(error, t)}</p>}
    {!catalog && error != null && <button type="button" onClick={() => { setError(undefined); setLoadAttempt(loadAttempt + 1); }}>{t.retry}</button>}
    {saved && <p role="status">{t.saved}</p>}
  </section>;
}
