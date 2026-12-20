import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  browserLocalPersistence, browserSessionPersistence, onAuthStateChanged, RecaptchaVerifier,
  sendEmailVerification, sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword, signInWithPhoneNumber,
  signOut, type ConfirmationResult, type User,
} from 'firebase/auth';
import { accountMessages, type AccountText } from './account-messages';
import { auth, checkInvitation, getAccount, isStaging, issueInvite, phoneAuthEnabled, redeemInvite, register,
  registerPhone, revokeInvite, updateDisplayName, type Account, type InvitationSet, type TermsAcceptance } from './firebase';
import { TermsConsent, TermsNotice } from './TermsNotice';
import { InstallSettings, PushSettings } from './AppDeviceSettings';
import { pushConfigured, pushEnabled, registerPush, stopPush } from './push';
import type { Locale } from './plan';
import { ProgramAdmin } from './ProgramAdmin';
import { PairingAdmin } from './PairingAdmin';
import { Reports } from './Reports';
import { AppearanceSettings, type Appearance } from './AppearanceSettings';
import { updateAppBadge } from './pwa';
import { startupTimeout, withStartupTimeout } from './startup';

const emailAction = isStaging ? { url: window.location.origin } : undefined;

function message(error: unknown, t: AccountText) {
  const code = (error as { code?: string } | null)?.code;
  const detail = (error as { message?: string } | null)?.message;
  switch (detail) {
    case 'verify-email': return t.verifyEmail;
    case 'invalid-invite': return t.invalidInvite;
    case 'unavailable-invite': return t.unavailableInvite;
    case 'invalid-profile': return t.invalidProfile;
    case 'invalid-display-name': return t.invalidName;
    case 'admin-required': return t.access;
    case 'invalid-email': return t.invalidEmail;
    case 'invalid-password': return t.weakPassword;
    case 'email-taken': return t.emailTaken;
    case 'invalid-phone-number': return t.invalidSmsPhone;
    case 'phone-auth-unavailable': return t.smsUnavailable;
    case 'terms-required': return t.termsRequired;
    case 'terms-version-changed': return t.termsChanged;
  }
  switch (code) {
    case 'auth/invalid-credential': case 'auth/user-not-found': case 'auth/wrong-password': return t.credentials;
    case 'auth/email-already-in-use': return t.emailTaken;
    case 'auth/weak-password': return t.weakPassword;
    case 'auth/invalid-phone-number': return t.invalidSmsPhone;
    case 'auth/invalid-verification-code': return t.invalidSmsCode;
    case 'auth/code-expired': case 'auth/session-expired': return t.expiredSmsCode;
    case 'auth/admin-restricted-operation': return t.smsSignInUnavailable;
    case 'auth/operation-not-allowed': return t.smsUnavailable;
    case 'auth/too-many-requests': case 'auth/quota-exceeded': case 'functions/resource-exhausted': return t.tryLater;
    default: return t.unavailable;
  }
}

function useAction(t: AccountText) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<keyof AccountText>();
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(undefined);
    try {
      await action();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return {
    busy, run, setNotice,
    clearFeedback: () => { setError(null); setNotice(undefined); },
    feedback: <>{error != null && <p role="alert">{message(error, t)}</p>}{notice && <p role="status">{t[notice]}</p>}</>,
  };
}

function fields(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  return (name: string) => String(data.get(name) ?? '');
}

function RememberDevice({ label, remember = true }: { label: string; remember?: boolean }) {
  return <label className="remember"><input name="remember" type="checkbox" defaultChecked={remember} />{label}</label>;
}

function PhoneCodeForm({ locale, registration, onChangeInvite, onBack }: {
  locale: Locale; registration?: { code: string; terms: TermsAcceptance }; onChangeInvite?: () => void; onBack: () => void;
}) {
  const t = accountMessages[locale];
  const action = useAction(t);
  const [phone, setPhone] = useState('');
  const [remember, setRemember] = useState(true);
  const [challenge, setChallenge] = useState<ConfirmationResult>();
  const input = useRef<HTMLInputElement>(null);
  const captcha = useRef<HTMLDivElement>(null);

  useEffect(() => { input.current?.focus(); }, [challenge]);

  return <form onSubmit={(event) => {
    const value = fields(event);
    void action.run(async () => {
      if (challenge) {
        await challenge.confirm(value('smsCode'));
        return;
      }
      const digits = phone.trim().replace(/[\s().-]/g, '');
      const phoneNumber = /^\d{10}$/.test(digits) ? `+1${digits}` : digits;
      if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) throw new Error('invalid-phone-number');
      auth.languageCode = locale;
      const keepSession = Boolean(value('remember'));
      setRemember(keepSession);
      await setPersistence(auth, keepSession ? browserLocalPersistence : browserSessionPersistence);
      if (registration) await registerPhone({ ...registration, phoneNumber });
      if (!captcha.current) throw new Error('phone-auth-unavailable');
      const verifier = new RecaptchaVerifier(auth, captcha.current, { size: 'invisible' });
      try {
        const confirmation = await signInWithPhoneNumber(auth, phoneNumber, verifier);
        setPhone(phoneNumber);
        setChallenge(confirmation);
      } finally {
        verifier.clear();
      }
    });
  }}>
    {challenge ? <>
      <p role="status">{t.smsCodeSent} <bdi>{phone}</bdi></p>
      <label key="code">{t.smsCode}<input ref={input} name="smsCode" type="text" inputMode="numeric"
        autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} /></label>
      <button disabled={action.busy}>{t.verifySmsCode}</button>
      <button type="button" className="secondary" disabled={action.busy} onClick={() => {
        setChallenge(undefined);
        action.clearFeedback();
      }}>{t.changePhoneOrResend}</button>
    </> : <>
      <label key="phone">{t.mobilePhone}<input ref={input} name="mobilePhone" type="tel" autoComplete="tel"
        value={phone} onChange={(event) => setPhone(event.target.value)} required maxLength={32} /></label>
      <small>{t.smsPhoneHelp}</small>
      {isStaging && <small>{t.smsNotice}</small>}
      <RememberDevice label={t.remember} remember={remember} />
      <button disabled={action.busy}>{t.sendSmsCode}</button>
    </>}
    <div ref={captcha} />
    <button type="button" className="secondary" disabled={action.busy} onClick={onBack}>{t.useEmail}</button>
    {onChangeInvite && <button type="button" className="secondary" disabled={action.busy} onClick={onChangeInvite}>{t.changeInvite}</button>}
    {action.feedback}
  </form>;
}

function InvitationEntry({ locale }: { locale: Locale }) {
  const t = accountMessages[locale];
  const [confirmedCode, setConfirmedCode] = useState('');
  const [terms, setTerms] = useState<TermsAcceptance>();
  const [byPhone, setByPhone] = useState(false);
  const action = useAction(t);
  const emailInput = useRef<HTMLInputElement>(null);
  function changeInvite() {
    setConfirmedCode('');
    setTerms(undefined);
    setByPhone(false);
    action.clearFeedback();
  }
  useEffect(() => {
    if (terms && !byPhone) emailInput.current?.focus();
  }, [terms, byPhone]);

  return (
    <section className="card account-panel entry-invitation" aria-labelledby="invitation-heading">
      <h2 id="invitation-heading">{t.register}</h2>
      {!confirmedCode && <p>{t.registerHelp}</p>}
      {terms && <p>{t.inviteConfirmed}</p>}
      {confirmedCode && !terms ? <TermsConsent locale={locale} onAccept={setTerms} onBack={changeInvite} />
        : terms && byPhone ? <PhoneCodeForm locale={locale} registration={{ code: confirmedCode, terms }}
        onChangeInvite={changeInvite} onBack={() => setByPhone(false)} />
        : terms ? <form key="register" onSubmit={(event) => {
        const value = fields(event);
        const email = value('email').trim();
        const password = value('password');
        void action.run(async () => {
          auth.languageCode = locale;
          await setPersistence(auth, value('remember') ? browserLocalPersistence : browserSessionPersistence);
          await register({ code: confirmedCode, terms, email, password });
          const result = await signInWithEmailAndPassword(auth, email, password);
          await sendEmailVerification(result.user, emailAction);
        });
      }}>
        <label>{t.email}<input ref={emailInput} name="email" type="email" autoComplete="section-register email" required /></label>
        <label>{t.password}<input name="password" type="password" autoComplete="section-register new-password" minLength={6} maxLength={128} required /></label>
        <RememberDevice label={t.remember} />
        <button disabled={action.busy}>{t.register}</button>
        {phoneAuthEnabled && <button type="button" className="secondary" disabled={action.busy} onClick={() => {
          setByPhone(true);
          action.clearFeedback();
        }}>{t.usePhone}</button>}
        <button type="button" className="secondary" disabled={action.busy} onClick={changeInvite}>{t.changeInvite}</button>
        {action.feedback}
      </form> : <form key="invite" onSubmit={(event) => {
        const code = fields(event)('code');
        void action.run(async () => {
          await checkInvitation({ code });
          setConfirmedCode(code);
        });
      }}>
        <label>{t.code}<CodeInput name="code" /></label>
        <button disabled={action.busy}>{t.checkInvite}</button>
        {action.feedback}
      </form>}
    </section>
  );
}

function SignIn({ locale }: { locale: Locale }) {
  const t = accountMessages[locale];
  const [reset, setReset] = useState(false);
  const [byPhone, setByPhone] = useState(false);
  const [email, setEmail] = useState('');
  const action = useAction(t);
  const title = reset ? t.reset : t.signIn;
  return <section className="card account-panel entry-sign-in" aria-labelledby="sign-in-heading">
    <h2 id="sign-in-heading">{title}</h2>
    {byPhone ? <PhoneCodeForm locale={locale} onBack={() => setByPhone(false)} /> : <form key={reset ? 'reset' : 'sign-in'} onSubmit={(event) => {
      const value = fields(event);
      void action.run(async () => {
        auth.languageCode = locale;
        if (reset) {
          try {
            await sendPasswordResetEmail(auth, email.trim(), emailAction);
          } catch (error) {
            if ((error as { code?: string })?.code !== 'auth/user-not-found') throw error;
          }
          action.setNotice(isStaging ? 'resetEmailSent' : 'resetSent');
          return;
        }
        await setPersistence(auth, value('remember') ? browserLocalPersistence : browserSessionPersistence);
        await signInWithEmailAndPassword(auth, email.trim(), value('password'));
      });
    }}>
      <label>{t.email}<input name="email" type="email" autoComplete="section-signin email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      {!reset && <>
        <label>{t.password}<input name="password" type="password" autoComplete="section-signin current-password" required /></label>
        <RememberDevice label={t.remember} />
      </>}
      <button disabled={action.busy}>{title}</button>
      {phoneAuthEnabled && !reset && <button type="button" className="secondary" disabled={action.busy} onClick={() => {
        setByPhone(true);
        action.clearFeedback();
      }}>{t.usePhone}</button>}
      <button type="button" className="secondary" disabled={action.busy} onClick={() => {
        setReset(!reset);
        action.clearFeedback();
      }}>{reset ? t.backToSignIn : t.forgotPassword}</button>
      {action.feedback}
    </form>}
  </section>;
}

function SignedOutHome({ locale }: { locale: Locale }) {
  const t = accountMessages[locale];
  return <>
    <h1 className="entry-heading">{t.welcome}</h1>
    <p className="entry-note">{isStaging ? t.hostedEntry : t.local}</p>
    <div className="entry-grid">
      <InvitationEntry locale={locale} />
      <SignIn locale={locale} />
    </div>
  </>;
}

function CodeInput({ name, optional = false }: { name: string; optional?: boolean }) {
  return <input name={name} required={!optional} autoComplete="off" autoCapitalize="characters"
    spellCheck={false} minLength={7} maxLength={7} pattern="[A-Za-z0-9]{7}" />;
}

function VerifyEmail({ user, locale, onVerified }: { user: User; locale: Locale; onVerified: () => void }) {
  const t = accountMessages[locale];
  const action = useAction(t);
  return (
    <section className="card account-panel">
      <h1>{t.verify}</h1>
      <p>{isStaging ? t.verifyInbox : t.verifyHelp}</p>
      <div className="account-links">
        <button type="button" disabled={action.busy} onClick={() => void action.run(async () => {
          await user.reload();
          if (!user.emailVerified) throw new Error('verify-email');
          await user.getIdToken(true);
          onVerified();
        })}>{t.verified}</button>
        <button type="button" className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          auth.languageCode = locale;
          await sendEmailVerification(user, emailAction);
          action.setNotice('verificationSent');
        })}>{t.resend}</button>
      </div>
      {action.feedback}
    </section>
  );
}

function InviteForm({ user, locale, account, hasInvitation, onRedeemed, onLocale }: {
  user: User; locale: Locale; account: Account | null; hasInvitation: boolean;
  onRedeemed: (account: Account) => void; onLocale: (locale: Locale) => void;
}) {
  const t = accountMessages[locale];
  const action = useAction(t);
  return (
    <form onSubmit={(event) => {
      const value = fields(event);
      void action.run(async () => {
        const result = await redeemInvite({ code: value('code'), displayName: value('displayName'), phone: value('phone'), group: value('group'), locale });
        onRedeemed(result.data);
        action.setNotice('redeemed');
      });
    }}>
      {hasInvitation ? <details><summary>{t.changeInvite}</summary><label>{t.replacementCode}<CodeInput name="code" optional /></label></details>
        : <label>{t.code}<CodeInput name="code" /></label>}
      {!account && <>
        {user.email && <label>{t.email}<input type="email" value={user.email} readOnly /></label>}
        <label>{t.displayName}<input name="displayName" autoComplete="name" required maxLength={60} aria-describedby="onboarding-name-help" /></label>
        <small id="onboarding-name-help">{t.displayNameHelp}</small>
        <label>{t.phone}<input name="phone" type="tel" required autoComplete="tel" maxLength={32}
          defaultValue={user.phoneNumber ?? ''} readOnly={Boolean(user.phoneNumber)} aria-describedby="phone-help" /></label>
        <small id="phone-help">{user.phoneNumber ? t.verifiedPhoneHelp : t.phoneHelp}</small>
        <label>{t.group}<select name="group" defaultValue="" required>
          <option value="" disabled>{t.chooseGroup}</option>
          <option value="brothers">{t.brothers}</option><option value="sisters">{t.sisters}</option>
        </select></label>
        <label>{t.preference}<select value={locale} onChange={(event) => onLocale(event.target.value as Locale)}>
          <option value="en" lang="en">English</option><option value="zh-CN" lang="zh-CN">简体中文</option>
        </select></label>
      </>}
      <button disabled={action.busy}>{t.redeem}</button>
      {action.feedback}
    </form>
  );
}

function DisplayNameProfile({ account, locale, onSaved }: { account: Account; locale: Locale; onSaved: (name: string) => void }) {
  const t = accountMessages[locale];
  const action = useAction(t);
  return <>
    <form onSubmit={(event) => {
      const displayName = fields(event)('displayName');
      void action.run(async () => {
        const { data } = await updateDisplayName({ displayName });
        onSaved(data.displayName);
        action.setNotice('nameSaved');
      });
    }}>
      <label>{t.displayName}<input name="displayName" autoComplete="name" defaultValue={account.profile.displayName} required maxLength={60} /></label>
      <small>{t.displayNameHelp}</small>
      <button disabled={action.busy}>{t.saveName}</button>
      {action.feedback}
    </form>
  </>;
}

function AdminWorkspace({ locale }: { locale: Locale }) {
  const t = accountMessages[locale];
  const action = useAction(t);
  const [issued, setIssued] = useState<InvitationSet & { revoked: string[] }>();
  return (
    <div className="admin-workspace">
    <ProgramAdmin locale={locale} />
    <section className="card account-panel">
      <h2>{t.issue}</h2>
      <form onSubmit={(event) => {
        event.preventDefault();
        void action.run(async () => setIssued({ ...(await issueInvite()).data, revoked: [] }));
      }}>
        <p>{t.invitationHelp}</p>
        <button disabled={action.busy}>{t.issue}</button>
      </form>
      {issued && <div className="invite-result" role="status">
        <strong>{t.generated}</strong>
        {([['user', t.participant], ['admin', t.adminOnly], ['both', t.superUser]] as const).map(([type, label]) =>
          <div key={type}><strong>{label}</strong> {issued.revoked.includes(issued.codes[type]) ? <span>{t.revoked}</span> : <code>{issued.codes[type]}</code>}</div>)}
        <small>{t.expires} {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(issued.expiresAt)}</small>
      </div>}
      <form onSubmit={(event) => {
        const value = fields(event);
        void action.run(async () => {
          const code = value('revoke');
          await revokeInvite({ code });
          setIssued((current) => current && { ...current, revoked: [...current.revoked, code.trim().toUpperCase()] });
          action.setNotice('revoked');
        });
      }}>
        <label>{t.code}<CodeInput name="revoke" /></label>
        <button className="secondary" disabled={action.busy}>{t.revoke}</button>
      </form>
      {action.feedback}
    </section>
    <PairingAdmin locale={locale} />
    <Reports locale={locale} />
    </div>
  );
}

type AccountPage = 'home' | 'profile' | 'invite' | 'terms' | 'history' | 'install' | 'notifications';
type AccountProps = { locale: Locale; onLocale: (locale: Locale) => void; onPreferred: (locale: Locale) => void;
  appearance: Appearance; onAppearance: (appearance: Appearance) => void;
  menuTarget: HTMLElement | null; children: (uid: string, history: boolean, onHome: () => void) => ReactNode };
type MenuProps = { page: AccountPage; onPage: (page: AccountPage) => void; onSignOut?: () => void };

function AccountMenu({ target, locale, page, onPage, onSignOut, member, participant }: MenuProps & {
  target: HTMLElement | null; locale: Locale; member?: boolean; participant?: boolean;
}) {
  const t = accountMessages[locale];
  const menu = useRef<HTMLDetailsElement>(null);
  if (!target) return null;
  function choose(next: AccountPage) {
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    }
    onPage(next);
  }
  return createPortal(<details ref={menu} className="account-menu" onKeyDown={(event) => {
    if (event.key === 'Escape' && menu.current?.open) {
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    }
  }}>
    <summary aria-label={t.menu} title={t.menu}><span aria-hidden="true">☰</span></summary>
    <div className="account-menu-items">
      {page !== 'home' && <button type="button" onClick={() => choose('home')}>{t.backToApp}</button>}
      {member && <button type="button" onClick={() => choose('profile')}>{t.settings}</button>}
      {participant && <button type="button" onClick={() => choose('history')}>{t.history}</button>}
      {member && <button type="button" onClick={() => choose('invite')}>{t.addInvitation}</button>}
      <button type="button" onClick={() => choose('install')}>{t.installApp}</button>
      {participant && <button type="button" onClick={() => choose('notifications')}>{t.deviceNotifications}</button>}
      <button type="button" onClick={() => choose('terms')}>{t.termsTitle}</button>
      {onSignOut && <button type="button" onClick={() => { choose('home'); onSignOut(); }}>{t.signOut}</button>}
    </div>
  </details>, target);
}

function AccountPanel({ title, locale, onHome, children }: {
  title: string; locale: Locale; onHome: () => void; children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [title]);
  return <section className="card account-panel account-page">
    <button className="secondary" type="button" onClick={onHome}>{accountMessages[locale].backToApp}</button>
    <h1 ref={heading} tabIndex={-1}>{title}</h1>
    {children}
  </section>;
}

function MemberArea({ user, locale, onLocale, onPreferred, menuTarget, appearance, onAppearance, children, page, onPage, onSignOut }: AccountProps & MenuProps & { user: User }) {
  const t = accountMessages[locale];
  const [account, setAccount] = useState<Account | null>();
  const [hasInvitation, setHasInvitation] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const isParticipant = account?.roles.includes('participant') ?? false;
  useEffect(() => {
    if (isParticipant && pushConfigured && pushEnabled(user.uid)) void registerPush(user.uid, locale).catch(() => {});
  }, [isParticipant, locale, user.uid]);
  useEffect(() => {
    let active = true;
    withStartupTimeout(getAccount()).then(({ data }) => {
      if (!active) return;
      setAccount(data.account);
      setHasInvitation(data.hasInvitation);
      if (data.account) onPreferred(data.account.profile.locale);
    }).catch((error: unknown) => { if (active) setLoadError(error); });
    return () => { active = false; };
  }, [attempt, onPreferred]);

  const onHome = () => onPage('home');
  const install = page === 'install'
    ? <AccountPanel title={t.installApp} locale={locale} onHome={onHome}><InstallSettings locale={locale} /></AccountPanel>
    : null;
  if (account === undefined) return <>
    <AccountMenu target={menuTarget} locale={locale} page={page} onPage={onPage} onSignOut={onSignOut} />
    {page === 'terms' ? <AccountPanel title={t.termsTitle} locale={locale} onHome={onHome}><TermsNotice locale={locale} /></AccountPanel>
      : install ?? <section className="card account-panel">
        {loadError != null ? <><p role="alert">{message(loadError, t)}</p><button type="button" onClick={() => { setLoadError(null); setAttempt(attempt + 1); }}>{t.retry}</button></> : <p role="status">{t.loading}</p>}
      </section>}
  </>;

  const inviteForm = <InviteForm key={account ? 'member' : 'new'} user={user} locale={locale} account={account}
    hasInvitation={!account && hasInvitation} onRedeemed={setAccount} onLocale={onLocale} />;
  if (!account) return <>
    <AccountMenu target={menuTarget} locale={locale} page={page} onPage={onPage} onSignOut={onSignOut} />
    {page === 'terms' ? <AccountPanel title={t.termsTitle} locale={locale} onHome={onHome}><TermsNotice locale={locale} /></AccountPanel>
      : install ?? <section className="card account-panel"><h1>{t.onboarding}</h1>{inviteForm}</section>}
  </>;

  const isAdmin = account.roles.includes('admin');
  const adminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin';
  const showWorkspace = adminRoute || !isParticipant;
  return <>
    <AccountMenu target={menuTarget} locale={locale} page={page} onPage={onPage} onSignOut={onSignOut} member participant={isParticipant} />
    <div className="role-bar">
      <span>{t.activeRole} <strong>{showWorkspace && isAdmin ? t.admin : t.participant}</strong></span>
      {isParticipant && isAdmin && <nav className="view-links" aria-label={t.switchRole}>
        <a href="/" aria-current={!showWorkspace ? 'page' : undefined}>{t.participant}</a>
        <a href="/admin" aria-current={showWorkspace ? 'page' : undefined}>{t.admin}</a>
      </nav>}
    </div>
    {install ?? (page === 'terms' ? <AccountPanel title={t.termsTitle} locale={locale} onHome={onHome}><TermsNotice locale={locale} /></AccountPanel>
      : page === 'notifications' && isParticipant ? <AccountPanel title={t.deviceNotifications} locale={locale} onHome={onHome}>
        <PushSettings locale={locale} uid={user.uid} />
      </AccountPanel>
      : page === 'profile' ? <AccountPanel title={t.settings} locale={locale} onHome={onHome}>
        <AppearanceSettings locale={locale} appearance={appearance} onChange={onAppearance} />
        <section className="settings-profile">
          <h2>{t.myInformation}</h2>
          <dl>
            {account.profile.email && <div><dt>{t.email}</dt><dd>{account.profile.email}</dd></div>}
            {account.profile.phone && <div><dt>{t.phone}</dt><dd>{account.profile.phone}</dd></div>}
            {account.profile.group && <div><dt>{t.group}</dt><dd>{t[account.profile.group]}</dd></div>}
          </dl>
          <DisplayNameProfile account={account} locale={locale}
            onSaved={(displayName) => setAccount({ ...account, profile: { ...account.profile, displayName } })} />
        </section>
      </AccountPanel>
      : page === 'invite' ? <AccountPanel title={t.addInvitation} locale={locale} onHome={onHome}>{inviteForm}</AccountPanel>
      : page === 'history' && isParticipant ? children(user.uid, true, onHome)
      : showWorkspace ? isAdmin ? <><h1>{t.workspace}</h1><AdminWorkspace locale={locale} /></> : <p role="alert" className="card account-panel">{t.access}</p>
      : children(user.uid, false, onHome))}
  </>;
}

export function Accounts(props: AccountProps) {
  const t = accountMessages[props.locale];
  const [session, setSession] = useState<{ user: User; verified: boolean } | null>();
  const [sessionStalled, setSessionStalled] = useState(false);
  const [page, setPage] = useState<AccountPage>('home');
  const action = useAction(t);
  useEffect(() => {
    const timer = window.setTimeout(() => setSessionStalled(true), startupTimeout);
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      window.clearTimeout(timer);
      if (!user) updateAppBadge(0);
      setSession(user ? { user, verified: user.emailVerified || Boolean(user.phoneNumber && !user.email) } : null);
    });
    return () => { window.clearTimeout(timer); unsubscribe(); };
  }, []);
  if (session === undefined) return sessionStalled ? <section className="card account-panel">
    <p role="alert">{t.sessionStalled}</p>
    <button type="button" onClick={() => window.location.reload()}>{t.reloadApp}</button>
  </section> : <p role="status">{t.loading}</p>;
  const onSignOut = session ? () => void action.run(async () => {
    try { await stopPush(session.user.uid); } finally { await signOut(auth); }
  }) : undefined;
  return <>
    {action.feedback}
    {session?.verified ? <MemberArea key={session.user.uid} user={session.user} {...props}
      page={page} onPage={setPage} onSignOut={onSignOut} /> : <>
      <AccountMenu target={props.menuTarget} locale={props.locale} page={page} onPage={setPage} onSignOut={onSignOut} />
      {page === 'terms' ? <AccountPanel title={t.termsTitle} locale={props.locale} onHome={() => setPage('home')}><TermsNotice locale={props.locale} /></AccountPanel>
        : page === 'install' ? <AccountPanel title={t.installApp} locale={props.locale} onHome={() => setPage('home')}><InstallSettings locale={props.locale} /></AccountPanel>
        : session ? <VerifyEmail user={session.user} locale={props.locale} onVerified={() => setSession({ ...session, verified: true })} />
        : <SignedOutHome locale={props.locale} />}
    </>}
  </>;
}
