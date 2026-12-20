/**
 * The tree as the server holds it, read into the shape the screens use, and the
 * changes the screens make, sent back through the database's own tables and functions.
 *
 * The server sends only what the signed-in account may see and refuses what it may
 * not change. Nothing here decides either; it only reports what the server did.
 */
import type { Family, FamilyBlock, FieldGroup, Gender, Person, TreeData, Union, Visibility } from '../types';
import { Refusal, type Row, type Store } from './backend';
import { isDeceased } from './graph';
import { GROUP_LABEL } from './privacy';
import { FAMILY_COLORS } from './theme';
import type { NewRelative, RelativeKind } from './store';

const GROUPS: FieldGroup[] = ['identity', 'about', 'heritage', 'birthday', 'personal', 'contact'];

/** The table that holds each group of details. */
const GROUP_TABLE: Record<FieldGroup, string> = {
  identity: 'person_identity',
  about: 'person_about',
  heritage: 'person_heritage',
  birthday: 'person_birthday',
  personal: 'person_personal',
  contact: 'person_contact',
};

/** Where the plain text details live: the group, the name in the app, the column in the table. */
const TEXT_COLUMNS: [group: FieldGroup, field: keyof Person, column: string][] = [
  ['identity', 'given', 'given'],
  ['identity', 'surname', 'surname'],
  ['identity', 'maidenName', 'maiden_name'],
  ['identity', 'nativeName', 'native_name'],
  ['identity', 'nickname', 'nickname'],
  ['identity', 'photo', 'photo'],
  ['about', 'occupation', 'occupation'],
  ['about', 'city', 'city'],
  ['about', 'bio', 'bio'],
  ['birthday', 'birthPlace', 'birth_place'],
  ['heritage', 'gotra', 'gotra'],
  ['heritage', 'kuldevta', 'kuldevta'],
  ['heritage', 'nativeVillage', 'native_village'],
  ['heritage', 'rashi', 'rashi'],
  ['heritage', 'nakshatra', 'nakshatra'],
  ['personal', 'bloodGroup', 'blood_group'],
  ['contact', 'phone', 'phone'],
  ['contact', 'email', 'email'],
  ['contact', 'whatsapp', 'whatsapp'],
  ['contact', 'instagram', 'instagram'],
  ['contact', 'facebook', 'facebook'],
  ['contact', 'linkedin', 'linkedin'],
];

/** These two are never empty in the table; an unknown name is stored as ''. */
const NEVER_NULL = new Set(['given', 'surname']);

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

/**
 * A photo is a small picture stored whole, as the edit form makes it. Anything else
 * a relative may have put in its place, such as the address of a picture on another
 * site, is not shown: fetching it would tell that site who opened the tree, and when.
 */
const PHOTO = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
export const isPhoto = (value: unknown): value is string => typeof value === 'string' && PHOTO.test(value);
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export interface DateParts {
  year: number;
  month?: number;
  day?: number;
}

/** Reads 1962, 1962-08 or 1962-08-15. Null when it is not a date written that way. */
export function dateParts(value: string | undefined): DateParts | null {
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec((value ?? '').trim());
  if (!m) return null;
  const year = +m[1];
  const month = m[2] === undefined ? undefined : +m[2];
  const day = m[3] === undefined ? undefined : +m[3];
  if (year < 1 || (month !== undefined && (month < 1 || month > 12)) || (day !== undefined && (day < 1 || day > 31))) return null;
  return { year, month, day };
}

/** The time of day the table holds, 05:30:00, as the app writes it, 05:30. */
function birthTimeOf(value: unknown): string | undefined {
  const m = /^(\d{2}):(\d{2})/.exec(typeof value === 'string' ? value : '');
  return m ? `${m[1]}:${m[2]}` : undefined;
}

/** A time of day written 5:30 or 05:30, as the database takes it. Null when it is not one. */
export function storedTime(value: string | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((value ?? '').trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return `${pad(+m[1])}:${m[2]}`;
}

/** A date the way the tables keep it: 1962, 1962-08 or 1962-08-15, with two digits for month and day. */
function storedDate(value: string | undefined): string | null {
  const d = dateParts(value);
  if (!d) return null;
  return pad(d.year, 4) + (d.month ? `-${pad(d.month)}` + (d.day ? `-${pad(d.day)}` : '') : '');
}

/**
 * Everything the signed-in account may read, as a tree. Null when the account has
 * not claimed anyone yet: the server shows such an account nothing.
 */
export async function loadTree(store: Store): Promise<TreeData | null> {
  const [claim] = await store.rows('person_claims', ['person_id']);
  if (!claim) return null;

  const [
    people, families, members, admins, links, parentLinks, unions, unionDetails,
    identity, about, heritage, birthday, personal, contact, levels, order, ended, blocks,
  ] = await Promise.all([
    store.rows('people', ['id']),
    store.rows('families', ['id']),
    store.rows('family_members', ['family_id', 'person_id']),
    store.rows('family_admins', ['family_id', 'person_id']),
    store.rows('family_links', ['family_a', 'family_b']),
    store.rows('parent_links', ['child_id', 'parent_id']),
    store.rows('unions', ['id']),
    store.rows('union_details', ['union_id']),
    store.rows('person_identity', ['person_id']),
    store.rows('person_about', ['person_id']),
    store.rows('person_heritage', ['person_id']),
    store.rows('person_birthday', ['person_id']),
    store.rows('person_personal', ['person_id']),
    store.rows('person_contact', ['person_id']),
    store.rows('person_visibility', ['person_id', 'field_group']),
    store.rows('sibling_order', ['parent_id', 'child_id'], true),
    store.rows('ended_unions', ['union_id'], true),
    // A project that has not had the blocks migration yet has no such table. The tree is the same without it.
    store.rows('family_blocks', ['created_at', 'id']).catch(() => [] as Row[]),
  ]);

  const byId = new Map<string, Person>();
  for (const row of people) {
    const id = String(row.id);
    byId.set(id, { id, given: '', surname: '', gender: (row.gender as Gender) ?? 'o', parents: [], families: [], seen: [] });
  }
  const person = (id: unknown) => byId.get(String(id));

  // Each group arrives only for the people who share it with this account.
  const sent: Record<FieldGroup, Row[]> = { identity, about, heritage, birthday, personal, contact };
  for (const group of GROUPS) {
    for (const row of sent[group]) {
      const p = person(row.person_id);
      if (!p) continue;
      p.seen!.push(group);
      const bag = p as unknown as Record<string, unknown>;
      for (const [g, field, column] of TEXT_COLUMNS) {
        if (g !== group) continue;
        const value = text(row[column]);
        if (value !== undefined && (field !== 'photo' || isPhoto(value))) bag[field] = value;
      }
    }
  }
  for (const row of birthday) {
    const time = birthTimeOf(row.birth_time);
    if (time) person(row.person_id)!.birthTime = time;
  }
  for (const row of identity) {
    const p = person(row.person_id);
    if (!p) continue;
    p.deathDate = text(row.death_date);
    if (row.deceased || p.deathDate) p.deceased = true;
  }

  // The year of birth and the day are shared separately, so either can arrive without the other.
  const years = new Map(personal.map((row) => [String(row.person_id), row.birth_year as number | null]));
  const days = new Map(birthday.map((row) => [String(row.person_id), row]));
  for (const p of byId.values()) {
    const year = years.get(p.id);
    const month = days.get(p.id)?.birth_month as number | null | undefined;
    const day = days.get(p.id)?.birth_day as number | null | undefined;
    if (year) p.birthDate = pad(year, 4) + (month ? `-${pad(month)}` + (day ? `-${pad(day)}` : '') : '');
    else if (month && day) p.birthday = `${pad(month)}-${pad(day)}`;
  }

  for (const row of levels) {
    const p = person(row.person_id);
    if (p) p.visibility = { ...p.visibility, [row.field_group as FieldGroup]: row.level as Visibility };
  }

  const familyList: Family[] = families
    // A family's colour is the name of one the theme knows. Anything else is not passed on to the page's styles.
    .map((row) => ({ id: String(row.id), name: String(row.name), nativeName: text(row.native_name), color: knownColor(row.color), admins: [] as string[] }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const familyById = new Map(familyList.map((f) => [f.id, f]));
  for (const row of admins) familyById.get(String(row.family_id))?.admins.push(String(row.person_id));
  for (const row of members) {
    if (familyById.has(String(row.family_id))) person(row.person_id)?.families.push(String(row.family_id));
  }
  for (const p of byId.values()) p.families.sort();

  for (const row of parentLinks) {
    const child = person(row.child_id);
    const parentId = String(row.parent_id);
    if (!child || !person(parentId)) continue;
    if (row.kind === 'step') child.stepParents = [...(child.stepParents ?? []), parentId];
    else if (row.kind === 'birth') child.parents.push(parentId);
  }
  const fatherFirst = (id: string) => (byId.get(id)!.gender === 'm' ? 0 : 1);
  for (const p of byId.values()) p.parents.sort((a, b) => fatherFirst(a) - fatherFirst(b) || (a < b ? -1 : 1));

  for (const row of order) {
    const p = person(row.child_id);
    if (p && typeof row.birth_order === 'number') p.places = { ...p.places, [String(row.parent_id)]: row.birth_order };
  }

  const detail = new Map(unionDetails.map((row) => [String(row.union_id), row]));
  const endings = new Map(ended.map((row) => [String(row.union_id), row.by_death ? ('death' as const) : ('parted' as const)]));
  const unionList: Union[] = unions.map((row) => {
    const id = String(row.id);
    const known = detail.get(id);
    const union: Union = { id, a: String(row.partner_a), b: String(row.partner_b) };
    const marriedOn = text(known?.married_on);
    if (marriedOn) union.marriedOn = marriedOn;
    if (known?.kind === 'partners') union.married = false;
    else if (known?.kind === 'married') union.married = true;
    if (typeof known?.partner_a_order === 'number') union.orderA = known.partner_a_order;
    if (typeof known?.partner_b_order === 'number') union.orderB = known.partner_b_order;
    if (known?.ended_by === 'divorce' || known?.ended_by === 'separation' || known?.ended_by === 'death') union.endedHow = known.ended_by;
    if (endings.has(id)) union.ended = endings.get(id);
    else if (union.endedHow === 'death') union.ended = 'death';
    else if (union.endedHow === 'divorce' || union.endedHow === 'separation') union.ended = 'parted';
    return union;
  });

  const blockList: FamilyBlock[] = blocks
    .filter((row) => byId.has(String(row.anchor_a)) && (row.anchor_b == null || byId.has(String(row.anchor_b))) && typeof row.title === 'string' && row.title.trim() !== '')
    .map((row) => ({
      id: String(row.id),
      familyId: String(row.family_id),
      a: String(row.anchor_a),
      ...(row.anchor_b == null ? {} : { b: String(row.anchor_b) }),
      title: String(row.title).trim(),
    }));

  return {
    version: 1,
    people: [...byId.values()],
    unions: unionList,
    families: familyList,
    links: links.map((row) => [String(row.family_a), String(row.family_b)]),
    meId: String(claim.person_id),
    ...(blockList.length ? { blocks: blockList } : {}),
  };
}

function knownColor(value: unknown): string {
  return (FAMILY_COLORS as readonly string[]).includes(String(value)) ? String(value) : FAMILY_COLORS[0];
}

/**
 * What the database's functions say when something was typed wrongly. They are
 * worded for people, so the app shows them as they are. Any other message from
 * the server is not shown: it was not written for the person using the app.
 */
export const DATABASE_WORDS = new Set([
  'Add a first name to continue.',
  'That name is too long.',
  'A birthday needs its year here.',
  'Write the date of birth as a year, or a year, month and day.',
  'Choose parent, partner, sibling or child.',
  'Another parent can only be named for a child.',
  'The other parent must be a partner of this person.',
  'Add a parent first, then siblings can be added.',
  'A person can have at most two parents by birth.',
  'These children cannot be given another parent here.',
  'Children can only be named when adding a partner.',
  'Bringing this person back would give someone three parents by birth.',
  'Say whether the two are married or partners.',
  'A couple that has parted cannot be brought back together here.',
  'A family always knows who its own members are.',
  'Choose a level that still includes you.',
  'List each of this person’s children once, eldest first.',
  'Nobody needs to be asked here. Add them directly.',
  'Nobody needs to be asked here. Change it directly.',
  'A death cannot be recorded for someone who has an account.',
  'Say how it ended, or leave the date out.',
  'Only a marriage can end in a divorce.',
  'Count marriages from 1.',
  'A family needs an admin. Make someone else an admin first.',
  'A block’s name must be between 1 and 80 characters.',
]);

/** Why the server turned something down, in plain words. `notAllowed` says it for a plain "no". */
export function explain(error: unknown, notAllowed = 'You are not allowed to change this.'): string {
  if (error instanceof Refusal) {
    if (error.code === 'network') return 'Could not reach the server. Check your connection and try again.';
    if (error.code === '42501') return notAllowed;
    const said = error.message.replace(/'/g, '’');
    if (error.code === '22023' && DATABASE_WORDS.has(said)) return said;
    if (error.code.startsWith('22') || error.code.startsWith('23')) {
      return 'This is too long, or not written the way the tree expects. Shorten it or check the dates, then try again.';
    }
  }
  return 'Something went wrong and this was not saved. Try again in a little while.';
}

const sameText = (a: unknown, b: unknown) => (a ?? '') === (b ?? '');

/**
 * Saves the difference between a profile as it was and as it was edited, one
 * group of details at a time, as the database's rules are per group. Returns one
 * plain line for each part the server refused; an empty list means all was saved.
 */
export async function savePerson(store: Store, before: Person, after: Person): Promise<string[]> {
  const problems: string[] = [];
  const who = after.given || before.given || 'this person';
  const attempt = async (label: string, run: () => Promise<boolean>, notAllowed?: string) => {
    try {
      if (!(await run())) problems.push(`${label}: ${(notAllowed ?? 'You are not allowed to change this.').replace(/^./, (c) => c.toLowerCase())}`);
    } catch (error) {
      problems.push(`${label}: ${explain(error, notAllowed).replace(/^./, (c) => c.toLowerCase())}`);
    }
  };

  const changes: Partial<Record<FieldGroup, Row>> = {};
  const set = (group: FieldGroup, column: string, value: unknown) => {
    changes[group] = { ...changes[group], [column]: value };
  };

  const was = before as unknown as Record<string, unknown>;
  const now = after as unknown as Record<string, unknown>;
  for (const [group, field, column] of TEXT_COLUMNS) {
    if (!sameText(was[field], now[field])) set(group, column, text(now[field]) ?? (NEVER_NULL.has(column) ? '' : null));
  }

  const passed = isDeceased(after);
  if (passed !== isDeceased(before)) set('identity', 'deceased', passed);
  if (!sameText(before.deathDate, passed ? after.deathDate : undefined)) set('identity', 'death_date', passed ? storedDate(after.deathDate) : null);

  if (!sameText(before.birthDate, after.birthDate)) {
    const from = dateParts(before.birthDate);
    const to = dateParts(after.birthDate);
    if ((from?.year ?? null) !== (to?.year ?? null)) set('personal', 'birth_year', to?.year ?? null);
    if ((from?.month ?? null) !== (to?.month ?? null) || (from?.day ?? null) !== (to?.day ?? null)) {
      set('birthday', 'birth_month', to?.month ?? null);
      set('birthday', 'birth_day', to?.day ?? null);
    }
  }

  if (!sameText(before.birthTime, after.birthTime)) set('birthday', 'birth_time', storedTime(after.birthTime));

  if (before.gender !== after.gender) {
    await attempt('Gender', () => store.change('people', 'id', after.id, { gender: after.gender }));
  }
  for (const group of GROUPS) {
    const values = changes[group];
    if (!values) continue;
    const notAllowed =
      group === 'birthday' ? 'Only someone who can also see the year of birth can change the birthday, or its time and place.' : undefined;
    await attempt(GROUP_LABEL[group], () => store.change(GROUP_TABLE[group], 'person_id', after.id, values), notAllowed);
  }

  for (const group of GROUPS) {
    const level = after.visibility?.[group];
    if (level === before.visibility?.[group]) continue;
    await attempt(
      `Who can see “${GROUP_LABEL[group]}”`,
      async () => {
        await store.call('set_visibility', { target_person: after.id, target_group: group, new_level: level ?? null });
        return true;
      },
      `Only ${who} can choose this once they have an account of their own.`,
    );
  }

  return problems;
}

/** Adds a parent, partner, sibling or child through the database's function. Returns the new person's id. */
export async function addRelative(store: Store, kind: RelativeKind, baseId: string, draft: NewRelative): Promise<string> {
  const born = dateParts(draft.birthDate);
  const args: Row = { base_id: baseId, kind, given: draft.given.trim(), surname: draft.surname.trim(), gender: draft.gender };
  if (kind === 'child' && draft.otherParentId) args.other_parent_id = draft.otherParentId;
  if (kind === 'partner') args.married = draft.married !== false;
  if (kind === 'partner' && draft.parentOf?.length) args.parent_of = draft.parentOf;
  if (draft.deceased) args.deceased = true;
  if (born) {
    args.birth_year = born.year;
    if (born.month) args.birth_month = born.month;
    if (born.month && born.day) args.birth_day = born.day;
  }
  return String(await store.call('add_relative', args));
}

/** The same arguments as add_relative, when someone with an account has to agree first. */
export async function askToAddRelative(store: Store, kind: RelativeKind, baseId: string, draft: NewRelative): Promise<string> {
  const born = dateParts(draft.birthDate);
  const args: Row = { base_id: baseId, kind, given: draft.given.trim(), surname: draft.surname.trim(), gender: draft.gender };
  if (kind === 'child' && draft.otherParentId) args.other_parent_id = draft.otherParentId;
  if (kind === 'partner') args.married = draft.married !== false;
  if (kind === 'partner' && draft.parentOf?.length) args.parent_of = draft.parentOf;
  if (draft.deceased) args.deceased = true;
  if (born) {
    args.birth_year = born.year;
    if (born.month) args.birth_month = born.month;
    if (born.month && born.day) args.birth_day = born.day;
  }
  return String(await store.call('ask_to_add_relative', args));
}

/** What to say when the server will not add a relative. It gives the same "no" for every reason, on purpose. */
export const CANNOT_ADD =
  'This relative could not be added. You can add relatives to your own profile, and to profiles you look after that have no account yet. ' +
  'When someone else who has an account would gain a close relative, they have to agree first, and asking them is not possible yet.';

export interface NewFamily {
  familyName: string;
  given: string;
  surname: string;
  gender: Gender;
}

/** Starts a new tree with the signed-in account as its first member and admin. */
export async function startFamily(store: Store, draft: NewFamily): Promise<string> {
  return String(
    await store.call('start_family', {
      family_name: draft.familyName.trim(),
      given: draft.given.trim(),
      surname: draft.surname.trim(),
      gender: draft.gender,
    }),
  );
}

/** What a person chose to take from Google for their own profile. */
export interface FromGoogle {
  given?: string;
  surname?: string;
  /** A picture stored whole, as the edit form makes it. */
  photo?: string;
}

/**
 * Puts the chosen name and picture on a person's profile. The server decides whether the
 * account may: a person may change their own. False when it did not go through.
 */
export async function applyGoogleDetails(store: Store, personId: string, chosen: FromGoogle): Promise<boolean> {
  const values: Row = {};
  if (chosen.given?.trim()) values.given = chosen.given.trim();
  if (chosen.given?.trim() && chosen.surname !== undefined) values.surname = chosen.surname.trim();
  if (chosen.photo && isPhoto(chosen.photo)) values.photo = chosen.photo;
  if (!Object.keys(values).length) return true;
  try {
    return await store.change('person_identity', 'person_id', personId, values);
  } catch {
    return false;
  }
}

/** The profile this account is, once it has one. */
export async function myPersonId(store: Store): Promise<string | null> {
  const [claim] = await store.rows('person_claims', ['person_id']);
  return claim ? String(claim.person_id) : null;
}
