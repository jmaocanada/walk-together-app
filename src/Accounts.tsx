import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  browserLocalPersistence, browserSessionPersistence, onAuthStateChanged,
  sendEmailVerification, sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword, signOut, type User,
} from 'firebase/auth';
import { accountMessages, type AccountText } from './account-messages';
import { auth, checkInvitation, getAccount, issueInvite, redeemInvite, register, revokeInvite, updateDisplayName, type Account, type InvitationSet } from './firebase';
import type { Locale } from './plan';
import { ProgramAdmin } from './ProgramAdmin';
import { PairingAdmin } from './PairingAdmin';
import { Reports } from './Reports';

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
  }
  switch (code) {
    case 'auth/invalid-credential': case 'auth/user-not-found': case 'auth/wrong-password': return t.credentials;
    case 'auth/email-already-in-use': return t.emailTaken;
    case 'auth/weak-password': return t.weakPassword;
    case 'auth/too-many-requests': case 'functions/resource-exhausted': return t.tryLater;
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

function SignIn({ locale }: { locale: Locale }) {
  const t = accountMessages[locale];
  const [mode, setMode] = useState<'signIn' | 'register' | 'reset'>('signIn');
  const [email, setEmail] = useState('');
  const [confirmedCode, setConfirmedCode] = useState('');
  const action = useAction(t);
  const checkingInvite = mode === 'register' && !confirmedCode;
  return (
    <section className="card account-panel">
      <h1>{t[mode]}</h1>
      <p>{t.local}</p>
      {mode === 'register' && <p>{checkingInvite ? t.registerHelp : t.inviteConfirmed}</p>}
      {checkingInvite ? <form key="check-invite" onSubmit={(event) => {
        const code = fields(event)('code');
        void action.run(async () => {
          await checkInvitation({ code });
          setConfirmedCode(code);
        });
      }}>
        <label>{t.code}<CodeInput name="code" /></label>
        <button disabled={action.busy}>{t.checkInvite}</button>
        {action.feedback}
      </form> : <form key={mode} onSubmit={(event) => {
        const value = fields(event);
        void action.run(async () => {
          auth.languageCode = locale;
          if (mode === 'reset') {
            try {
              await sendPasswordResetEmail(auth, email.trim());
            } catch (error) {
              if ((error as { code?: string })?.code !== 'auth/user-not-found') throw error;
            }
            action.setNotice('resetSent');
            return;
          }
          await setPersistence(auth, value('remember') ? browserLocalPersistence : browserSessionPersistence);
          if (mode === 'register') {
            await register({ code: confirmedCode, email: email.trim(), password: value('password') });
            const result = await signInWithEmailAndPassword(auth, email.trim(), value('password'));
            await sendEmailVerification(result.user);
          } else {
            await signInWithEmailAndPassword(auth, email.trim(), value('password'));
          }
        });
      }}>
        <label>{t.email}<input name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        {mode !== 'reset' && <>
          <label>{t.password}<input name="password" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={mode === 'register' ? 6 : undefined} maxLength={mode === 'register' ? 128 : undefined} required /></label>
          <label className="remember"><input name="remember" type="checkbox" defaultChecked />{t.remember}</label>
        </>}
        <button disabled={action.busy}>{t[mode]}</button>
        {action.feedback}
      </form>}
      <div className="account-links">
        {mode === 'register' && confirmedCode && <button type="button" className="secondary" disabled={action.busy} onClick={() => {
          setConfirmedCode('');
          action.clearFeedback();
        }}>{t.changeInvite}</button>}
        {(['signIn', 'register', 'reset'] as const).filter((item) => item !== mode).map((item) => (
          <button type="button" className="secondary" key={item} disabled={action.busy} onClick={() => {
            setMode(item);
            setConfirmedCode('');
            action.clearFeedback();
          }}>{t[item]}</button>
        ))}
      </div>
    </section>
  );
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
      <p>{t.verifyHelp}</p>
      <div className="account-links">
        <button type="button" disabled={action.busy} onClick={() => void action.run(async () => {
          await user.reload();
          if (!user.emailVerified) throw new Error('verify-email');
          await user.getIdToken(true);
          onVerified();
        })}>{t.verified}</button>
        <button type="button" className="secondary" disabled={action.busy} onClick={() => void action.run(async () => {
          auth.languageCode = locale;
          await sendEmailVerification(user);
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
        <label>{t.email}<input type="email" value={user.email ?? ''} readOnly /></label>
        <label>{t.displayName}<input name="displayName" autoComplete="name" required maxLength={60} aria-describedby="onboarding-name-help" /></label>
        <small id="onboarding-name-help">{t.displayNameHelp}</small>
        <label>{t.phone}<input name="phone" type="tel" required autoComplete="tel" maxLength={32} aria-describedby="phone-help" /></label>
        <small id="phone-help">{t.phoneHelp}</small>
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
  const missingName = !account.profile.displayName;
  const [open, setOpen] = useState(missingName);
  return <details className="card account-panel display-name-profile" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>{missingName ? t.displayName : t.profile}</summary>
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
  </details>;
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

type AccountProps = { locale: Locale; onLocale: (locale: Locale) => void; onPreferred: (locale: Locale) => void; children: (uid: string) => ReactNode };

function MemberArea({ user, locale, onLocale, onPreferred, children }: AccountProps & { user: User }) {
  const t = accountMessages[locale];
  const [account, setAccount] = useState<Account | null>();
  const [hasInvitation, setHasInvitation] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    getAccount().then(({ data }) => {
      if (!active) return;
      setAccount(data.account);
      setHasInvitation(data.hasInvitation);
      if (data.account) onPreferred(data.account.profile.locale);
    }).catch((error: unknown) => { if (active) setLoadError(error); });
    return () => { active = false; };
  }, [attempt, onPreferred]);

  if (account === undefined) return <section className="card account-panel">
    {loadError != null ? <><p role="alert">{message(loadError, t)}</p><button type="button" onClick={() => { setLoadError(null); setAttempt(attempt + 1); }}>{t.retry}</button></> : <p role="status">{t.loading}</p>}
  </section>;

  const inviteForm = <InviteForm key={account ? 'member' : 'new'} user={user} locale={locale} account={account}
    hasInvitation={!account && hasInvitation} onRedeemed={setAccount} onLocale={onLocale} />;
  if (!account) return <section className="card account-panel"><h1>{t.onboarding}</h1>{inviteForm}</section>;

  const isAdmin = account.roles.includes('admin');
  const isParticipant = account.roles.includes('participant');
  const adminRoute = window.location.pathname.replace(/\/+$/, '') === '/admin';
  const showWorkspace = adminRoute || !isParticipant;
  return <>
    <nav className="account-links view-links" aria-label={t.workspace}>
      {isParticipant && <a href="/" aria-current={!showWorkspace ? 'page' : undefined}>{t.participant}</a>}
      {isAdmin && <a href="/admin" aria-current={showWorkspace ? 'page' : undefined}>{t.admin}</a>}
    </nav>
    <DisplayNameProfile account={account} locale={locale}
      onSaved={(displayName) => setAccount({ ...account, profile: { ...account.profile, displayName } })} />
    {showWorkspace
      ? isAdmin ? <><h1>{t.workspace}</h1><AdminWorkspace locale={locale} /></> : <p role="alert" className="card account-panel">{t.access}</p>
      : children(user.uid)}
    <details className="card account-panel add-invite"><summary>{t.addInvitation}</summary>{inviteForm}</details>
  </>;
}

export function Accounts(props: AccountProps) {
  const t = accountMessages[props.locale];
  const [session, setSession] = useState<{ user: User; verified: boolean } | null>();
  const action = useAction(t);
  useEffect(() => onAuthStateChanged(auth, (user) => setSession(user ? { user, verified: user.emailVerified } : null)), []);
  if (session === undefined) return <p role="status">{t.loading}</p>;
  if (!session) return <SignIn locale={props.locale} />;
  return <>
    <div className="sign-out">
      <button type="button" className="secondary" disabled={action.busy} onClick={() => void action.run(() => signOut(auth))}>{t.signOut}</button>
      {action.feedback}
    </div>
    {session.verified
      ? <MemberArea key={session.user.uid} user={session.user} {...props} />
      : <VerifyEmail user={session.user} locale={props.locale} onVerified={() => setSession({ ...session, verified: true })} />}
  </>;
}
