/**
 * Invitations, requests, family admins and removing a person: what the screens
 * ask the database's functions, and the plain words they show for the answers.
 *
 * The server decides who may do each of these and what each person may be told.
 * The "may" helpers below only decide which buttons to show, from the part of the
 * tree the server sent; a button that should not have been shown still meets the
 * server's refusal, and `explainAction` turns that into a sentence. Nothing the
 * server withheld is rebuilt here.
 */
import type { Family, Gender, Lang, Person, TreeData } from '../types';
import { Refusal, type Row, type Store } from './backend';
import { fill, t, type CopyKey } from './i18n';
import { isDeceased, type Graph } from './graph';
import { groupablePartners } from './layout';
import { canSee, isAdminOf, isMinor } from './privacy';

/** How long an invitation works, as the database makes it. Said to the person making one. */
export const INVITATION_DAYS = 7;
/** How long a claim waits for answers before it ends. Said to the person claiming and to those asked. */
export const CLAIM_DAYS = 28;

const DAY = 24 * 3600 * 1000;

/** A time as the server sends it: an ISO string through the hosted API, a Date in the tests' database. */
const time = (value: unknown): number => {
  const t = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isNaN(t) ? 0 : t;
};
const id = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

// ---------------------------------------------------------------------------
// Codes and dates
// ---------------------------------------------------------------------------

/**
 * The code as the database accepts it, written however it was typed or pasted:
 * 32 letters and digits from 0 to f, in four groups. Null for anything that cannot be a code.
 */
export function normaliseCode(typed: string): string | null {
  const hex = typed.toLowerCase().replace(/[^0-9a-f]/g, '');
  if (hex.length !== 32) return null;
  return [0, 8, 16, 24].map((at) => hex.slice(at, at + 8)).join('-');
}

/** DD-MM-YYYY in both languages. The stored instant is not changed. */
export function formatDay(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

/** "7 days left", "1 day left", "Less than a day left" or "Ran out". */
export function timeLeft(expiresAt: number, now: number): string {
  const left = expiresAt - now;
  if (left <= 0) return 'Ran out';
  if (left < DAY) return 'Less than a day left';
  const days = Math.ceil(left / DAY);
  return `${days} ${days === 1 ? 'day' : 'days'} left`;
}

// ---------------------------------------------------------------------------
// Why the server said no, in plain words
// ---------------------------------------------------------------------------

export type Action =
  | 'invite'
  | 'preview'
  | 'redeem'
  | 'cancel claim'
  | 'answer'
  | 'withdraw'
  | 'make admin'
  | 'step down'
  | 'remove'
  | 'restore'
  | 'block'
  | 'load';

/** What the server's plain "no" means for each thing a person can ask for. */
const NOT_ALLOWED: Record<Action, CopyKey> = {
  invite: 'refuseInvite',
  preview: 'refuseCode',
  redeem: 'refuseCode',
  'cancel claim': 'refuseCancelClaim',
  answer: 'refuseAnswer',
  withdraw: 'refuseWithdraw',
  'make admin': 'refuseMakeAdmin',
  'step down': 'refuseStepDown',
  remove: 'refuseRemove',
  restore: 'refuseRestore',
  block: 'refuseBlock',
  load: 'refuseLoad',
};

const THREE_PARENTS = 'Bringing this person back would give someone three parents by birth.';

/** The one sentence the database words for people, which the screens say in their own terms. */
const LAST_ADMIN = 'A family needs an admin. Make someone else an admin first.';

/**
 * Why something was refused, for a person. The server's own message is never shown:
 * it was written for developers, or says the same "no" for every reason on purpose.
 */
export function explainAction(error: unknown, action: Action, lang: Lang = 'en'): string {
  if (error instanceof Refusal) {
    if (error.code === 'network') return t(lang, 'errNetwork');
    if (error.code === '42501') return t(lang, NOT_ALLOWED[action]);
    if (error.code === '22023' && error.message === LAST_ADMIN) return t(lang, 'errLastAdmin');
    if (error.code === '22023' && action === 'block') return t(lang, 'blockNameHint');
    if (error.code === '22023' && error.message === THREE_PARENTS && action === 'restore') return t(lang, 'errThreeParents');
  }
  return t(lang, 'errGeneric');
}

// ---------------------------------------------------------------------------
// What the database returns
// ---------------------------------------------------------------------------

export type InvitationState = 'open' | 'used' | 'replaced' | 'expired';

export interface Invitation {
  id: string;
  profileId: string | null;
  createdAt: number;
  expiresAt: number;
  state: InvitationState;
}

export async function loadInvitations(store: Store): Promise<Invitation[]> {
  const rows = await store.rows('my_invitations', ['created_at', 'invitation_id'], true);
  return rows
    .map((r) => ({
      id: String(r.invitation_id),
      profileId: id(r.profile_id),
      createdAt: time(r.created_at),
      expiresAt: time(r.expires_at),
      state: (['open', 'used', 'replaced', 'expired'].includes(String(r.state)) ? r.state : 'expired') as InvitationState,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export interface Issued {
  /** Shown once, when it is made. The server keeps only a fingerprint of it. */
  code: string;
  expiresAt: number;
}

/** Makes an invitation for a profile with no account. The code is in the answer and nowhere else. */
export async function createInvitation(store: Store, profileId: string): Promise<Issued> {
  const answer = await store.call('create_invitation', { profile_id: profileId });
  const row = (Array.isArray(answer) ? answer[0] : answer) as Row | undefined;
  if (!row || typeof row.code !== 'string') throw new Refusal('', 'No invitation came back.');
  return { code: row.code, expiresAt: time(row.expires_at) };
}

export interface Preview {
  profileGiven: string;
  profileSurname: string;
  invitedBy: string;
  expiresAt: number;
}

/** Whom a code is for. Only names. */
export async function previewInvitation(store: Store, code: string): Promise<Preview> {
  const answer = await store.call('preview_invitation', { code });
  const row = (Array.isArray(answer) ? answer[0] : answer) as Row | undefined;
  if (!row) throw new Refusal('42501', 'No invitation.');
  return {
    profileGiven: String(row.profile_given ?? ''),
    profileSurname: String(row.profile_surname ?? ''),
    invitedBy: String(row.invited_by_given ?? ''),
    expiresAt: time(row.expires_at),
  };
}

/** Uses a code. 'claimed' when the account now has its profile, 'waiting' when relatives have to agree first. */
export async function redeemInvitation(store: Store, code: string): Promise<'claimed' | 'waiting'> {
  const answer = await store.call('redeem_invitation', { code });
  const row = (Array.isArray(answer) ? answer[0] : answer) as Row | undefined;
  return row?.status === 'claimed' ? 'claimed' : 'waiting';
}

export type ClaimState = 'waiting' | 'claimed' | 'declined' | 'cancelled' | 'expired';

export interface Claim {
  state: ClaimState;
  startedAt: number;
  /** When a waiting claim ends if nobody has finished answering. */
  runsOutAt: number;
}

export async function loadClaim(store: Store): Promise<Claim | null> {
  const [row] = await store.rows('my_claim', ['started_at'], true);
  if (!row) return null;
  const state = String(row.state);
  if (!['waiting', 'claimed', 'declined', 'cancelled', 'expired'].includes(state)) return null;
  const startedAt = time(row.started_at);
  return { state: state as ClaimState, startedAt, runsOutAt: startedAt + CLAIM_DAYS * DAY };
}

export const cancelClaim = (store: Store) => store.call('cancel_claim', {}).then(() => undefined);

/**
 * What the account that is waiting to claim a profile is told. The server says
 * nothing about which relatives were asked or what they said, so neither does this.
 */
export function claimWords(claim: Claim, lang: Lang = 'en'): { title: string; body: string } | null {
  const day = formatDay(claim.runsOutAt);
  switch (claim.state) {
    case 'waiting':
      return { title: t(lang, 'claimJoin'), body: fill(lang, 'claimWaitBody', { day }) };
    case 'declined':
      return { title: t(lang, 'claimNo'), body: t(lang, 'claimNoBody') };
    case 'expired':
      return { title: fill(lang, 'claimExpiredTitle', { days: String(CLAIM_DAYS) }), body: fill(lang, 'claimExpiredBody', { day }) };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export type RequestKind = 'hold' | 'relative' | 'claim' | 'union';
export type RequestState = 'open' | 'accepted' | 'declined' | 'withdrawn';
export type Relation = 'child' | 'parent' | 'partner' | 'sibling' | 'relative';

const KINDS: RequestKind[] = ['hold', 'relative', 'claim', 'union'];
const STATES: RequestState[] = ['open', 'accepted', 'declined', 'withdrawn'];
const RELATIONS: Relation[] = ['child', 'parent', 'partner', 'sibling', 'relative'];

/** A question put to the signed-in person. */
export interface Request {
  id: string;
  kind: RequestKind;
  state: RequestState;
  relation: Relation | null;
  /** Null while the profile is hidden from this person. */
  profileId: string | null;
  /** Null where the person who asked is not in this person's tree. */
  askedBy: string | null;
  /** For a change to a marriage: what is proposed. */
  detail: Record<string, unknown> | null;
  createdAt: number;
}

export async function loadRequests(store: Store): Promise<Request[]> {
  const rows = await store.rows('my_requests', ['created_at', 'request_id'], true);
  return rows
    .map((r) => ({
      id: String(r.request_id),
      kind: (KINDS.includes(r.kind as RequestKind) ? r.kind : 'hold') as RequestKind,
      state: (STATES.includes(r.state as RequestState) ? r.state : 'withdrawn') as RequestState,
      relation: RELATIONS.includes(r.relation as Relation) ? (r.relation as Relation) : null,
      profileId: id(r.profile_id),
      askedBy: id(r.asked_by),
      detail: r.detail && typeof r.detail === 'object' ? (r.detail as Record<string, unknown>) : null,
      createdAt: time(r.created_at),
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export interface SentRequest {
  id: string;
  kind: 'relative' | 'union';
  state: RequestState;
  askedPerson: string | null;
  profileId: string | null;
  createdAt: number;
}

export async function loadSentRequests(store: Store): Promise<SentRequest[]> {
  const rows = await store.rows('my_sent_requests', ['created_at', 'request_id'], true);
  return rows
    .map((r) => ({
      id: String(r.request_id),
      kind: (r.kind === 'union' ? 'union' : 'relative') as 'relative' | 'union',
      state: (STATES.includes(r.state as RequestState) ? r.state : 'withdrawn') as RequestState,
      askedPerson: id(r.asked_person),
      profileId: id(r.profile_id),
      createdAt: time(r.created_at),
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export const answerRequest = (store: Store, requestId: string, accept: boolean) =>
  store.call('answer_request', { request_id: requestId, accept }).then(() => undefined);
export const withdrawRequest = (store: Store, requestId: string) => store.call('withdraw_request', { request_id: requestId }).then(() => undefined);

/** Names and genders as the signed-in person may see them. Null where they may not. */
export interface Names {
  name(personId: string | null): string | null;
  gender(personId: string | null): Gender | null;
}

/** Looks people up in the tree the server sent, showing a name only where the card is not locked. */
export function namesIn(data: TreeData, graph: Graph): Names {
  const known = (personId: string | null) => (personId ? graph.byId.get(personId) : undefined);
  return {
    name(personId) {
      const p = known(personId);
      if (!p || !canSee(data, graph, data.meId, p, 'identity')) return null;
      return `${p.given} ${p.surname}`.trim() || null;
    },
    gender(personId) {
      return known(personId)?.gender ?? null;
    },
  };
}

/** How a relative stands to the person asked, as they would say it. */
export function relationWord(relation: Relation | null, gender: Gender | null, lang: Lang = 'en'): string {
  switch (relation) {
    case 'child':
      return t(lang, gender === 'm' ? 'wordSon' : gender === 'f' ? 'wordDaughter' : 'wordChild');
    case 'parent':
      return t(lang, gender === 'm' ? 'wordFather' : gender === 'f' ? 'wordMother' : 'wordParent');
    case 'partner':
      return t(lang, gender === 'm' ? 'wordHusband' : gender === 'f' ? 'wordWife' : 'kindPartner');
    case 'sibling':
      return t(lang, gender === 'm' ? 'wordBrother' : gender === 'f' ? 'wordSister' : 'wordSibling');
    default:
      return t(lang, 'wordRelative');
  }
}

export interface RequestWords {
  title: string;
  body: string;
  /** What happens on Accept and on Decline, in one line each. */
  ifAccepted: string;
  ifDeclined: string;
}

function proposal(detail: Record<string, unknown> | null): string {
  const kind = detail?.new_kind === 'partners' ? 'partners' : 'married';
  const year = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const married = year(detail?.new_married_on);
  const endedBy = detail?.new_ended_by === 'divorce' ? 'divorce' : detail?.new_ended_by === 'separation' ? 'separation' : null;
  const endedOn = year(detail?.new_ended_on);
  const start = kind === 'partners' ? 'Partners, not married' : married ? `Married in ${married}` : 'Married';
  if (!endedBy) return `${start}.`;
  return `${start}. It ended by ${endedBy}${endedOn ? ` in ${endedOn}` : ''}.`;
}

/** What to tell a person who has been asked, enough to decide. */
export function requestWords(request: Request, who: Names, lang: Lang = 'en'): RequestWords {
  const by = who.name(request.askedBy);
  const profile = who.name(request.profileId);
  const word = relationWord(request.relation, who.gender(request.profileId), lang);

  if (request.kind === 'claim') {
    const target = profile ? fill(lang, 'yourWord', { name: profile, word }) : t(lang, 'profileNext');
    return {
      title: fill(lang, 'reqClaimTitle', { target }),
      body: fill(lang, 'reqClaimBody', { from: by ? fill(lang, 'fromBy', { name: by }) : '' }),
      ifAccepted: t(lang, 'reqAcceptAll'),
      ifDeclined: t(lang, 'reqDeclineInvite'),
    };
  }

  if (request.kind === 'union') {
    return {
      title: fill(lang, 'reqUnionTitle', { name: by ?? t(lang, 'yourPartner') }),
      body: fill(lang, 'reqUnionBody', { proposal: proposal(request.detail) }),
      ifAccepted: t(lang, 'reqUnionYes'),
      ifDeclined: t(lang, 'reqUnionNo'),
    };
  }

  const whoAdded = profile ? fill(lang, 'yourWord', { name: profile, word }) : fill(lang, 'aWordNext', { word });
  return {
    title: fill(lang, 'reqAdded', { by: by ?? t(lang, 'someoneWord'), who: whoAdded }),
    body: fill(lang, 'reqAddedBody', { word }),
    ifAccepted: t(lang, 'reqAppear'),
    ifDeclined: request.kind === 'relative' ? t(lang, 'reqOut') : t(lang, 'reqStayHidden'),
  };
}

export function sentRequestWords(request: SentRequest, who: Names, lang: 'hi' | 'en' = 'en'): string {
  const asked = who.name(request.askedPerson) ?? (lang === 'hi' ? 'एक रिश्तेदार' : 'a relative');
  const profile = who.name(request.profileId) ?? (lang === 'hi' ? 'एक नए रिश्तेदार' : 'a new relative');
  if (lang === 'hi') {
    if (request.kind === 'union') return `आपने ${asked} से रिश्ते का रिकॉर्ड बदलने की सहमति माँगी।`;
    return `आपने ${asked} से ${profile} को जोड़ने की सहमति माँगी।`;
  }
  if (request.kind === 'union') return `You asked ${asked} to agree to a change in how your relationship is recorded.`;
  return `You asked ${asked} to agree to adding ${profile}.`;
}

const STATE_KEY: Record<RequestState, 'stateWaiting' | 'stateAgreed' | 'stateDeclined' | 'stateWithdrawn'> = {
  open: 'stateWaiting',
  accepted: 'stateAgreed',
  declined: 'stateDeclined',
  withdrawn: 'stateWithdrawn',
};
export const stateWord = (state: RequestState, lang: Lang = 'en') => t(lang, STATE_KEY[state]);
/** English, for callers that have not moved to `stateWord` yet. */
export const STATE_WORDS: Record<RequestState, string> = {
  open: 'Waiting for an answer',
  accepted: 'Agreed',
  declined: 'Declined',
  withdrawn: 'Taken back',
};

const ANSWERED_KEY = { accepted: 'youAgreed', declined: 'youDeclined', withdrawn: 'questionBack' } as const;
export const answeredWord = (state: Exclude<RequestState, 'open'>, lang: Lang = 'en') => t(lang, ANSWERED_KEY[state]);
/** English, for callers that have not moved to `answeredWord` yet. */
export const ANSWERED_WORDS: Record<Exclude<RequestState, 'open'>, string> = {
  accepted: 'You agreed',
  declined: 'You declined',
  withdrawn: 'This question was taken back',
};

// ---------------------------------------------------------------------------
// Family admins
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Family blocks
// ---------------------------------------------------------------------------

/** The title the app starts a block with: the surname of the couple, written as "Trivedi family". */
export function defaultBlockTitle(person: Person, partner: Person, lang: Lang = 'en'): string {
  const named = [person, partner].find((p) => p.gender === 'm' && p.surname.trim()) ?? [person, partner].find((p) => p.surname.trim());
  return fill(lang, 'foldTitle', { surname: named?.surname.trim() ?? person.given });
}

/** A family the viewer looks after and the couple belongs to, so that the server will take the block. */
export function blockFamily(data: TreeData, viewerId: string, ...people: Person[]): string | undefined {
  return data.families.find((f) => f.admins.includes(viewerId) && people.some((p) => p.families.includes(f.id)))?.id;
}

/**
 * Whether to offer "Group as a family" on a profile: the person using the app looks after one
 * of the couple's families, and the couple has someone to hang from. The server decides.
 */
export function groupChoices(data: TreeData, graph: Graph, viewerId: string, person: Person): { partner: Person; familyId: string }[] {
  if (viewerId !== data.meId) return [];
  return groupablePartners(data, graph, person)
    .map((partner) => ({ partner, familyId: blockFamily(data, viewerId, person, partner) }))
    .filter((choice): choice is { partner: Person; familyId: string } => !!choice.familyId);
}

/** Makes the block of a couple, or gives the block it already has a new title. For an admin of the family only. */
export const nameBlock = (store: Store, familyId: string, personId: string, partnerId: string | null, title: string) =>
  store.call('rename_family_block', { family_id: familyId, person_id: personId, partner_id: partnerId, title }).then(() => undefined);
export const removeBlock = (store: Store, blockId: string) => store.call('remove_family_block', { block_id: blockId }).then(() => undefined);

export const makeAdmin = (store: Store, familyId: string, personId: string) =>
  store.call('make_admin', { family_id: familyId, person_id: personId }).then(() => undefined);
export const stepDown = (store: Store, familyId: string) => store.call('step_down', { family_id: familyId }).then(() => undefined);

export interface AdminSection {
  family: Family;
  admins: Person[];
  /**
   * Members the role could be handed to. The browser is not told who has an account, so
   * this is every member who is not already an admin and has not passed away; the server
   * refuses anyone who has no account, and says so.
   */
  members: Person[];
  /** The viewer is the only admin who can be seen. */
  last: boolean;
}

/** One section for each family the signed-in person looks after. */
export function adminSections(data: TreeData, graph: Graph): AdminSection[] {
  return data.families
    .filter((family) => family.admins.includes(data.meId))
    .map((family) => {
      const inFamily = data.people.filter((p) => p.families.includes(family.id));
      const named = (p: Person) => canSee(data, graph, data.meId, p, 'identity');
      const byName = (a: Person, b: Person) => `${a.given} ${a.surname}`.localeCompare(`${b.given} ${b.surname}`);
      return {
        family,
        admins: inFamily.filter((p) => family.admins.includes(p.id)).sort(byName),
        members: inFamily.filter((p) => !family.admins.includes(p.id) && !isDeceased(p) && named(p)).sort(byName),
        last: family.admins.filter((a) => graph.byId.has(a)).length < 2,
      };
    });
}

// ---------------------------------------------------------------------------
// Inviting and removing
// ---------------------------------------------------------------------------

/** The role of admin is only ever held by someone with an account: it goes when a profile is claimed. */
const holdsAnAccount = (data: TreeData, person: Person) => data.families.some((f) => f.admins.includes(person.id));

/**
 * Whether to offer "Invite" on a profile. Only for the person using the app, never in a
 * preview of another person's tree, for someone who may be invited: not an admin, who
 * has an account, not themselves, not someone who has passed away. The server decides;
 * this keeps the button off the profiles it would refuse.
 */
export function mayInvite(data: TreeData, graph: Graph, viewerId: string, person: Person): boolean {
  if (viewerId !== data.meId || person.id === data.meId || isDeceased(person) || holdsAnAccount(data, person)) return false;
  return isAdminOf(data, data.meId, person) || (isMinor(person) && !!graph.parents.get(person.id)?.includes(data.meId));
}

/**
 * Whether to offer "Remove" on a profile: for the person themselves, and for someone
 * without an account whom the person using the app looks after. The browser is not told
 * who has an account; an admin has one, so an admin never gets the button, and for anyone
 * else the server's refusal is explained if the guess was wrong.
 */
export function mayRemove(data: TreeData, graph: Graph, viewerId: string, person: Person): boolean {
  if (viewerId !== data.meId) return false;
  if (person.id === data.meId) return true;
  if (holdsAnAccount(data, person)) return false;
  return isAdminOf(data, data.meId, person) || (isMinor(person) && !!graph.parents.get(person.id)?.includes(data.meId));
}

export const removePerson = (store: Store, personId: string) => store.call('remove_person', { person_id: personId }).then(() => undefined);
export const restorePerson = (store: Store, personId: string) => store.call('restore_person', { person_id: personId }).then(() => undefined);

export interface Removed {
  profileId: string;
  name: string;
  removedAt: number;
}

export async function loadRemoved(store: Store): Promise<Removed[]> {
  const rows = await store.rows('my_removed', ['removed_at', 'profile_id'], true);
  return rows
    .map((r) => ({
      profileId: String(r.profile_id),
      name: `${String(r.given ?? '')} ${String(r.surname ?? '')}`.trim() || 'Unnamed',
      removedAt: time(r.removed_at),
    }))
    .sort((a, b) => b.removedAt - a.removedAt);
}

/** What the confirmation says before someone is removed. It names them, and says they can be brought back. */
export function removalWords(name: string, isMe: boolean, lang: 'hi' | 'en' = 'en'): { title: string; body: string; yes: string } {
  if (isMe) {
    return { title: t(lang, 'removeSelfTitle'), body: t(lang, 'removeSelfBody'), yes: t(lang, 'removeMe') };
  }
  return { title: fill(lang, 'removeNameTitle', { name }), body: fill(lang, 'removeNameBody', { name }), yes: fill(lang, 'removeName', { name }) };
}
