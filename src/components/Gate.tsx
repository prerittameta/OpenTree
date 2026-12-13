import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Gender } from '../types';
import type { Account, Store } from '../lib/backend';
import { explain, startFamily } from '../lib/remote';
import { RESEND_AFTER, type SignInState } from '../lib/signin';
import { BrandMark } from './Icon';

/** The page shown before the tree: one sheet of the family ledger on the plain canvas. */
function Gate({ children }: { children: ReactNode }) {
  return (
    <main className="gate">
      <div className="gate-page">
        <p className="gate-brand">
          <BrandMark size={30} />
          <span className="brand-name">Open Tree</span>
        </p>
        {children}
      </div>
    </main>
  );
}

export function Waiting({ children }: { children: ReactNode }) {
  return (
    <main className="gate">
      <p className="gate-wait" role="status">
        <BrandMark size={30} />
        {children}
      </p>
    </main>
  );
}

/** Counts down to `until`, a time in milliseconds, once a second. */
function useSecondsUntil(until: number) {
  const left = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    setSeconds(left());
    const timer = setInterval(() => setSeconds(left()), 1000);
    return () => clearInterval(timer);
    // `left` only reads `until`.
  }, [until]);
  return seconds;
}

interface SignInProps {
  state: Exclude<SignInState, { step: 'starting' } | { step: 'in' }>;
  onSend(email: string): void;
  onStartOver(): void;
  /** Only in the practice mode of the dev server, where no email is sent. */
  onPracticeLink?(email: string): Promise<void>;
}

export function SignInScreen({ state, onSend, onStartOver, onPracticeLink }: SignInProps) {
  const [email, setEmail] = useState('');

  if (state.step === 'sent') return <CheckEmail state={state} onSend={onSend} onStartOver={onStartOver} onPracticeLink={onPracticeLink} />;

  const sending = state.step === 'sending';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!sending) onSend(email);
  };

  return (
    <Gate>
      <h1>Sign in to your family tree</h1>
      <p>Enter your email and we will send you a link. Open the link in this browser to sign in. There is no password to remember.</p>
      <form onSubmit={submit} noValidate>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            name="email"
            value={sending ? state.email : email}
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="name@example.com"
            readOnly={sending}
            autoFocus
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {state.step === 'out' && state.problem && (
          <p className="error" role="alert">
            {state.problem}
          </p>
        )}
        <button type="submit" className="button is-primary gate-main" disabled={sending}>
          {sending ? 'Sending…' : 'Send me a link'}
        </button>
      </form>
      <p className="hint">Only people who are already in a family tree here, or who start one, see anything after signing in.</p>
    </Gate>
  );
}

function CheckEmail({ state, onSend, onStartOver, onPracticeLink }: SignInProps & { state: { step: 'sent' } }) {
  const wait = useSecondsUntil(state.at + RESEND_AFTER);

  return (
    <Gate>
      <h1>Check your email</h1>
      <p>
        We sent a link to <strong className="gate-email">{state.email}</strong>. Open it in this browser, on this device, and you will be signed in.
      </p>
      <p className="hint">
        The link works once, for one hour, and only in the browser that asked for it. It can take a minute to arrive. If you cannot find it, look in your spam folder.
      </p>
      {state.problem && (
        <p className="error" role="alert">
          {state.problem}
        </p>
      )}
      <div className="gate-actions">
        <button type="button" className="button" disabled={wait > 0 || state.again} onClick={() => onSend(state.email)}>
          {state.again ? 'Sending…' : wait > 0 ? `Send it again in ${wait} seconds` : 'Send it again'}
        </button>
        <button type="button" className="text-button" onClick={onStartOver}>
          Use a different email
        </button>
      </div>
      {onPracticeLink && (
        <p className="gate-practice">
          Practice mode: no email is sent.{' '}
          <button type="button" className="text-button" onClick={() => void onPracticeLink(state.email)}>
            Open the link
          </button>
        </p>
      )}
    </Gate>
  );
}

interface StartProps {
  store: Store;
  account: Account;
  /** A tree was started: read it. */
  onStarted(): void;
  /** Look again for a profile linked to this account. */
  onRetry(): void;
  onSignOut(): void;
}

/** Signed in, but the account is nobody in any tree yet. The server shows such an account nothing. */
export function StartScreen({ store, account, onStarted, onRetry, onSignOut }: StartProps) {
  const [given, setGiven] = useState('');
  const [surname, setSurname] = useState('');
  const [gender, setGender] = useState<Gender | ''>('');
  const [familyName, setFamilyName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!given.trim()) return setError('Add your first name to continue.');
    if (!gender) return setError('Choose a gender to continue. It decides the relation names.');
    const family = familyName.trim() || surname.trim();
    if (!family) return setError('Add a name for the family, such as your surname.');
    setBusy(true);
    setError('');
    try {
      await startFamily(store, { familyName: family, given, surname, gender });
      onStarted();
    } catch (cause) {
      setError(explain(cause, 'A tree could not be started for this account. If you are already in a tree, choose “Look again”.'));
      setBusy(false);
    }
  };

  return (
    <Gate>
      <h1>You are signed in</h1>
      <p>
        Nobody in a family tree is linked to <strong className="gate-email">{account.email}</strong> yet.
      </p>
      <p className="hint">
        If a relative has added you to their tree, they need to link your profile to this email. Invitations for that are not ready yet. Once it is done, look again.
      </p>
      <div className="gate-actions">
        <button type="button" className="button" onClick={onRetry}>
          Look again
        </button>
        <button type="button" className="text-button" onClick={onSignOut}>
          Sign out
        </button>
      </div>

      <form className="gate-start" onSubmit={submit} noValidate>
        <h2>Or start a tree of your own</h2>
        <p className="hint">You will be its first member and its admin, and can add your relatives from your profile.</p>
        <label className="field">
          <span>Your first name</span>
          <input type="text" value={given} autoComplete="given-name" onChange={(e) => setGiven(e.target.value)} />
        </label>
        <label className="field">
          <span>Surname</span>
          <input type="text" value={surname} autoComplete="family-name" onChange={(e) => setSurname(e.target.value)} />
        </label>
        <label className="field">
          <span>Gender</span>
          <select value={gender} onChange={(e) => setGender(e.target.value as Gender | '')}>
            <option value="" disabled>
              Choose
            </option>
            <option value="m">Male</option>
            <option value="f">Female</option>
            <option value="o">Other</option>
          </select>
        </label>
        <label className="field">
          <span>Family name</span>
          <input type="text" value={familyName} placeholder={surname.trim() || 'Sharma'} onChange={(e) => setFamilyName(e.target.value)} />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button is-primary gate-main" disabled={busy}>
          {busy ? 'Starting…' : 'Start my own tree'}
        </button>
      </form>
    </Gate>
  );
}

/** Signed in, but the tree could not be fetched. */
export function LoadFailed({ account, offline, onRetry, onSignOut }: { account: Account; offline: boolean; onRetry(): void; onSignOut(): void }) {
  return (
    <Gate>
      <h1>The tree could not be opened</h1>
      <p>{offline ? 'Open Tree could not reach the server. Check your connection and try again.' : 'Something went wrong while fetching the tree. Try again in a little while.'}</p>
      <div className="gate-actions">
        <button type="button" className="button is-primary" onClick={onRetry}>
          Try again
        </button>
        <button type="button" className="text-button" onClick={onSignOut}>
          Sign out
        </button>
      </div>
      <p className="hint">Signed in as {account.email}</p>
    </Gate>
  );
}
