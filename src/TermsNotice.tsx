import { useEffect, useRef } from 'react';
import draft from '../docs/Walk_Together_Terms_and_Privacy_EN_ZH.md?raw';
import { version } from '../functions/terms-version.json';
import { accountMessages } from './account-messages';
import type { TermsAcceptance } from './firebase';
import type { Locale } from './plan';

const [, english, chinese] = draft.split(/^## (?:English|简体中文)\r?$/m);
const documents = { en: english.trim(), 'zh-CN': chinese.trim() };

export function TermsNotice({ locale }: { locale: Locale }) {
  const t = accountMessages[locale];
  return <div className="terms-notice" lang={locale}>
    <p><strong>{t.termsVersion} {version}</strong></p>
    {documents[locale].split(/\r?\n\r?\n/).map((block) => block.startsWith('### ')
      ? <h3 key={block}>{block.slice(4)}</h3>
      : <p key={block}>{block}</p>)}
  </div>;
}

export function TermsConsent({ locale, onAccept, onBack }: {
  locale: Locale; onAccept: (acceptance: TermsAcceptance) => void; onBack: () => void;
}) {
  const t = accountMessages[locale];
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  return <>
    <h3 ref={title} tabIndex={-1}>{t.termsTitle}</h3>
    <p>{t.termsHelp}</p>
    <TermsNotice locale={locale} />
    <form key={locale} onSubmit={(event) => {
      event.preventDefault();
      if (new FormData(event.currentTarget).has('terms')) onAccept({ version, locale, accepted: true });
    }}>
      <label className="remember"><input name="terms" type="checkbox" required />{t.termsAgreement}</label>
      <button type="submit">{t.acceptTerms}</button>
      <button type="button" className="secondary" onClick={onBack}>{t.backToInvite}</button>
    </form>
  </>;
}
