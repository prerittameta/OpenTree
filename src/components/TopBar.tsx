import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Person, TreeData } from '../types';
import type { Account } from '../lib/backend';
import { fullName, type Graph } from '../lib/graph';
import { canSee } from '../lib/privacy';
import { t, useLanguage } from '../lib/i18n';
import { THEME_SETTINGS, ringColors, type ThemeSetting } from '../lib/theme';
import { LangSwitch } from './LangSwitch';
import { Avatar } from './Avatar';
import { BrandMark, Icon } from './Icon';
import type { ManageTab } from './Manage';

interface Props {
  data: TreeData;
  graph: Graph;
  viewerId: string;
  theme: ThemeSetting;
  /** Dotted family frames are drawn. Pressed on the switch while they are. */
  showFrames: boolean;
  comparing: boolean;
  /** Who is signed in. */
  account: Account;
  onSelect(id: string): void;
  onViewAs(id: string): void;
  onCompare(): void;
  onTheme(theme: ThemeSetting): void;
  onFrames(shown: boolean): void;
  onExport(): void;
  onSignOut(): void;
  /** Questions waiting for this person's answer. */
  waiting: number;
  /** Whether this person looks after a family, which is what the admin screen is for. */
  isAdmin: boolean;
  onManage(tab: ManageTab): void;
  /** Set while this browser still holds the tree the prototype kept before there was sign-in. */
  kept?: { onSave(): void; onRemove(): void };
  /** Leaves this tree for the grove home. Absent on a tree that is the whole app. */
  onBack?(): void;
}

function matches(p: Person, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return [p.given, p.surname, fullName(p), p.nativeName, p.nickname, p.maidenName].some((v) => v?.toLowerCase().includes(q));
}

/** A button with a small panel that closes on an outside tap or Escape. */
function Popover({ label, button, className, badge, children }: { label: string; button: ReactNode; className?: string; badge?: boolean; children(close: () => void): ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={`popover ${className ?? ''}`} ref={root}>
      <button type="button" className="bar-button" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {button}
        {badge && <span className="badge-dot" aria-hidden="true" />}
      </button>
      {open && <div className="popover-sheet">{children(() => setOpen(false))}</div>}
    </div>
  );
}

export function TopBar(props: Props) {
  const { data, graph, viewerId } = props;
  const { lang } = useLanguage();
  const [query, setQuery] = useState('');
  const [whoQuery, setWhoQuery] = useState('');

  const viewer = graph.byId.get(viewerId)!;
  const colorsOf = (p: Person) => ringColors(p, data.families);
  const found = data.people.filter((p) => canSee(data, graph, viewerId, p, 'identity') && matches(p, query)).slice(0, 8);
  const roleOf = (p: Person) =>
    data.families
      .filter((f) => f.admins.includes(p.id))
      .map((f) => `${f.name} admin`)
      .join(', ');

  const choose = (id: string) => {
    setQuery('');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    props.onSelect(id);
  };

  return (
    <header className="topbar">
      <div className="brand">
        {props.onBack && (
          <button type="button" className="bar-button is-small" onClick={props.onBack}>
            {t(lang, 'allTrees')}
          </button>
        )}
        <BrandMark size={26} />
        <span className="brand-name">Open Tree</span>
      </div>

      <form
        className="search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (found[0]) choose(found[0].id);
        }}
      >
        <Icon name="search" />
        <input type="search" value={query} placeholder={t(lang, 'findRelative')} aria-label={t(lang, 'findRelative')} onChange={(e) => setQuery(e.target.value)} />
        {query.trim() && (
          <ul className="search-results">
            {found.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => choose(p.id)}>
                  <Avatar person={p} size={32} colors={colorsOf(p)} />
                  <span>
                    {fullName(p)}
                    {p.nativeName && <small>{p.nativeName}</small>}
                  </span>
                </button>
              </li>
            ))}
            {!found.length && <li className="search-empty">{t(lang, 'nobodyByName')}</li>}
          </ul>
        )}
      </form>

      <button type="button" className={`bar-button is-accent${props.comparing ? ' is-on' : ''}`} onClick={props.onCompare}>
        <Icon name="relation" />
        <span className="wide-only">{t(lang, 'howRelated')}</span>
        <span className="narrow-only">{t(lang, 'relatedShort')}</span>
      </button>

      <Popover
        label={`Seeing the tree as ${fullName(viewer)}. Change`}
        className="pop-who"
        button={
          <>
            <Avatar person={viewer} size={26} colors={colorsOf(viewer)} />
            <span className="wide-only">{viewerId === data.meId ? t(lang, 'you') : viewer.given}</span>
            <Icon name="down" size={15} />
          </>
        }
      >
        {(close) => (
          <>
            <p className="sheet-title">{t(lang, 'seeTreeAs')}</p>
            <p className="sheet-note">{t(lang, 'seeTreeNote')}</p>
            <input className="sheet-search" type="search" value={whoQuery} placeholder={t(lang, 'typeName')} aria-label={t(lang, 'filterPeople')} onChange={(e) => setWhoQuery(e.target.value)} />
            <ul className="sheet-list">
              {data.people
                .filter((p) => canSee(data, graph, data.meId, p, 'identity') && (!whoQuery.trim() || matches(p, whoQuery)))
                .sort((a, b) => (a.id === data.meId ? -1 : b.id === data.meId ? 1 : fullName(a).localeCompare(fullName(b))))
                .map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={p.id === viewerId ? 'is-current' : ''}
                      onClick={() => {
                        props.onViewAs(p.id);
                        setWhoQuery('');
                        close();
                      }}
                    >
                      <Avatar person={p} size={30} colors={colorsOf(p)} />
                      <span>
                        {fullName(p)}
                        <small>{[p.id === data.meId && t(lang, 'you'), roleOf(p)].filter(Boolean).join(', ')}</small>
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        )}
      </Popover>

      <div className="lang-in-bar">
        <LangSwitch />
      </div>

      <div className="frames-in-bar">
        <div className="segmented lang-switch" role="group" aria-label={t(lang, 'frames')}>
          <button type="button" aria-pressed={props.showFrames} onClick={() => props.onFrames(!props.showFrames)}>
            {t(lang, 'frames')}
          </button>
        </div>
      </div>

      <Popover
        label={props.waiting > 0 ? `${t(lang, 'more')}. ${props.waiting}` : t(lang, 'more')}
        className="pop-menu"
        badge={props.waiting > 0}
        button={<Icon name="more" />}
      >
        {(close) => (
          <>
            <p className="sheet-title">{t(lang, 'family')}</p>
            <ul className="sheet-list">
              <li>
                <button type="button" onClick={() => { props.onManage('requests'); close(); }}>
                  <span>
                    {t(lang, 'requests')}
                    {props.waiting > 0 && <span className="count">{props.waiting}</span>}
                    <small>{props.waiting > 0 ? t(lang, 'waitingAnswer') : t(lang, 'requestsNote')}</small>
                  </span>
                </button>
              </li>
              <li>
                <button type="button" onClick={() => { props.onManage('invitations'); close(); }}>
                  {t(lang, 'invitations')}
                </button>
              </li>
              {props.isAdmin && (
                <li>
                  <button type="button" onClick={() => { props.onManage('admins'); close(); }}>
                    {t(lang, 'familyAdmins')}
                  </button>
                </li>
              )}
              <li>
                <button type="button" onClick={() => { props.onManage('removed'); close(); }}>
                  {t(lang, 'peopleRemoved')}
                </button>
              </li>
            </ul>
            <div className="lang-in-menu">
              <p className="sheet-title">{t(lang, 'language')}</p>
              <LangSwitch />
            </div>
            <p className="sheet-title">{t(lang, 'theme')}</p>
            <div className="segmented is-fitted" role="group" aria-label={t(lang, 'theme')}>
              {THEME_SETTINGS.map((setting) => (
                <button key={setting} type="button" aria-pressed={props.theme === setting} onClick={() => props.onTheme(setting)}>
                  {t(lang, setting === 'device' ? 'match' : setting)}
                </button>
              ))}
            </div>
            <p className="sheet-title">{t(lang, 'yourTree')}</p>
            <ul className="sheet-list">
              <li>
                <button type="button" onClick={() => { props.onExport(); close(); }}>
                  {t(lang, 'saveCopy')}
                </button>
              </li>
            </ul>
            <p className="sheet-note">{t(lang, 'copyNote')}</p>
            {props.kept && (
              <>
                <p className="sheet-note">{t(lang, 'keptNote')}</p>
                <ul className="sheet-list">
                  <li>
                    <button type="button" onClick={() => { props.kept?.onSave(); close(); }}>
                      {t(lang, 'saveKept')}
                    </button>
                  </li>
                  <li>
                    <button type="button" onClick={() => { props.kept?.onRemove(); close(); }}>
                      {t(lang, 'removeKept')}
                    </button>
                  </li>
                </ul>
              </>
            )}
            <p className="sheet-title">{t(lang, 'yourAccount')}</p>
            <p className="sheet-note sheet-account">{lang === 'hi' ? `${props.account.email} से साइन इन` : `Signed in as ${props.account.email}`}</p>
            <ul className="sheet-list">
              <li>
                <button type="button" onClick={() => { props.onSignOut(); close(); }}>
                  {t(lang, 'signOut')}
                </button>
              </li>
            </ul>
          </>
        )}
      </Popover>
    </header>
  );
}
