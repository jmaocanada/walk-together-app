import { useEffect, useState } from 'react';
import { displayReference, type Reference } from '../functions/scripture.mjs';
import { cycleScripture, previewScripture, type ScriptureEdition, type ScriptureLookup } from './firebase';
import type { Locale } from './plan';
import { reportMessages } from './report-messages';

export function ScriptureText({ scope, references, locale, edition: selectedEdition, onEdition }: {
  scope?: { programId: string; planId: string; cycleId: string };
  references: Reference[];
  locale: Locale;
  edition?: ScriptureEdition | '';
  onEdition?: (edition: ScriptureEdition | '') => void;
}) {
  const t = reportMessages[locale];
  const [localEdition, setLocalEdition] = useState<ScriptureEdition | ''>();
  const edition = selectedEdition ?? localEdition ?? (locale === 'zh-CN' ? 'cus' : 'web');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: ScriptureLookup }>();
  const { programId, planId, cycleId } = scope ?? {};
  const isPreview = !scope;
  const key = JSON.stringify([programId, planId, cycleId, edition, references, attempt]);

  useEffect(() => {
    if (!edition || references.length === 0) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      const lookup = programId && planId && cycleId
        ? cycleScripture({ programId, planId, cycleId, edition })
        : previewScripture({ edition, references });
      lookup.then(({ data }) => {
        if (active) setResult({ key, data });
      }).catch(() => { if (active) setResult({ key }); });
    }, isPreview ? 250 : 0);
    return () => { active = false; window.clearTimeout(timeout); };
  }, [programId, planId, cycleId, edition, references, key, isPreview]);

  const loaded = result?.key === key ? result : undefined;
  const showText = Boolean(edition && references.length);
  const noText = loaded && !loaded.data?.passages.some((passage) => passage.text);

  return <div className="scripture-reader">
    <label>{t.edition}<select value={edition} onChange={(event) => {
      const value = event.target.value as ScriptureEdition | '';
      if (onEdition) onEdition(value);
      else setLocalEdition(value);
    }}>
      <option value="web" lang="en">World English Bible</option>
      <option value="cus" lang="zh-CN">和合本（简体）</option>
      <option value="">{t.references}</option>
    </select></label>
    {showText && !loaded && <p role="status">{t.textLoading}</p>}
    {showText && noText && <p role="status">{t.textUnavailable} <button type="button" className="secondary" onClick={() => setAttempt((count) => count + 1)}>{t.textRetry}</button></p>}
    <ul>{references.map((reference, index) => {
      const passage = loaded?.data?.passages[index];
      return <li key={index}>
        <strong>{displayReference(reference, locale)}</strong>
        {passage?.text ? <p lang={edition === 'cus' ? 'zh-CN' : 'en'}>{passage.text}</p>
          : passage && !noText && <p>{t.noPassageText}</p>}
      </li>;
    })}</ul>
    {loaded?.data && !noText && <small><a href={loaded.data.source} target="_blank" rel="noreferrer">{loaded.data.attribution}</a></small>}
  </div>;
}
