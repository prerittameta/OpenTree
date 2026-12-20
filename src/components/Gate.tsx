import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Gender, Lang } from '../types';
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
import { fill, t, useLanguage, type CopyKey } from '../lib/i18n';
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

  if (claim === 'unknown') return <Waiting><LookingForInvite /></Waiting>;
  if (claim?.state === 'waiting') {
    return <WaitingClaim store={store} claim={claim} account={account} onCheck={checkClaim} onGivenUp={checkClaim} onSignOut={onSignOut} />;
  }
  return <StartChoices store={store} account={account} claim={claim} onStarted={onStarted} onRetry={onRetry} onSignOut={onSignOut} onWaiting={checkClaim} />;
}

function LookingForInvite() {
  const { lang } = useLanguage();
  return <>{t(lang, 'lookingInvite')}</>;
}

/** The text of `key`, with `{token}` replaced by a node: for a name or an address that is shown in bold. */
function withNode(lang: Lang, key: CopyKey, token: string, node: ReactNode): ReactNode {
  const [before, after = ''] = t(lang, key).split(`{${token}}`);
  return (
    <>
      {before}
      {node}
      {after}
    </>
  );
}

/**
 * What an account with nobody linked to it can do: use a relative's code first, ask a
 * relative for one, or, as the last resort, start a tree of its own.
 */
export function StartChoices({ store, account, claim, onStarted, onRetry, onSignOut, onWaiting }: StartProps & { claim: Claim | null; onWaiting(): void }) {
  const { lang } = useLanguage();
  const google = account.google;
  const [given, setGiven] = useState(google?.given ?? '');
  const [surname, setSurname] = useState(google?.surname ?? '');
  const googlePhoto = useGooglePhoto(google?.photoUrl);
  const [usePhoto, setUsePhoto] = useState(true);
  const [gender, setGender] = useState<Gender | ''>('');
  const [familyName, setFamilyName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [asking, setAsking] = useState(false);
  const ended = claim ? claimWords(claim, lang) : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!given.trim()) return setError(t(lang, 'needFirst'));
    if (!gender) return setError(t(lang, 'needGender'));
    const family = familyName.trim() || surname.trim();
    if (!family) return setError(t(lang, 'needFamilyName'));
    setBusy(true);
    setError('');
    try {
      const me = await startFamily(store, { familyName: family, given, surname, gender });
      // The tree is started either way: a picture that cannot be saved can be added from the profile.
      if (usePhoto && googlePhoto.step === 'ready') await applyGoogleDetails(store, me, { photo: googlePhoto.photo });
      onStarted();
    } catch (cause) {
      setError(explain(cause, t(lang, 'startFailed')));
      setBusy(false);
    }
  };

  return (
    <Gate>
      <h1>{t(lang, 'startSignedIn')}</h1>
      <p>{withNode(lang, 'startNobody', 'email', <strong className="gate-email">{account.email}</strong>)}</p>
      {ended && (
        <div className="callout" role="note">
          <strong>{ended.title}</strong>
          <p>{ended.body}</p>
        </div>
      )}
      <EnterCode store={store} google={google} onJoined={onStarted} onWaiting={onWaiting} />
      <div className="gate-actions">
        <button type="button" className="button" onClick={onRetry}>
          {t(lang, 'lookAgain')}
        </button>
        <button type="button" className="text-button" onClick={onSignOut}>
          {t(lang, 'signOut')}
        </button>
      </div>

      <section className="gate-start" aria-label={t(lang, 'startOwn')}>
        <p className="hint">{t(lang, 'askRelativeLine')}</p>
        <div className="gate-actions">
          <button type="button" className="button" aria-expanded={asking} onClick={() => setAsking(!asking)}>
            {t(lang, 'askRelativeButton')}
          </button>
          {!starting && (
            <button type="button" className="text-button" onClick={() => setStarting(true)}>
              {t(lang, 'startOwn')}
            </button>
          )}
        </div>
        {asking && <AskRelative email={account.email} onClose={() => setAsking(false)} />}
        {starting && (
          <form onSubmit={submit} noValidate>
            <h2>{t(lang, 'startOwn')}</h2>
            <p className="hint">{t(lang, 'startOwnHint')}</p>
            {google && <p className="hint">{t(lang, 'startGoogleNote')}</p>}
            {googlePhoto.step === 'loading' && <p className="hint">{t(lang, 'gettingPhoto')}</p>}
            {googlePhoto.step === 'ready' && (
              <div className="google-photo">
                <img src={googlePhoto.photo} alt="" width={56} height={56} />
                <label className="check">
                  <input type="checkbox" checked={usePhoto} onChange={(e) => setUsePhoto(e.target.checked)} />
                  <span>{t(lang, 'useGooglePhoto')}</span>
                </label>
              </div>
            )}
            <label className="field">
              <span>{t(lang, 'firstName')}</span>
              <input type="text" value={given} autoComplete="given-name" onChange={(e) => setGiven(e.target.value)} />
            </label>
            <label className="field">
              <span>{t(lang, 'surname')}</span>
              <input type="text" value={surname} autoComplete="family-name" onChange={(e) => setSurname(e.target.value)} />
            </label>
            <label className="field">
              <span>{t(lang, 'gender')}</span>
              <select value={gender} onChange={(e) => setGender(e.target.value as Gender | '')}>
                <option value="" disabled>
                  {t(lang, 'choose')}
                </option>
                <option value="m">{t(lang, 'male')}</option>
                <option value="f">{t(lang, 'female')}</option>
                <option value="o">{t(lang, 'other')}</option>
              </select>
            </label>
            <label className="field">
              <span>{t(lang, 'familyNameLabel')}</span>
              <input type="text" value={familyName} placeholder={surname.trim() || 'Sharma'} onChange={(e) => setFamilyName(e.target.value)} />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="button gate-main" disabled={busy}>
              {busy ? t(lang, 'startingTree') : t(lang, 'startOwn')}
            </button>
          </form>
        )}
      </section>
    </Gate>
  );
}

/** A short message the person sends to a relative from their own phone or browser, with the address they signed in with. */
export function AskRelative({ email, onClose }: { email: string; onClose(): void }) {
  const { lang } = useLanguage();
  const message = fill(lang, 'askRelativeMessage', { email });
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };
  const share = () => {
    // Closing the share sheet is a refusal that needs no word.
    void navigator.share({ text: message }).catch(() => undefined);
  };
  return (
    <div className="code-box" role="group" aria-label={t(lang, 'askRelativeTitle')}>
      <p className="code-label">{t(lang, 'askRelativeTitle')}</p>
      <p data-testid="ask-message">{message}</p>
      <div className="item-actions">
        {canShare && (
          <button type="button" className="button is-primary" onClick={share}>
            {t(lang, 'shareMessage')}
          </button>
        )}
        <a className={`button${canShare ? '' : ' is-primary'}`} href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
          {t(lang, 'sendWhatsApp')}
        </a>
        <button type="button" className="button" onClick={() => void copy()}>
          <Icon name="copy" size={16} /> {t(lang, 'copyMessage')}
        </button>
        <button type="button" className="text-button" onClick={onClose}>
          {t(lang, 'close')}
        </button>
      </div>
      {copied === 'yes' && <p className="hint" role="status">{t(lang, 'copied')}</p>}
      {copied === 'failed' && <p className="hint" role="status">{t(lang, 'copyFailed')}</p>}
      <p className="hint">{t(lang, 'askRelativeNote')}</p>
    </div>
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
export function EnterCode({ store, google, onJoined, onWaiting }: { store: Store; google?: GoogleDetails; onJoined(): void; onWaiting(): void }) {
  const { lang } = useLanguage();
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
    const name = `${who.profileGiven} ${who.profileSurname}`.trim() || t(lang, 'someoneLower');
    return (
      <section className="gate-code" aria-label={t(lang, 'checkInvitation')}>
        <h2>{fill(lang, 'inviteIsFor', { name })}</h2>
        <p>
          {who.invitedBy ? fill(lang, 'inviteMadeBy', { who: who.invitedBy }) : ''}
          {fill(lang, 'inviteWorksUntil', { day: formatDay(who.expiresAt), name })}
        </p>
        <p className="hint">{t(lang, 'inviteCloseAsked')}</p>
        {google && (
          <fieldset className="gate-offer">
            <legend>{t(lang, 'fromGoogleAccount')}</legend>
            {googleName && (
              <label className="check">
                <input type="checkbox" checked={takeName} onChange={(e) => setTakeName(e.target.checked)} />
                <span>{fill(lang, 'useMyName', { name: googleName })}</span>
              </label>
            )}
            {googlePhoto.step === 'ready' && (
              <label className="check">
                <input type="checkbox" checked={takePhoto} onChange={(e) => setTakePhoto(e.target.checked)} />
                <img src={googlePhoto.photo} alt="" width={32} height={32} />
                <span>{t(lang, 'useMyPhoto')}</span>
              </label>
            )}
            <p className="hint">{t(lang, 'googleGoesOnProfile')}</p>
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
            {join.busy ? t(lang, 'joining') : fill(lang, 'yesIAm', { name: who.profileGiven || t(lang, 'thisPerson') })}
          </button>
          <button type="button" className="text-button" disabled={join.busy} onClick={() => { setPreview(null); setTakeName(false); setTakePhoto(false); join.clear(); }}>
            {t(lang, 'noDifferentCode')}
          </button>
        </div>
        {join.error && <p className="error" role="alert">{join.error}</p>}
      </section>
    );
  }

  return (
    <form className="gate-code" onSubmit={look} noValidate>
      <h2>{t(lang, 'haveCode')}</h2>
      <p className="hint">{fill(lang, 'codeHint', { days: String(INVITATION_DAYS) })}</p>
      <label className="field">
        <span>{t(lang, 'invitationCodeLabel')}</span>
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
      {typed.trim() !== '' && !code && <p className="hint">{t(lang, 'codeShape')}</p>}
      {check.error && <p className="error" role="alert">{check.error}</p>}
      <button type="submit" className="button is-primary gate-main" disabled={!code || check.busy}>
        {check.busy ? t(lang, 'checking') : t(lang, 'checkCode')}
      </button>
    </form>
  );
}

/** An invitation was used and the relatives who have accounts are being asked. */
function WaitingClaim({ store, claim, account, onCheck, onGivenUp, onSignOut }: { store: Store; claim: Claim; account: Account; onCheck(): void; onGivenUp(): void; onSignOut(): void }) {
  const { lang } = useLanguage();
  const words = claimWords(claim, lang)!;
  const giveUp = useAction('cancel claim');
  return (
    <Gate>
      <h1>{words.title}</h1>
      <p>{words.body}</p>
      <p className="hint">{fill(lang, 'claimStarted', { day: formatDay(claim.startedAt), days: String(CLAIM_DAYS), email: account.email })}</p>
      {giveUp.error && <p className="error" role="alert">{giveUp.error}</p>}
      <div className="gate-actions">
        <button type="button" className="button is-primary" onClick={onCheck}>
          {t(lang, 'checkAgain')}
        </button>
        <button type="button" className="button" disabled={giveUp.busy} onClick={() => void giveUp.run(async () => { await cancelClaim(store); onGivenUp(); })}>
          {t(lang, 'giveUpClaim')}
        </button>
        <button type="button" className="text-button" onClick={onSignOut}>
          {t(lang, 'signOut')}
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
