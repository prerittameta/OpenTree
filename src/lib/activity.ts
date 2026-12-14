/**
 * "Last change" and the changes thread on the home screen: what the database's
 * my_activity() hands back, and the one-line words the screens give it.
 *
 * The server decides which changes a person may know of, and whether they may know who made
 * one. A change says only that something changed, never what it was. Names are looked up in
 * the tree the server sent, so a card that is locked for this person stays "a private profile".
 */
import type { FieldGroup, TreeData } from '../types';
import { Refusal, type Store } from './backend';
import type { Names } from './family';
import { GROUP_LABEL } from './privacy';

export type ActivityKind =
  | 'person_added'
  | 'details_changed'
  | 'couple_changed'
  | 'admin_made'
  | 'admin_stepped_down'
  | 'person_removed'
  | 'person_restored';

const KINDS: ActivityKind[] = ['person_added', 'details_changed', 'couple_changed', 'admin_made', 'admin_stepped_down', 'person_removed', 'person_restored'];
const GROUPS: FieldGroup[] = ['identity', 'about', 'heritage', 'birthday', 'personal', 'contact'];

export interface Activity {
  kind: ActivityKind;
  /** For a couple, the first of the two partners. */
  subjectId: string;
  /** For a couple, the other partner. */
  withId: string | null;
  /** Null where this person may not read the name of whoever made the change. */
  actorId: string | null;
  group: FieldGroup | null;
  /** The families of the viewer's that this change belongs to. */
  familyIds: string[];
  /** Milliseconds, exactly as the server stored it. */
  at: number;
}

/** How many changes one page holds. The server allows up to a hundred. */
export const PAGE = 20;

const time = (value: unknown): number => {
  const t = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isNaN(t) ? 0 : t;
};
const id = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/**
 * One page of changes, newest first. `before` is the time of the last change already shown.
 * A page may hold a few more than `size` when several changes were made in the same instant.
 */
export async function loadActivity(store: Store, size = PAGE, before: number | null = null): Promise<Activity[]> {
  const rows = await store.call('my_activity', { page_size: size, before: before === null ? null : new Date(before).toISOString() });
  if (!Array.isArray(rows)) throw new Refusal('', 'my_activity gave no list');
  return (rows as Record<string, unknown>[])
    // A kind this version of the app has no words for is left out rather than worded as something else.
    .filter((r) => KINDS.includes(r.kind as ActivityKind))
    .map((r) => ({
      kind: r.kind as ActivityKind,
      subjectId: String(r.subject_id),
      withId: id(r.with_id),
      actorId: id(r.actor_id),
      group: GROUPS.includes(r.field_group as FieldGroup) ? (r.field_group as FieldGroup) : null,
      familyIds: Array.isArray(r.family_ids) ? (r.family_ids as unknown[]).map(String) : [],
      at: time(r.at),
    }))
    .sort((a, b) => b.at - a.at);
}

/** The newest change, or null: "No changes recorded yet". */
export const lastChange = (changes: Activity[]): Activity | null => changes[0] ?? null;

// ---------------------------------------------------------------------------
// Words: Hindi, then English, on one line, as the tree writes "साथी / Partner"
// ---------------------------------------------------------------------------

export const LAST_CHANGE_LABEL = 'अंतिम बदलाव / Last change';
export const NO_CHANGES = 'अभी कोई बदलाव दर्ज नहीं / No changes recorded yet';
export const MORE_CHANGES = 'और दिखाएँ / Show more';

export type ThreadFilter = 'all' | 'details' | 'people' | 'couples' | 'admins' | 'requests';

export const FILTERS: { id: ThreadFilter; label: string }[] = [
  { id: 'all', label: 'सब / All' },
  { id: 'details', label: 'जानकारी / Details' },
  { id: 'people', label: 'लोग / People' },
  { id: 'couples', label: 'जोड़े / Couples' },
  { id: 'admins', label: 'व्यवस्थापक / Admins' },
  { id: 'requests', label: 'अनुरोध / Requests' },
];

const KIND_FILTER: Record<ActivityKind, ThreadFilter> = {
  person_added: 'people',
  person_removed: 'people',
  person_restored: 'people',
  details_changed: 'details',
  couple_changed: 'couples',
  admin_made: 'admins',
  admin_stepped_down: 'admins',
};

/** Which filter a change belongs under. */
export const filterOf = (kind: ActivityKind): ThreadFilter => KIND_FILTER[kind];

const KIND_LABEL: Record<ActivityKind, string> = {
  person_added: 'जुड़े / Added',
  details_changed: 'जानकारी / Details',
  couple_changed: 'जोड़ा / Couple',
  admin_made: 'व्यवस्थापक / Admin',
  admin_stepped_down: 'व्यवस्थापक / Admin',
  person_removed: 'हटाया / Removed',
  person_restored: 'वापस / Brought back',
};

/** The small heading over a change, in Hindi and English. */
export const kindLabel = (kind: ActivityKind): string => KIND_LABEL[kind];

/** The groups of details, named the way the profile names them, in Hindi and English. */
export const GROUP_HINDI: Record<FieldGroup, string> = {
  identity: 'नाम और फ़ोटो',
  about: 'परिचय',
  heritage: 'जड़ें',
  birthday: 'जन्मदिन',
  personal: 'आयु और रक्त समूह',
  contact: 'संपर्क',
};
export const groupLabel = (group: FieldGroup): string => `${GROUP_HINDI[group]} / ${GROUP_LABEL[group]}`;

const FALLBACK = 'a private profile';

/** The families named, from the tree the server sent: "the Sharma family", "the Sharma and Mishra families". */
function familyWords(data: TreeData, familyIds: string[]): string {
  const names = familyIds.map((f) => data.families.find((x) => x.id === f)?.name).filter((n): n is string => !!n);
  if (names.length === 0) return 'the family';
  if (names.length === 1) return `the ${names[0]} family`;
  return `the ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} families`;
}

export interface ActivityWords {
  /** The small Hindi and English heading. */
  label: string;
  /** One English sentence. It names the person who made the change only where the server allowed it. */
  text: string;
  /** Who made it, if this person may know. */
  by: string | null;
}

/** What one change says, in words, from the names this person may read. */
export function activityWords(change: Activity, data: TreeData, who: Names): ActivityWords {
  const subject = who.name(change.subjectId) ?? FALLBACK;
  const actor = change.actorId ? who.name(change.actorId) : null;
  const by = actor ?? null;
  const families = familyWords(data, change.familyIds);
  const themselves = change.actorId !== null && change.actorId === change.subjectId;
  const label = kindLabel(change.kind);
  let text: string;
  switch (change.kind) {
    case 'person_added':
      text = `${subject} was added to ${families}.`;
      break;
    case 'details_changed': {
      const group = change.group ? GROUP_LABEL[change.group] : 'details';
      text = themselves ? `${subject} changed their ${group.toLowerCase()}.` : `${subject}’s ${group.toLowerCase()} changed.`;
      break;
    }
    case 'couple_changed':
      text = `The details of ${subject} and ${who.name(change.withId) ?? FALLBACK} changed.`;
      break;
    case 'admin_made':
      text = `${subject} was made an admin of ${families}.`;
      break;
    case 'admin_stepped_down':
      text = `${subject} stepped down as an admin of ${families}.`;
      break;
    case 'person_removed':
      text = `${subject} was removed from ${families}.`;
      break;
    case 'person_restored':
      text = `${subject} was brought back to ${families}.`;
      break;
  }
  return { label, text, by };
}

/** The "Last change, by X" line, or the line that says nothing is recorded. */
export function lastChangeLine(change: Activity | null, data: TreeData, who: Names): { heading: string; text: string } {
  if (!change) return { heading: LAST_CHANGE_LABEL, text: NO_CHANGES };
  const words = activityWords(change, data, who);
  return { heading: words.by ? `${LAST_CHANGE_LABEL}, by ${words.by}` : LAST_CHANGE_LABEL, text: words.text };
}
