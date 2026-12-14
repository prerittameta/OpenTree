import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Gender } from '../types';
import type { Account, GoogleDetails, Store } from '../lib/backend';
import {
  CLAIM_DAYS,
  INVITATION_DAYS,
  cancelClaim,
  claimWords,
  formatDay,
  loadClaim,
  normaliseCode,
  previewInvitation,
  redeemInvitation,
  restorePerson,
  type Claim,
  type Preview,
} from '../lib/family';
import { explain, myPersonId, startFamily, applyGoogleDetails } from '../lib/remote';
import { RESEND_AFTER, type SignInState } from '../lib/signin';
import { t, useLanguage } from '../lib/i18n';
import { BrandMark, GoogleMark, Icon } from './Icon';
import { LangSwitch } from './LangSwitch';
import { Link } from './Link';
import { useAction } from './useAction';
import { useGooglePhoto } from './useGooglePhoto';

/** How a gate is shown: as a page of its own, or as a dialog over the page behind it, for the landing page to open. */
export interface Presentation {
  presentation?: 'page' | 'dialog';
  /** The dialog's way out: the close button, the Escape key and a press on the page behind. */
  onClose?(): void;
}

/** The page shown before the tree: one sheet of the family ledger on the plain canvas. */
function Gate({ children, presentation = 'page', onClose }: { children: ReactNode } & Presentation) {
  const { lang } = useLanguage();
  const sheetRef = useRef<HTMLDivElement>(null);
  const sheet = (
    <div ref={sheetRef} tabIndex={presentation === 'dialog' ? -1 : undefined} className={`gate-page${presentation === 'dialog' ? ' is-dialog' : ''}`} role={presentation === 'dialog' ? 'dialog' : undefined} aria-modal={presentation === 'dialog' ? true : undefined} aria-label={presentation === 'dialog' ? t(lang, 'signIn') : undefined}>
      <div className="gate-tools">
        <LangSwitch />
      </div>
      {presentation === 'dialog' && onClose && (
        <button type="button" className="icon-button gate-close" onClick={onClose} aria-label={t(lang, 'close')}>
          <Icon name="close" />
        </button>
      )}
      <p className="gate-brand">
        <BrandMark size={30} />
        <span className="brand-name">Open Tree</span>
      </p>
      {children}
    </div>
  );
  useEffect(() => {
    if (presentation !== 'dialog' || !onClose) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      before?.focus();
    };
  }, [presentation, onClose]);
  if (presentation === 'dialog') {
    return (
      <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}>
        {sheet}
      </div>
    );
  }
  return <main className="gate">{sheet}</main>;
}

/** An address that opens nothing for this viewer. It says the same for an id that is not theirs to see and an id that does not exist, and never repeats the address. */
export function NotAvailable({ what, home, homeLabel }: { what: 'tree' | 'page'; home: string; homeLabel: string }) {
  const { lang } = useLanguage();
  return (
    <Gate>
      <h1>{t(lang, what === 'tree' ? 'treeUnavailable' : 'pageUnavailable')}</h1>
      <p>{t(lang, 'unavailableBody')}</p>
      <Link className="button is-primary gate-main" to={home}>
        {homeLabel}
      </Link>
    </Gate>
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

interface SignInProps extends Presentation {
  state: Exclude<SignInState, { step: 'starting' } | { step: 'in' }>;
  onSend(email: string): void;
  onGoogle(): void;
  onStartOver(): void;
  /** Only in the practice mode of the dev server, where no email is sent. */
  onPracticeLink?(email: string): Promise<void>;
}

export function SignInScreen({ state, onSend, onGoogle, onStartOver, onPracticeLink, presentation, onClose }: SignInProps) {
  const { lang } = useLanguage();
  const [email, setEmail] = useState('');

  if (state.step === 'sent') return <CheckEmail state={state} onSend={onSend} onGoogle={onGoogle} onStartOver={onStartOver} onPracticeLink={onPracticeLink} presentation={presentation} onClose={onClose} />;

  const sending = state.step === 'sending';
  const leaving = state.step === 'leaving';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!sending && !leaving) onSend(email);
  };
  const problem = state.step === 'out' ? state.problem : undefined;
  const googleProblem = state.step === 'out' && state.where === 'google';

  return (
    <Gate presentation={presentation} onClose={onClose}>
      <h1>{t(lang, 'signInTitle')}</h1>
      <p>{t(lang, 'signInLede')}</p>
      <button type="button" className="button gate-main gate-google" disabled={sending || leaving} onClick={onGoogle}>
        <GoogleMark size={20} />
        {leaving ? t(lang, 'openingGoogle') : t(lang, 'continueGoogle')}
      </button>
      {problem && googleProblem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <p className="gate-or" aria-hidden="true">
        <span>{t(lang, 'or')}</span>
      </p>
      <form onSubmit={submit} noValidate>
        <label className="field">
          <span>{t(lang, 'email')}</span>
          <input
            type="email"
            name="email"
            value={sending ? state.email : email}
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="name@example.com"
            readOnly={sending || leaving}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <p className="hint">{t(lang, 'sendHint')}</p>
        {problem && !googleProblem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <button type="submit" className="button gate-main" disabled={sending || leaving}>
          {sending ? t(lang, 'sending') : t(lang, 'sendLink')}
        </button>
      </form>
      <p className="hint">{t(lang, 'invitedHint')}</p>
      <p className="hint">{t(lang, 'onlyPeople')}</p>
      <p className="hint">
        <a href="/about/">About</a> · <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a>
      </p>
    </Gate>
  );
}

function CheckEmail({ state, onSend, onStartOver, onPracticeLink, presentation, onClose }: SignInProps & { state: { step: 'sent' } }) {
  const wait = useSecondsUntil(state.at + RESEND_AFTER);

  return (
    <Gate presentation={presentation} onClose={onClose}>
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
  const google = account.google;
  const [given, setGiven] = useState(google?.given ?? '');
  const [surname, setSurname] = useState(google?.surname ?? '');
  const googlePhoto = useGooglePhoto(google?.photoUrl);
  const [usePhoto, setUsePhoto] = useState(true);
  const [gender, setGender] = useState<Gender | ''>('');
  const [familyName, setFamilyName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [claim, setClaim] = useState<Claim | null | 'unknown'>('unknown');

  /** Reads how this account's claim is going. When it has gone through, the tree is there to be read. */
  const checkClaim = async () => {
    try {
      const mine = await loadClaim(store);
      setClaim(mine);
      if (mine?.state === 'claimed') onStarted();
    } catch {
      setClaim(null);
    }
  };
  useEffect(() => {
    void checkClaim();
    // Once, when the screen opens. `store` does not change while it is open.
  }, []);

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
      const me = await startFamily(store, { familyName: family, given, surname, gender });
      // The tree is started either way: a picture that cannot be saved can be added from the profile.
      if (usePhoto && googlePhoto.step === 'ready') await applyGoogleDetails(store, me, { photo: googlePhoto.photo });
      onStarted();
    } catch (cause) {
      setError(explain(cause, 'A tree could not be started for this account. If you are already in a tree, choose “Look again”.'));
      setBusy(false);
    }
  };

  if (claim === 'unknown') return <Waiting>Looking for your invitation…</Waiting>;
  if (claim?.state === 'waiting') {
    return <WaitingClaim store={store} claim={claim} account={account} onCheck={checkClaim} onGivenUp={checkClaim} onSignOut={onSignOut} />;
  }
  const ended = claim ? claimWords(claim) : null;

  return (
    <Gate>
      <h1>You are signed in</h1>
      <p>
        Nobody in a family tree is linked to <strong className="gate-email">{account.email}</strong> yet.
      </p>
      {ended && (
        <div className="callout" role="note">
          <strong>{ended.title}</strong>
          <p>{ended.body}</p>
        </div>
      )}
      <EnterCode store={store} google={google} onJoined={onStarted} onWaiting={checkClaim} />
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
        {google && <p className="hint">Your name and photo come from your Google account. Change them here if you like.</p>}
        {googlePhoto.step === 'loading' && <p className="hint">Getting your Google photo…</p>}
        {googlePhoto.step === 'ready' && (
          <div className="google-photo">
            <img src={googlePhoto.photo} alt="" width={56} height={56} />
            <label className="check">
              <input type="checkbox" checked={usePhoto} onChange={(e) => setUsePhoto(e.target.checked)} />
              <span>Use my Google photo</span>
            </label>
          </div>
        )}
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

/** Where a relative's invitation code is entered, checked against the person it is for, and used. */
function EnterCode({ store, google, onJoined, onWaiting }: { store: Store; google?: GoogleDetails; onJoined(): void; onWaiting(): void }) {
  const [typed, setTyped] = useState('');
  const [preview, setPreview] = useState<{ code: string; who: Preview } | null>(null);
  const check = useAction('preview');
  const join = useAction('redeem');
  const code = normaliseCode(typed);
  const googlePhoto = useGooglePhoto(preview ? google?.photoUrl : undefined);
  const googleName = google?.given ? `${google.given} ${google.surname}`.trim() : '';
  const [takeName, setTakeName] = useState(false);
  const [takePhoto, setTakePhoto] = useState(false);

  const look = (e: FormEvent) => {
    e.preventDefault();
    if (!code) return;
    void check.run(async () => setPreview({ code, who: await previewInvitation(store, code) }));
  };

  if (preview) {
    const { who } = preview;
    const name = `${who.profileGiven} ${who.profileSurname}`.trim() || 'someone';
    return (
      <section className="gate-code" aria-label="Check the invitation">
        <h2>This invitation is for {name}</h2>
        <p>
          {who.invitedBy ? `${who.invitedBy} made it. ` : ''}It works until {formatDay(who.expiresAt)}. If you are {name}, join the tree.
        </p>
        <p className="hint">
          Your close relatives who have accounts are asked to agree first. Joining makes you close family to them.
        </p>
        {google && (
          <fieldset className="gate-offer">
            <legend>From your Google account</legend>
            {googleName && (
              <label className="check">
                <input type="checkbox" checked={takeName} onChange={(e) => setTakeName(e.target.checked)} />
                <span>Use my name, {googleName}</span>
              </label>
            )}
            {googlePhoto.step === 'ready' && (
              <label className="check">
                <input type="checkbox" checked={takePhoto} onChange={(e) => setTakePhoto(e.target.checked)} />
                <img src={googlePhoto.photo} alt="" width={32} height={32} />
                <span>Use my photo</span>
              </label>
            )}
            <p className="hint">These go on your profile once you have joined, and you can change them there.</p>
          </fieldset>
        )}
        <div className="gate-actions">
          <button
            type="button"
            className="button is-primary"
            disabled={join.busy}
            onClick={() =>
              void join.run(async () => {
                const status = await redeemInvitation(store, preview.code);
                // Only once the profile is theirs. The tree opens either way; what is not saved can be changed from the profile.
                if (status === 'claimed' && ((takeName && googleName) || (takePhoto && googlePhoto.step === 'ready'))) {
                  const me = await myPersonId(store).catch(() => null);
                  if (me) {
                    await applyGoogleDetails(store, me, {
                      ...(takeName && google && googleName ? { given: google.given, surname: google.surname } : {}),
                      ...(takePhoto && googlePhoto.step === 'ready' ? { photo: googlePhoto.photo } : {}),
                    });
                  }
                }
                setPreview(null);
                setTyped('');
                setTakeName(false);
                setTakePhoto(false);
                if (status === 'claimed') onJoined();
                else onWaiting();
              })
            }
          >
            {join.busy ? 'Joining…' : `Yes, I am ${who.profileGiven || 'this person'}`}
          </button>
          <button type="button" className="text-button" disabled={join.busy} onClick={() => { setPreview(null); setTakeName(false); setTakePhoto(false); join.clear(); }}>
            No, enter a different code
          </button>
        </div>
        {join.error && <p className="error" role="alert">{join.error}</p>}
      </section>
    );
  }

  return (
    <form className="gate-code" onSubmit={look} noValidate>
      <h2>Have an invitation code?</h2>
      <p className="hint">A relative can invite you from your profile in their tree. The code works once and lasts {INVITATION_DAYS} days.</p>
      <label className="field">
        <span>Invitation code</span>
        <input
          type="text"
          name="code"
          className="code-input"
          value={typed}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="xxxxxxxx-xxxxxxxx-xxxxxxxx-xxxxxxxx"
          onChange={(e) => { setTyped(e.target.value); check.clear(); }}
        />
      </label>
      {typed.trim() !== '' && !code && <p className="hint">A code has 32 letters and digits, usually in four groups of eight.</p>}
      {check.error && <p className="error" role="alert">{check.error}</p>}
      <button type="submit" className="button is-primary gate-main" disabled={!code || check.busy}>
        {check.busy ? 'Checking…' : 'Check the code'}
      </button>
    </form>
  );
}

/** An invitation was used and the relatives who have accounts are being asked. */
function WaitingClaim({ store, claim, account, onCheck, onGivenUp, onSignOut }: { store: Store; claim: Claim; account: Account; onCheck(): void; onGivenUp(): void; onSignOut(): void }) {
  const words = claimWords(claim)!;
  const giveUp = useAction('cancel claim');
  return (
    <Gate>
      <h1>{words.title}</h1>
      <p>{words.body}</p>
      <p className="hint">
        Started on {formatDay(claim.startedAt)}. A claim waits at most {CLAIM_DAYS} days. Signed in as {account.email}.
      </p>
      {giveUp.error && <p className="error" role="alert">{giveUp.error}</p>}
      <div className="gate-actions">
        <button type="button" className="button is-primary" onClick={onCheck}>
          Check again
        </button>
        <button type="button" className="button" disabled={giveUp.busy} onClick={() => void giveUp.run(async () => { await cancelClaim(store); onGivenUp(); })}>
          Give this up
        </button>
        <button type="button" className="text-button" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </Gate>
  );
}

/** Signed in as someone who removed themselves from the tree. */
export function RemovedSelf({ store, account, personId, onBack, onSignOut }: { store: Store; account: Account; personId: string; onBack(): void; onSignOut(): void }) {
  const bring = useAction('restore');
  return (
    <Gate>
      <h1>You are not in the tree</h1>
      <p>You removed yourself from the tree, so nobody can see you and you can see nobody. Nothing was deleted.</p>
      {bring.error && <p className="error" role="alert">{bring.error}</p>}
      <div className="gate-actions">
        <button type="button" className="button is-primary" disabled={bring.busy} onClick={() => void bring.run(async () => { await restorePerson(store, personId); onBack(); })}>
          {bring.busy ? 'Bringing you back…' : 'Bring me back'}
        </button>
        <button type="button" className="text-button" onClick={onSignOut}>
          Sign out
        </button>
      </div>
      <p className="hint">Signed in as {account.email}</p>
    </Gate>
  );
}
