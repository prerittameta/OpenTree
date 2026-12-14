import { useEffect, useState } from 'react';
import { t, useLanguage, type CopyKey } from '../lib/i18n';
import type { SignIn } from '../lib/signin';
import { THEME_SETTINGS, type ThemeSetting } from '../lib/theme';
import { BrandMark } from './Icon';
import { LangSwitch } from './LangSwitch';
import { SignInScreen } from './Gate';

type SignState = Parameters<typeof SignInScreen>[0]['state'];

interface LandingProps {
  state: SignState;
  signIn: SignIn;
  onPracticeLink?: (email: string) => Promise<void>;
  /** The theme chosen on this browser, including Match the device. */
  theme: ThemeSetting;
  onTheme(theme: ThemeSetting): void;
  /** Opens the sign-in dialog on first paint. Tests use this; the page itself starts closed. */
  signInOpen?: boolean;
}

/**
 * The page at `/` before anyone has signed in. The family drawn here is invented
 * sample people. It is not a visitor's tree and it never asks the server for one.
 */
export function Landing({ state, signIn, onPracticeLink, theme, onTheme, signInOpen = false }: LandingProps) {
  const { lang } = useLanguage();
  const [open, setOpen] = useState(signInOpen);
  const [menu, setMenu] = useState(false);
  const showSignIn = () => setOpen(true);
  const themeButtons = (
    <div className="segmented is-fitted" role="group" aria-label={t(lang, 'theme')}>
      {THEME_SETTINGS.map((setting) => (
        <button key={setting} type="button" aria-pressed={theme === setting} onClick={() => onTheme(setting)}>
          {t(lang, setting === 'device' ? 'match' : setting)}
        </button>
      ))}
    </div>
  );

  return (
    <div className="landing">
      <header className="landing-bar">
        <a className="landing-brand" href="/">
          <BrandMark size={28} />
          <span className="brand-name">Open Tree</span>
        </a>
        <div className="landing-wide">
          <LangSwitch />
          {themeButtons}
        </div>
        <div className="landing-narrow">
          <button type="button" className="icon-button" aria-label={t(lang, 'accountAndTheme')} aria-expanded={menu} onClick={() => setMenu((on) => !on)}>
            <span aria-hidden="true">हि</span>
          </button>
          {menu && (
            <div className="grove-menu-sheet">
              <LangSwitch />
              {themeButtons}
            </div>
          )}
        </div>
        <button type="button" className="bar-button is-accent" onClick={showSignIn}>
          {t(lang, 'signIn')}
        </button>
      </header>
      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-copy">
            <p className="landing-tag">{t(lang, 'landingTag')}</p>
            <h1>{t(lang, 'landingTitle')}</h1>
            <RotatingLine />
            <p className="landing-lede">{t(lang, 'landingLede')}</p>
            <p className="landing-cta">
              <button type="button" className="bar-button is-accent" onClick={showSignIn}>
                {t(lang, 'signIn')}
              </button>
            </p>
          </div>
          <SampleFamily />
        </section>
        <section className="landing-points">
          <article>
            <PointIcon kind="ledger" />
            <div>
              <h2>{t(lang, 'forIndian')}</h2>
              <p>{t(lang, 'forIndianBody')}</p>
              <p>{t(lang, 'forIndianMore')}</p>
            </div>
          </article>
          <article>
            <PointIcon kind="lock" />
            <div>
              <h2>{t(lang, 'privacyTitle')}</h2>
              <p>{t(lang, 'privacyBody')}</p>
              <p>{t(lang, 'privacyMore')}</p>
            </div>
          </article>
          <article>
            <PointIcon kind="link" />
            <div>
              <h2>{t(lang, 'linkTitle')}</h2>
              <p>{t(lang, 'linkBody')}</p>
              <p>{t(lang, 'linkMore')}</p>
            </div>
          </article>
          <article>
            <PointIcon kind="book" />
            <div>
              <h2>{t(lang, 'openTitle')}</h2>
              <p>{t(lang, 'openBody')}</p>
              <p>{t(lang, 'openMore')}</p>
            </div>
          </article>
        </section>
      </main>
      <footer className="landing-foot">
        <a href="/about/">{t(lang, 'about')}</a>
        <a href="/privacy/">{t(lang, 'privacyLink')}</a>
        <a href="/terms/">{t(lang, 'terms')}</a>
        <a href="https://github.com/prerittameta/OpenTree">GitHub</a>
      </footer>
      {open && (
        <SignInScreen
          state={state}
          onSend={signIn.send}
          onGoogle={signIn.google}
          onStartOver={signIn.startOver}
          onPracticeLink={onPracticeLink}
          presentation="dialog"
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

const LANDING_LINES = ['landingLine1', 'landingLine2', 'landingLine3', 'landingLine4', 'landingLine5'] as const satisfies readonly CopyKey[];

/** About five seconds on each line, then a slow crossfade. Reduced motion keeps the first line. */
const LINE_MS = 5000;

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReduced(query.matches);
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);
  return reduced;
}

/**
 * One line under the headline. Every line is stacked in the same grid cell so the
 * tallest one holds the height and a shorter line does not shift the page.
 */
function RotatingLine() {
  const { lang } = useLanguage();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % LANDING_LINES.length), LINE_MS);
    return () => window.clearInterval(timer);
  }, [reduced]);
  const shown = reduced ? 0 : index;
  return (
    <div className="landing-rotate">
      {LANDING_LINES.map((key, at) => (
        <p key={key} className={at === shown ? 'is-on' : undefined} aria-hidden={at === shown ? undefined : true}>
          {t(lang, key)}
        </p>
      ))}
    </div>
  );
}

type Tone = 'clay' | 'peacock' | 'gold' | 'teal';

/** One invented person. `wait` is which generation they fade in with. */
function Person({ x, y, r, initial, name, tone, wait }: { x: number; y: number; r: number; initial: string; name: string; tone: Tone; wait: number }) {
  return (
    <g className={`landing-person wait-${wait}`}>
      <circle cx={x} cy={y} r={r} className={`sample-face is-${tone}`} />
      <text x={x} y={y + 4} textAnchor="middle" className={`sample-initial is-${tone}`}>
        {initial}
      </text>
      <text x={x} y={y + r + 18} textAnchor="middle" className="sample-name">
        {name}
      </text>
    </g>
  );
}

function Knot({ x, y }: { x: number; y: number }) {
  return <circle className="landing-knot" cx={x} cy={y} r={4.5} />;
}

/**
 * A Sharma and Mishra family of three generations, drawn and named for the page.
 * Nothing here is loaded from a signed-in tree.
 */
function SampleFamily() {
  const { lang } = useLanguage();
  const wife = t(lang, 'wife');
  const label = t(lang, 'sampleLabel');
  return (
    <div className="landing-draw">
      <svg className="landing-tree is-wide" viewBox="0 0 860 470" role="img" aria-label={label}>
        {/*
          Spine x=280. Each knot is the midpoint of its spouse line. The wife label
          sits just above that line, beside the knot, clear of the drop to Kabir.
          Names are in the band under each circle; drops stay in the gaps.
        */}
        <g className="landing-lines" fill="none">
          <path className="landing-branch" d="M231 36 H329" />
          <path className="landing-branch wait-1" d="M280 36 V172 M280 118 H88 V172 M280 118 H545 V172" />
          <path className="landing-branch wait-1" d="M62 172 H114 M249 172 H311 M514 172 H576" />
          <path className="landing-branch is-far" d="M694 172 H756" />
          <path className="landing-branch wait-2" d="M88 172 V298 M280 172 V312 M545 172 V248 H500 V298 M545 248 H590 V298" />
          <path className="landing-branch wait-2" d="M179 312 H381" />
          <path className="landing-branch wait-3" d="M280 312 V407" />
        </g>
        <Person x={215} y={36} r={16} initial="रा" name="Ramprasad" tone="clay" wait={0} />
        <Person x={345} y={36} r={16} initial="सा" name="Savitri" tone="gold" wait={0} />
        <Knot x={280} y={36} />
        <Person x={48} y={172} r={14} initial="म" name="Mahesh" tone="gold" wait={1} />
        <Person x={128} y={172} r={14} initial="क" name="Kamla" tone="teal" wait={1} />
        <Knot x={88} y={172} />
        <Person x={235} y={172} r={14} initial="सु" name="Suresh" tone="peacock" wait={1} />
        <Person x={325} y={172} r={14} initial="मी" name="Meena" tone="teal" wait={1} />
        <Knot x={280} y={172} />
        <Person x={500} y={172} r={14} initial="दि" name="Dinesh" tone="gold" wait={1} />
        <Person x={590} y={172} r={14} initial="अ" name="Anita" tone="peacock" wait={1} />
        <Knot x={545} y={172} />
        <Person x={680} y={172} r={14} initial="वि" name="Vikram" tone="teal" wait={2} />
        <Person x={770} y={172} r={14} initial="प्र" name="Prakash" tone="teal" wait={1} />
        <Person x={88} y={312} r={14} initial="आ" name="Aditi" tone="clay" wait={2} />
        <Person x={165} y={312} r={14} initial="अ" name="Arjun" tone="peacock" wait={2} />
        <Person x={395} y={312} r={14} initial="इ" name="Ishita" tone="teal" wait={2} />
        <Knot x={280} y={312} />
        <text className="sample-rel" x={296} y={305} textAnchor="start" dominantBaseline="middle">
          {wife}
        </text>
        <Person x={500} y={312} r={14} initial="रो" name="Rohit" tone="gold" wait={2} />
        <Person x={590} y={312} r={14} initial="प्रि" name="Priya" tone="peacock" wait={2} />
        <Person x={280} y={420} r={13} initial="क" name="Kabir" tone="gold" wait={3} />
        {/* Nested svg so the sway pivots on the garland, not the whole tree. */}
        <svg className="landing-garland" x="202" y="43" width="26" height="16" viewBox="0 0 26 16" aria-hidden="true">
          <path d="M5.5 6 A8 8 0 0 1 20.5 6" fill="none" stroke="var(--garland-deep)" strokeWidth="2.2" />
          <circle cx="5.5" cy="6" r="4.2" fill="var(--garland-bright)" />
          <circle cx="9.2" cy="8.2" r="4" fill="var(--garland-deep)" />
          <circle cx="13" cy="9" r="4.6" fill="var(--garland-bright)" />
          <circle cx="16.8" cy="8.2" r="4" fill="var(--garland-deep)" />
          <circle cx="20.5" cy="6" r="4.2" fill="var(--garland-bright)" />
        </svg>
      </svg>
      {/* Same people, stacked so a phone column stays full width and the names stay readable. */}
      <svg className="landing-tree is-narrow" viewBox="0 0 360 1290" role="img" aria-label={label}>
        <g className="landing-lines" fill="none">
          <path className="landing-branch" d="M136 44 H232" />
          <path className="landing-branch is-far" d="M134 176 H234" />
          <path className="landing-branch wait-1" d="M184 44 V128 H40 V1020" />
          <path className="landing-branch wait-1" d="M40 260 H160 V320 M126 320 H194 M40 560 H180 V620 M116 620 H244 M40 1020 H180 V1080 M116 1080 H244" />
          <path className="landing-branch wait-2" d="M160 320 V444 M180 620 V780 M86 780 H274 M180 1080 V1160 H120 V1204 M180 1160 H250 V1204" />
          <path className="landing-branch wait-3" d="M180 780 V905" />
        </g>
        <Person x={118} y={44} r={18} initial="रा" name="Ramprasad" tone="clay" wait={0} />
        <Person x={250} y={44} r={18} initial="सा" name="Savitri" tone="gold" wait={0} />
        <Knot x={184} y={44} />
        <Person x={118} y={176} r={16} initial="वि" name="Vikram" tone="teal" wait={2} />
        <Person x={250} y={176} r={16} initial="प्र" name="Prakash" tone="teal" wait={1} />
        <Person x={110} y={320} r={16} initial="म" name="Mahesh" tone="gold" wait={1} />
        <Person x={210} y={320} r={16} initial="क" name="Kamla" tone="teal" wait={1} />
        <Knot x={160} y={320} />
        <Person x={160} y={460} r={16} initial="आ" name="Aditi" tone="clay" wait={2} />
        <Person x={100} y={620} r={16} initial="सु" name="Suresh" tone="peacock" wait={1} />
        <Person x={260} y={620} r={16} initial="मी" name="Meena" tone="teal" wait={1} />
        <Knot x={180} y={620} />
        <Person x={70} y={780} r={16} initial="अ" name="Arjun" tone="peacock" wait={2} />
        <Person x={290} y={780} r={16} initial="इ" name="Ishita" tone="teal" wait={2} />
        <Knot x={180} y={780} />
        <text className="sample-rel" x={194} y={766} textAnchor="start" dominantBaseline="middle">
          {wife}
        </text>
        <Person x={180} y={920} r={15} initial="क" name="Kabir" tone="gold" wait={3} />
        <Person x={100} y={1080} r={16} initial="दि" name="Dinesh" tone="gold" wait={1} />
        <Person x={260} y={1080} r={16} initial="अ" name="Anita" tone="peacock" wait={1} />
        <Knot x={180} y={1080} />
        <Person x={120} y={1220} r={16} initial="रो" name="Rohit" tone="gold" wait={2} />
        <Person x={250} y={1220} r={16} initial="प्रि" name="Priya" tone="peacock" wait={2} />
        <svg className="landing-garland" x="103" y="52" width="29" height="18" viewBox="0 0 26 16" aria-hidden="true">
          <path d="M5.5 6 A8 8 0 0 1 20.5 6" fill="none" stroke="var(--garland-deep)" strokeWidth="2.2" />
          <circle cx="5.5" cy="6" r="4.2" fill="var(--garland-bright)" />
          <circle cx="9.2" cy="8.2" r="4" fill="var(--garland-deep)" />
          <circle cx="13" cy="9" r="4.6" fill="var(--garland-bright)" />
          <circle cx="16.8" cy="8.2" r="4" fill="var(--garland-deep)" />
          <circle cx="20.5" cy="6" r="4.2" fill="var(--garland-bright)" />
        </svg>
      </svg>
    </div>
  );
}

function PointIcon({ kind }: { kind: 'ledger' | 'lock' | 'link' | 'book' }) {
  const common = { className: 'landing-ico', width: 40, height: 40, viewBox: '0 0 40 40', 'aria-hidden': true as const };
  if (kind === 'ledger') {
    return (
      <svg {...common}>
        <rect x="8" y="6" width="22" height="28" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M13 14h12M13 20h12M13 26h8" stroke="var(--knot)" strokeWidth="2" />
      </svg>
    );
  }
  if (kind === 'lock') {
    return (
      <svg {...common}>
        <rect x="10" y="18" width="20" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M15 18v-4a5 5 0 0 1 10 0v4" fill="none" stroke="var(--knot)" strokeWidth="2" />
      </svg>
    );
  }
  if (kind === 'link') {
    return (
      <svg {...common}>
        <path d="M8 30 V16 M22 30 V16" stroke="currentColor" strokeWidth="2" />
        <circle cx="8" cy="14" r="4" fill="var(--knot)" />
        <circle cx="22" cy="14" r="4" fill="var(--sample-teal)" />
        <circle cx="32" cy="22" r="3" fill="var(--knot)" />
        <path d="M12 18 H29" stroke="var(--family-marigold-text)" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M8 10h12v22H8zM20 10h12v22H20z" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 16h6M24 16h6M12 22h6" stroke="var(--knot)" strokeWidth="1.6" />
    </svg>
  );
}
