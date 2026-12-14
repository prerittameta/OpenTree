import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Store } from '../lib/backend';
import {
  adminSections,
  answerRequest,
  explainAction,
  formatDay,
  loadInvitations,
  loadRemoved,
  loadRequests,
  loadSentRequests,
  makeAdmin,
  namesIn,
  requestWords,
  restorePerson,
  sentRequestWords,
  stepDown,
  timeLeft,
  withdrawRequest,
  answeredWord,
  stateWord,
  type AdminSection,
  type Invitation,
  type Names,
  type Removed,
  type Request,
  type SentRequest,
} from '../lib/family';
import { buildGraph, fullName } from '../lib/graph';
import { fill, t, useLanguage, type CopyKey } from '../lib/i18n';
import type { TreeData } from '../types';
import { Icon } from './Icon';
import { useAction } from './useAction';

export type ManageTab = 'requests' | 'invitations' | 'admins' | 'removed';

const TAB_LABEL: Record<ManageTab, CopyKey> = {
  requests: 'requests',
  invitations: 'invitations',
  admins: 'familyAdmins',
  removed: 'peopleRemoved',
};

type Loaded<T> = { step: 'loading' } | { step: 'failed'; why: string } | { step: 'ready'; value: T };

/** Reads something from the server when the screen opens, and again whenever `again` is called. */
function useLoaded<T>(read: () => Promise<T>) {
  const [state, setState] = useState<Loaded<T>>({ step: 'loading' });
  const latest = useRef(read);
  latest.current = read;
  const again = useCallback(async () => {
    try {
      setState({ step: 'ready', value: await latest.current() });
    } catch (error) {
      setState((was) => (was.step === 'ready' ? was : { step: 'failed', why: explainAction(error, 'load') }));
    }
  }, []);
  useEffect(() => {
    void again();
  }, [again]);
  return [state, again] as const;
}

function Waiting({ state, children }: { state: Loaded<unknown>; children: ReactNode }) {
  const { lang } = useLanguage();
  if (state.step === 'loading') return <p className="hint" role="status">{t(lang, 'reading')}</p>;
  if (state.step === 'failed') return <p className="error" role="alert">{state.why}</p>;
  return <>{children}</>;
}

interface Props {
  store: Store;
  data: TreeData;
  tab: ManageTab;
  /** The tree may have changed: read it again. */
  onChanged(): Promise<unknown>;
  /** How many questions are waiting for an answer, after reading or answering. */
  onWaiting(count: number): void;
  onClose(): void;
}

export function Manage({ store, data, tab: first, onChanged, onWaiting, onClose }: Props) {
  const { lang } = useLanguage();
  const [tab, setTab] = useState<ManageTab>(first);
  const graph = useMemo(() => buildGraph(data), [data]);
  const names = useMemo(() => namesIn(data, graph), [data, graph]);
  const sections = useMemo(() => adminSections(data, graph), [data, graph]);
  const tabs = (['requests', 'invitations', ...(sections.length ? ['admins'] : []), 'removed'] as ManageTab[]);
  const shown = tabs.includes(tab) ? tab : 'requests';
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sheet.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={t(lang, 'familyAndRequests')} ref={sheet} tabIndex={-1}>
        <header className="dialog-head">
          <h2>{t(lang, 'familyAndRequests')}</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t(lang, 'close')}>
            <Icon name="close" />
          </button>
        </header>
        <div className="segmented is-fitted dialog-tabs" role="group" aria-label={t(lang, 'whatToShow')}>
          {tabs.map((item) => (
            <button key={item} type="button" aria-pressed={shown === item} onClick={() => setTab(item)}>
              {t(lang, TAB_LABEL[item])}
            </button>
          ))}
        </div>
        <div className="dialog-body">
          {shown === 'requests' && <RequestsTab store={store} names={names} onChanged={onChanged} onWaiting={onWaiting} />}
          {shown === 'invitations' && <InvitationsTab store={store} names={names} />}
          {shown === 'admins' && <AdminsTab store={store} sections={sections} meId={data.meId} onChanged={onChanged} />}
          {shown === 'removed' && <RemovedTab store={store} onChanged={onChanged} />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

function RequestsTab({ store, names, onChanged, onWaiting }: { store: Store; names: Names; onChanged(): Promise<unknown>; onWaiting(count: number): void }) {
  const { lang } = useLanguage();
  const [mine, reloadMine] = useLoaded<Request[]>(() => loadRequests(store));
  const [sent, reloadSent] = useLoaded<SentRequest[]>(() => loadSentRequests(store));

  useEffect(() => {
    if (mine.step === 'ready') onWaiting(mine.value.filter((r) => r.state === 'open').length);
  }, [mine, onWaiting]);

  const refresh = async () => {
    await Promise.all([reloadMine(), reloadSent()]);
  };
  const open = mine.step === 'ready' ? mine.value.filter((r) => r.state === 'open') : [];
  const done = mine.step === 'ready' ? mine.value.filter((r) => r.state !== 'open') : [];

  return (
    <>
      <h3>{t(lang, 'waitingHeading')}</h3>
      <Waiting state={mine}>
        {open.length === 0 && <p className="hint">{t(lang, 'nobodyWaitingYou')}</p>}
        <ul className="items">
          {open.map((r) => (
            <RequestItem key={r.id} request={r} names={names} store={store} onAnswered={async () => { await refresh(); await onChanged(); }} />
          ))}
        </ul>
        {done.length > 0 && (
          <details className="earlier">
            <summary>{fill(lang, 'answered30', { n: String(done.length) })}</summary>
            <ul className="items is-quiet">
              {done.map((r) => (
                <li key={r.id} className="item">
                  <p className="item-title">{requestWords(r, names, lang).title}</p>
                  <p className="item-state">{answeredWord(r.state as Exclude<Request['state'], 'open'>, lang)}</p>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Waiting>

      <h3>{t(lang, 'askedByYou')}</h3>
      <Waiting state={sent}>
        {sent.step === 'ready' && sent.value.length === 0 && <p className="hint">{t(lang, 'notAsked')}</p>}
        <ul className="items">
          {sent.step === 'ready' &&
            sent.value.map((r) => <SentItem key={r.id} request={r} names={names} store={store} onChanged={async () => { await refresh(); await onChanged(); }} />)}
        </ul>
      </Waiting>
    </>
  );
}

function RequestItem({ request, names, store, onAnswered }: { request: Request; names: Names; store: Store; onAnswered(): Promise<unknown> }) {
  const { lang } = useLanguage();
  const words = requestWords(request, names, lang);
  const { busy, error, run } = useAction('answer');
  const answer = (accept: boolean) => run(async () => {
    await answerRequest(store, request.id, accept);
    await onAnswered();
  });
  return (
    <li className="item">
      <p className="item-title">{words.title}</p>
      <p className="item-body">{words.body}</p>
      <ul className="item-outcomes">
        <li>
          <strong>{t(lang, 'ifAccept')}</strong> {words.ifAccepted}
        </li>
        <li>
          <strong>{t(lang, 'ifDecline')}</strong> {words.ifDeclined}
        </li>
      </ul>
      <div className="item-actions">
        <button type="button" className="button is-primary" disabled={busy} onClick={() => void answer(true)}>
          Accept
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => void answer(false)}>
          Decline
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}

function SentItem({ request, names, store, onChanged }: { request: SentRequest; names: Names; store: Store; onChanged(): Promise<unknown> }) {
  const { lang } = useLanguage();
  const { busy, error, run } = useAction('withdraw');
  return (
    <li className="item">
      <p className="item-title">{sentRequestWords(request, names, lang)}</p>
      <p className="item-state">{stateWord(request.state, lang)}</p>
      {request.state === 'open' && (
        <div className="item-actions">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void run(async () => {
              await withdrawRequest(store, request.id);
              await onChanged();
            })}
          >
            Withdraw
          </button>
        </div>
      )}
      {request.state === 'open' && request.kind === 'relative' && <p className="hint">{t(lang, 'withdrawAlso')}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

const INVITATION_WORDS: Record<Invitation['state'], CopyKey> = {
  open: 'stateOpen',
  used: 'stateUsed',
  replaced: 'stateReplaced',
  expired: 'stateExpired',
};

function InvitationsTab({ store, names }: { store: Store; names: Names }) {
  const { lang } = useLanguage();
  const [list] = useLoaded<Invitation[]>(() => loadInvitations(store));
  const now = Date.now();
  const nameOf = (profile: string | null) => names.name(profile) ?? t(lang, 'someone');
  return (
    <>
      <p className="hint">
        To invite someone, open their profile and choose Invite. The code is shown once, works once and lasts 7 days. A newer invitation for the same person ends the earlier one.
      </p>
      <Waiting state={list}>
        {list.step === 'ready' && list.value.length === 0 && <p className="hint">{t(lang, 'noInvitations')}</p>}
        <ul className="items">
          {list.step === 'ready' &&
            list.value.map((i) => (
              <li key={i.id} className="item">
                <p className="item-title">{nameOf(i.profileId)}</p>
                <p className="item-state">
                  {t(lang, INVITATION_WORDS[i.state])}
                  {i.state === 'open' ? `. ${timeLeft(i.expiresAt, now)}, until ${formatDay(i.expiresAt)}` : `. Made on ${formatDay(i.createdAt)}`}
                </p>
              </li>
            ))}
        </ul>
      </Waiting>
    </>
  );
}

// ---------------------------------------------------------------------------
// Family admins
// ---------------------------------------------------------------------------

function AdminsTab({ store, sections, meId, onChanged }: { store: Store; sections: AdminSection[]; meId: string; onChanged(): Promise<unknown> }) {
  return (
    <>
      <p className="hint">
        An admin can edit the profiles in the family and hand the role on. Being an admin does not show you anything a relative has kept private. A family always keeps at least one admin.
      </p>
      {sections.map((s) => (
        <AdminFamily key={s.family.id} section={s} meId={meId} store={store} onChanged={onChanged} />
      ))}
    </>
  );
}

function AdminFamily({ section, meId, store, onChanged }: { section: AdminSection; meId: string; store: Store; onChanged(): Promise<unknown> }) {
  const { family, admins, members, last } = section;
  const [confirm, setConfirm] = useState<{ kind: 'make'; id: string } | { kind: 'down' } | null>(null);
  const make = useAction('make admin');
  const down = useAction('step down');

  return (
    <section className="admin-family">
      <h3>{family.name}</h3>
      <p className="item-state">Admins</p>
      <ul className="items">
        {admins.map((p) => (
          <li key={p.id} className="item is-row">
            <span>{fullName(p)}</span>
            {p.id === meId && <span className="pill">You</span>}
          </li>
        ))}
      </ul>

      {last ? (
        <p className="callout" role="note">
          You are the last admin of the {family.name} family, so you cannot step down yet. Make someone else an admin first.
        </p>
      ) : confirm?.kind === 'down' ? (
        <div className="confirm" role="group" aria-label="Step down">
          <p>
            Step down as admin of the {family.name} family? You stay in the family, but you can no longer edit other people’s profiles there or hand the role on. Another admin can make you an admin again.
          </p>
          <div className="item-actions">
            <button
              type="button"
              className="button is-primary"
              disabled={down.busy}
              onClick={() => void down.run(async () => {
                await stepDown(store, family.id);
                setConfirm(null);
                await onChanged();
              })}
            >
              Step down
            </button>
            <button type="button" className="button" disabled={down.busy} onClick={() => setConfirm(null)}>
              Stay an admin
            </button>
          </div>
        </div>
      ) : (
        <div className="item-actions">
          <button type="button" className="button" onClick={() => { down.clear(); setConfirm({ kind: 'down' }); }}>
            Step down as admin
          </button>
        </div>
      )}
      {down.error && <p className="error" role="alert">{down.error}</p>}

      <p className="item-state">Hand the role to a member</p>
      <p className="hint">Only someone who has signed in with an account of their own can be made an admin.</p>
      {members.length === 0 && <p className="hint">There is nobody else in this family to hand it to.</p>}
      <ul className="items">
        {members.map((p) => (
          <li key={p.id} className="item is-row">
            <span>{fullName(p)}</span>
            {confirm?.kind === 'make' && confirm.id === p.id ? (
              <span className="item-actions">
                <button
                  type="button"
                  className="button is-primary"
                  disabled={make.busy}
                  onClick={() => void make.run(async () => {
                    await makeAdmin(store, family.id, p.id);
                    setConfirm(null);
                    await onChanged();
                  })}
                >
                  Make {p.given} an admin
                </button>
                <button type="button" className="button" disabled={make.busy} onClick={() => setConfirm(null)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button type="button" className="button" onClick={() => { make.clear(); setConfirm({ kind: 'make', id: p.id }); }}>
                Make admin
              </button>
            )}
          </li>
        ))}
      </ul>
      {make.error && <p className="error" role="alert">{make.error}</p>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// People who were removed
// ---------------------------------------------------------------------------

function RemovedTab({ store, onChanged }: { store: Store; onChanged(): Promise<unknown> }) {
  const { lang } = useLanguage();
  const [list, again] = useLoaded<Removed[]>(() => loadRemoved(store));
  return (
    <>
      <p className="hint">{t(lang, 'removedNote')}</p>
      <Waiting state={list}>
        {list.step === 'ready' && list.value.length === 0 && <p className="hint">{t(lang, 'nobodyRemoved')}</p>}
        <ul className="items">
          {list.step === 'ready' &&
            list.value.map((r) => <RemovedItem key={r.profileId} removed={r} store={store} onBack={async () => { await again(); await onChanged(); }} />)}
        </ul>
      </Waiting>
    </>
  );
}

function RemovedItem({ removed, store, onBack }: { removed: Removed; store: Store; onBack(): Promise<unknown> }) {
  const { lang } = useLanguage();
  const { busy, error, run } = useAction('restore');
  return (
    <li className="item is-row">
      <span>
        {removed.name}
        <small className="item-state">{fill(lang, 'removedOn', { day: formatDay(removed.removedAt) })}</small>
      </span>
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={() => void run(async () => {
          await restorePerson(store, removed.profileId);
          await onBack();
        })}
      >
        {t(lang, 'bringBack')}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}
