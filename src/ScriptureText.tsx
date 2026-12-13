import { useEffect, useState } from 'react';
import { displayReference } from '../functions/scripture.mjs';
import { cycleScripture, type ScriptureEdition } from './firebase';
import type { Locale } from './plan';
import type { Cycle } from './programs';
import { reportMessages } from './report-messages';

export function ScriptureText({ programId, planId, cycle, locale, edition, onEdition }: {
  programId: string; planId: string; cycle: Cycle; locale: Locale;
  edition: ScriptureEdition | ''; onEdition: (edition: ScriptureEdition | '') => void;
}) {
  const t = reportMessages[locale];
  const [result, setResult] = useState<Awaited<ReturnType<typeof cycleScripture>>['data']>();
  const [error, setError] = useState(false);
  const cycleId = cycle.id;

  useEffect(() => {
    let active = true;
    if (edition) cycleScripture({ programId, planId, cycleId, edition }).then(({ data }) => {
      if (active) setResult(data);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [programId, planId, cycleId, edition]);

  return <div className="scripture-reader">
    <label>{t.edition}<select aria-label={t.edition} value={edition} onChange={(event) => {
      setResult(undefined);
      setError(false);
      onEdition(event.target.value as ScriptureEdition | '');
    }}>
      <option value="">{t.references}</option>
      <option value="preview-en" lang="en">{t.previewEn}</option>
      <option value="preview-zh" lang="zh-CN">{t.previewZh}</option>
    </select></label>
    {edition && error && <p role="status">{t.textUnavailable}</p>}
    {edition && !result && !error && <p role="status">{t.textLoading}</p>}
    <ul>{cycle.references.map((reference, index) => {
      const passage = result?.passages[index];
      return <li key={index}>
        <strong>{displayReference(reference, locale)}</strong>
        {passage && <p lang={passage.text ? (edition === 'preview-zh' ? 'zh-CN' : 'en') : locale}>{passage.text ?? t.noPassageText}</p>}
      </li>;
    })}</ul>
    {result && <small lang={edition === 'preview-zh' ? 'zh-CN' : 'en'}>{result.attribution}</small>}
  </div>;
}
