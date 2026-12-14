import { useEffect, useMemo, useState } from 'react';
import type { TreeData } from '../types';
import type { Account, Store } from '../lib/backend';
import {
  answerRequest,
  claimWords,
  explainAction,
  formatDay,
  loadClaim,
  loadInvitations,
  loadRequests,
  loadSentRequests,
  namesIn,
  requestWords,
  sentRequestWords,
  withdrawRequest,
  type Claim,
  type Invitation,
  type Request,
  type SentRequest,
} from '../lib/family';
import {
  FILTERS,
  LAST_CHANGE_LABEL,
  MORE_CHANGES,
  PAGE,
  activityWords,
  filterOf,
  lastChange,
  lastChangeLine,
  loadActivity,
  type Activity,
  type ThreadFilter,
} from '../lib/activity';
import { buildGraph } from '../lib/graph';
import { groveCards, treesHeading, type GroveShape } from '../lib/groves';
import { THEME_LABEL, THEME_SETTINGS, type ThemeSetting } from '../lib/theme';
import { addressPath } from '../lib/address';
import { BrandMark, Icon } from './Icon';
import { Link } from './Link';
import { useAction } from './useAction';

interface Props {
  backend: Store;
  account: Account;
  data: TreeData;
  theme: ThemeSetting;
  onTheme(theme: ThemeSetting): void;
  onSignOut(): void;
  onReload(): Promise<TreeData | null>;
}

function useMedia(query: string) {
  const [holds, setHolds] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setHolds(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    window.addEventListener('resize', onChange);
    return () => {
      media.removeEventListener('change', onChange);
      window.removeEventListener('resize', onChange);
    };
  }, [query]);
  return holds;
}

interface Desk {
  requests: Request[];
  sent: SentRequest[];
  invitations: Invitation[];
  claim: Claim | null;
}

/** Trunk, one branch per generation, at most three nodes, with room between them. */
function GroveMark({ shape, color }: { shape: GroveShape; color: string }) {
  const tone = color === 'teal' ? 'teal' : 'marigold';
  const rows = shape.sapling || shape.rows.length === 0 ? [1] : shape.rows;
  const gap = 70 / Math.max(rows.length - 1, 1);
  const radius = Math.min(7, gap * 0.36);
  const yOf = (i: number) => 12 + (rows.length === 1 ? 28 : i * gap);
  const spots = (count: number) => (count <= 1 ? [50] : count === 2 ? [36, 64] : [24, 50, 76]);
  const nodes = rows.flatMap((count, i) => spots(count).map((cx) => ({ cx, cy: yOf(i), i })));
  const top = nodes.filter((node) => node.i === 0);
  const crown = top.reduce((best, node) => (Math.abs(node.cx - 50) < Math.abs(best.cx - 50) ? node : best));
  return (
    <svg className={`grove-tree is-${tone}`} viewBox="0 0 100 88" aria-hidden="true">
      <path d={`M50 84 V${yOf(0)}`} fill="none" stroke="currentColor" strokeWidth="3" />
      {rows.map((count, i) => {
        const xs = spots(count);
        if (xs.length < 2) return null;
        return <path key={i} d={`M${xs[0]} ${yOf(i)} H${xs[xs.length - 1]}`} fill="none" stroke="currentColor" strokeWidth="2" />;
      })}
      {nodes.map((node, i) => (
        <circle key={i} className={node === crown ? 'is-accent' : undefined} cx={node.cx} cy={node.cy} r={node === crown ? radius + 1.5 : radius} fill="currentColor" />
      ))}
    </svg>
  );
}

export function GroveHome({ backend: store, account, data, theme, onTheme, onSignOut, onReload }: Props) {
  const graph = useMemo(() => buildGraph(data), [data]);
  const cards = useMemo(() => groveCards(data, graph), [data, graph]);
  const who = useMemo(() => namesIn(data, graph), [data, graph]);
  const narrow = useMedia('(max-width: 760px)');
  const [pane, setPane] = useState<'trees' | 'desk'>('trees');
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ThreadFilter>('all');
  const [familyFilter, setFamilyFilter] = useState<string | null>(null);
  const [changes, setChanges] = useState<Activity[] | null>(null);
  const [changesError, setChangesError] = useState('');
  const [more, setMore] = useState(false);
  const earlier = useAction('load');
  const [menu, setMenu] = useState(false);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [deskError, setDeskError] = useState('');
  const answer = useAction('answer');
  const withdraw = useAction('withdraw');

  const reloadDesk = useMemo(() => {
    return async () => {
      try {
        const [requests, sent, invitations, claim] = await Promise.all([
          loadRequests(store),
          loadSentRequests(store),
          loadInvitations(store),
          loadClaim(store),
        ]);
        setDesk({ requests, sent, invitations, claim });
        setDeskError('');
      } catch (error) {
        setDeskError(explainAction(error, 'load'));
      }
    };
  }, [store]);

  useEffect(() => {
    void reloadDesk();
  }, [reloadDesk, data]);

  const reloadChanges = useMemo(() => {
    return async () => {
      try {
        const page = await loadActivity(store, PAGE);
        setChanges(page);
        setMore(page.length >= PAGE);
        setChangesError('');
      } catch (error) {
        setChangesError(explainAction(error, 'load'));
      }
    };
  }, [store]);

  useEffect(() => {
    void reloadChanges();
  }, [reloadChanges, data]);

  type Entry = { id: string; filter: ThreadFilter; at: number; label?: string; title: string; body: string; by?: string | null; families?: string[] };
  const events = useMemo(() => {
    const rows: Entry[] = [];
    for (const change of changes ?? []) {
      const words = activityWords(change, data, who);
      rows.push({
        id: `change-${change.kind}-${change.subjectId}-${change.withId ?? ''}-${change.group ?? ''}-${change.at}`,
        filter: filterOf(change.kind),
        at: change.at,
        label: words.label,
        title: words.text,
        body: words.by ? `By ${words.by}.` : '',
        by: words.by,
        families: change.familyIds,
      });
    }
    if (desk) {
      for (const request of desk.requests) {
        const words = requestWords(request, who);
        rows.push({ id: `in-${request.id}`, filter: 'requests', at: request.createdAt, title: words.title, body: words.body });
      }
      for (const request of desk.sent) {
        rows.push({
          id: `out-${request.id}`,
          filter: 'requests',
          at: request.createdAt,
          title: sentRequestWords(request, who),
          body: request.state === 'open' ? 'Still waiting for an answer.' : 'This request is no longer waiting.',
        });
      }
      for (const invitation of desk.invitations) {
        rows.push({
          id: `inv-${invitation.id}`,
          filter: 'all',
          at: invitation.createdAt,
          title: `Invitation ${invitation.state}`,
          body: invitation.state === 'open' ? `Open until ${formatDay(invitation.expiresAt)}.` : `Made ${formatDay(invitation.createdAt)}.`,
        });
      }
    }
    return rows.sort((a, b) => b.at - a.at);
  }, [changes, desk, data, who]);

  const myFamilies = useMemo(() => {
    const seen = new Set((changes ?? []).flatMap((change) => change.familyIds));
    return data.families.filter((family) => seen.has(family.id));
  }, [changes, data.families]);
  const familyChoice = myFamilies.some((family) => family.id === familyFilter) ? familyFilter : null;
  const shownEvents = events.filter((event) => {
    if (filter !== 'all' && event.filter !== filter) return false;
    if (familyChoice) return event.families?.includes(familyChoice) ?? false;
    return true;
  });
  const last = lastChangeLine(changes ? lastChange(changes) : null, data, who);

  const showEarlier = async () => {
    const oldest = changes?.[changes.length - 1];
    if (!oldest) return;
    const page = await loadActivity(store, PAGE, oldest.at);
    setChanges((have) => [...(have ?? []), ...page]);
    setMore(page.length >= PAGE);
  };

  const waitingClaim = desk?.claim?.state === 'waiting' ? claimWords(desk.claim) : null;
  const openInvites = desk?.invitations.filter((invitation) => invitation.state === 'open') ?? [];
  const toAnswer = desk?.requests.filter((request) => request.state === 'open') ?? [];
  const sentOpen = desk?.sent.filter((request) => request.state === 'open') ?? [];
  const me = graph.byId.get(data.meId);
  const whoName = me && who.name(me.id) ? who.name(me.id) : account.email;

  const after = async (work: () => Promise<void>) => {
    await work();
    await reloadDesk();
    await reloadChanges();
    await onReload().catch(() => undefined);
  };

  const trees = (
    <div className="grove-main">
      <section className="grove-hero">
        <p className="grove-eyebrow">Living groves</p>
        <h1>{treesHeading(cards.length)}</h1>
        <p className="grove-lede">Tap a grove for your role, the people you can see, and the door in. A linked tree keeps its own permissions.</p>
        <div className="grove-last" role="status" aria-live="polite">
          <p className="grove-last-heading">{changes || changesError ? last.heading : LAST_CHANGE_LABEL}</p>
          <p className="grove-last-text">{changesError ? changesError : changes ? last.text : 'Reading from the server…'}</p>
          {changes && changes[0] && <p className="grove-when">{formatDay(changes[0].at)}</p>}
        </div>
      </section>
      <section className="grove-grid">
        {cards.map((card) => {
          const open = openId === card.familyId;
          return (
            <article key={card.familyId} className={`grove-card${open ? ' is-open' : ''}`}>
              <button type="button" className="grove-face" aria-expanded={open} onClick={() => setOpenId(open ? null : card.familyId)}>
                <GroveMark shape={card.shape} color={card.color} />
                <span>
                  <h2>
                    {card.name}
                    {card.nativeName && <span className="grove-native">{card.nativeName}</span>}
                  </h2>
                  <span className="grove-meta">
                    {card.role} · {card.sizeLabel}
                  </span>
                </span>
              </button>
              {open && (
                <div className="grove-detail">
                  <dl>
                    <dt>Role</dt>
                    <dd>{card.role}</dd>
                    <dt>Size</dt>
                    <dd>{card.sizeLabel}</dd>
                    <dt>Admins</dt>
                    <dd>{card.adminsLabel}</dd>
                    <dt>Your place</dt>
                    <dd>{card.place}</dd>
                    <dt>How it joined</dt>
                    <dd>{card.joined}</dd>
                  </dl>
                  <Link className="button is-primary" to={addressPath({ page: 'tree', id: card.familyId })}>
                    Open {card.name}
                  </Link>
                </div>
              )}
            </article>
          );
        })}
      </section>
      <section className="grove-updates">
        <p className="grove-eyebrow">हाल के बदलाव / Recent changes</p>
        <div className="grove-filters" role="group" aria-label="Show">
          {FILTERS.map((item) => (
            <button key={item.id} type="button" className="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
        {myFamilies.length > 1 && (
          <div className="grove-filters" role="group" aria-label="Tree">
            <button type="button" className="button" aria-pressed={familyChoice === null} onClick={() => setFamilyFilter(null)}>
              सभी वृक्ष / All trees
            </button>
            {myFamilies.map((family) => (
              <button key={family.id} type="button" className="button" aria-pressed={familyChoice === family.id} onClick={() => setFamilyFilter(family.id)}>
                {family.name}
              </button>
            ))}
          </div>
        )}
        <div className="grove-thread">
          {shownEvents.length === 0 && (
            <p className="hint">{changes && changes.length === 0 && filter === 'all' ? 'अभी कोई बदलाव दर्ज नहीं / No changes recorded yet' : 'Nothing here yet. Changes, requests and invitations will show with their dates.'}</p>
          )}
          {shownEvents.map((event) => (
            <article key={event.id} className="grove-event">
              <p className="grove-when">
                {event.label ? `${event.label} · ` : ''}
                {formatDay(event.at)}
              </p>
              <h3>{event.title}</h3>
              {event.body && <p>{event.body}</p>}
            </article>
          ))}
        </div>
        {more && (
          <button type="button" className="button" disabled={earlier.busy} onClick={() => void earlier.run(showEarlier)}>
            {MORE_CHANGES}
          </button>
        )}
        {earlier.error && (
          <p className="error" role="alert">
            {earlier.error}
          </p>
        )}
      </section>
    </div>
  );

  const deskPane = (
    <aside className="grove-desk">
      <h2>Your desk</h2>
      <p className="grove-lede">Requests wait here until you answer. Invitations you made are listed without their codes.</p>
      {deskError && (
        <p className="error" role="alert">
          {deskError}
        </p>
      )}
      {!desk && !deskError && <p className="hint">Reading from the server…</p>}
      {waitingClaim && (
        <div className="grove-item">
          <h3>{waitingClaim.title}</h3>
          <p>{waitingClaim.body}</p>
        </div>
      )}
      {toAnswer.map((request) => {
        const words = requestWords(request, who);
        return (
          <div key={request.id} className="grove-item">
            <h3>{words.title}</h3>
            <p>{words.body}</p>
            <div className="actions">
              <button type="button" className="button is-primary" disabled={answer.busy} onClick={() => void answer.run(() => after(() => answerRequest(store, request.id, true)))}>
                Accept
              </button>
              <button type="button" className="button is-danger" disabled={answer.busy} onClick={() => void answer.run(() => after(() => answerRequest(store, request.id, false)))}>
                Decline
              </button>
            </div>
          </div>
        );
      })}
      {sentOpen.map((request) => (
        <div key={request.id} className="grove-item">
          <h3>{sentRequestWords(request, who)}</h3>
          <p>Waiting for an answer.</p>
          <button type="button" className="button" disabled={withdraw.busy} onClick={() => void withdraw.run(() => after(() => withdrawRequest(store, request.id)))}>
            Withdraw
          </button>
        </div>
      ))}
      {openInvites.map((invitation) => (
        <div key={invitation.id} className="grove-item">
          <h3>Open invitation</h3>
          <p>
            Made {formatDay(invitation.createdAt)}. Open until {formatDay(invitation.expiresAt)}. The code was shown once, when it was made.
          </p>
        </div>
      ))}
      {desk && !waitingClaim && toAnswer.length === 0 && sentOpen.length === 0 && openInvites.length === 0 && (
        <p className="hint">Nothing is waiting on you.</p>
      )}
      {answer.error && (
        <p className="error" role="alert">
          {answer.error}
        </p>
      )}
      {withdraw.error && (
        <p className="error" role="alert">
          {withdraw.error}
        </p>
      )}
    </aside>
  );

  return (
    <div className="grove-page">
      <header className="grove-bar">
        <div className="brand">
          <BrandMark size={26} />
          <span className="brand-name">Open Tree</span>
        </div>
        <span className="grove-spacer" />
        {narrow ? (
          <div className="grove-menu">
            <button type="button" className="icon-button grove-menu-button" aria-label="Account and theme" aria-expanded={menu} onClick={() => setMenu((open) => !open)}>
              <Icon name="more" />
            </button>
            {menu && (
              <div className="grove-menu-sheet">
                <div className="grove-themes" role="group" aria-label="Theme">
                  {THEME_SETTINGS.map((setting) => (
                    <button key={setting} type="button" className="button" aria-pressed={theme === setting} onClick={() => onTheme(setting)}>
                      {THEME_LABEL[setting]}
                    </button>
                  ))}
                </div>
                <button type="button" className="button" onClick={onSignOut}>
                  Sign out
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="grove-themes" role="group" aria-label="Theme">
              {THEME_SETTINGS.map((setting) => (
                <button key={setting} type="button" className="button" aria-pressed={theme === setting} onClick={() => onTheme(setting)}>
                  {THEME_LABEL[setting]}
                </button>
              ))}
            </div>
            <span className="grove-who">{whoName}</span>
            <button type="button" className="button" onClick={onSignOut}>
              Sign out
            </button>
          </>
        )}
      </header>
      {narrow && (
        <div className="grove-tabs">
          <button type="button" className="button" aria-pressed={pane === 'trees'} onClick={() => setPane('trees')}>
            Trees
          </button>
          <button type="button" className="button" aria-pressed={pane === 'desk'} onClick={() => setPane('desk')}>
            Your desk
          </button>
        </div>
      )}
      <div className="grove-columns">
        {(!narrow || pane === 'trees') && trees}
        {(!narrow || pane === 'desk') && deskPane}
      </div>
    </div>
  );
}
