/**
 * What src/lib/privacy.ts says a viewer may read, written out as the rows each
 * table should return, and a way to compare that with what the database does return.
 */
import { buildGraph, dateValue, isDeceased, olderThan, type Graph } from '../lib/graph';
import { canEdit, canSee, closeness } from '../lib/privacy';
import type { FieldGroup, Person } from '../types';
import { GROUPS, READ_FUNCTIONS, birthParts, unionOrders, type Db, type Query, type Row, type TestTree } from './harness';

/** The table that holds each group of details. */
export const GROUP_TABLE: Record<FieldGroup, string> = {
  identity: 'person_identity',
  about: 'person_about',
  heritage: 'person_heritage',
  birthday: 'person_birthday',
  personal: 'person_personal',
  contact: 'person_contact',
};

/** One group of one person's details, as its table row. */
export function groupRow(p: Person, group: FieldGroup): Row {
  const born = birthParts(p);
  switch (group) {
    case 'identity':
      return {
        person_id: p.id, given: p.given, surname: p.surname, maiden_name: p.maidenName ?? null, native_name: p.nativeName ?? null,
        nickname: p.nickname ?? null, photo: p.photo ?? null, deceased: !!p.deceased, death_date: p.deathDate ?? null,
      };
    case 'about':
      return { person_id: p.id, occupation: p.occupation ?? null, city: p.city ?? null, bio: p.bio ?? null };
    case 'heritage':
      return { person_id: p.id, gotra: p.gotra ?? null, kuldevta: p.kuldevta ?? null, native_village: p.nativeVillage ?? null, rashi: p.rashi ?? null, nakshatra: p.nakshatra ?? null };
    case 'birthday':
      return { person_id: p.id, birth_month: born.month, birth_day: born.day, birth_time: p.birthTime ? `${p.birthTime}:00` : null, birth_place: p.birthPlace ?? null };
    case 'personal':
      return { person_id: p.id, birth_year: born.year, blood_group: p.bloodGroup ?? null };
    case 'contact':
      return {
        person_id: p.id, phone: p.phone ?? null, email: p.email ?? null, whatsapp: p.whatsapp ?? null,
        instagram: p.instagram ?? null, facebook: p.facebook ?? null, linkedin: p.linkedin ?? null,
      };
  }
}

const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]);
const sorted = (rows: Row[]) => [...rows].sort((x, y) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));

/** Has this couple parted, by divorce or by separation? */
const parted = (data: TestTree, unionId: string) => ['divorce', 'separation'].includes(data.unionMeta[unionId]?.endedBy ?? '');

/**
 * The prototype's graph, with one change for what the prototype cannot say: two
 * people who have parted are no longer each other's partners, even with a child
 * together. For a tree the prototype can hold, this is buildGraph unchanged.
 */
export function graphOf(data: TestTree): Graph {
  const g = buildGraph(data);
  for (const u of data.unions) {
    if (!parted(data, u.id)) continue;
    g.partners.set(u.a, (g.partners.get(u.a) ?? []).filter((id) => id !== u.b));
    g.partners.set(u.b, (g.partners.get(u.b) ?? []).filter((id) => id !== u.a));
  }
  return g;
}

/**
 * May the viewer see this group, by src/lib/privacy.ts and the screens that use it?
 * The app shows no details at all on a locked card, so the name must be visible too.
 */
export function sees(data: TestTree, g: Graph, viewerId: string | null, p: Person, group: FieldGroup): boolean {
  return !!viewerId && canSee(data, g, viewerId, p, 'identity') && canSee(data, g, viewerId, p, group);
}

/** 'denied' when the role may not touch the table at all. */
export type Readable = Record<string, Row[] | 'denied'>;

/**
 * Every row of every table that `viewerId` should be able to read, by the app's own rules.
 * A viewer of null is a signed-in account that has claimed nobody.
 */
export function expectedFor(data: TestTree, viewerId: string | null): Readable {
  const g = graphOf(data);
  const person = (id: string) => g.byId.get(id)!;
  const near = (id: string) => (viewerId ? closeness(data, g, viewerId, id) : 'none');
  const inTree = (id: string) => near(id) !== 'none';
  const viewer = viewerId ? g.byId.get(viewerId) : undefined;
  const mine = new Set(viewer?.families ?? []);
  const seesFamily = (id: string) => mine.has(id) || data.links.some(([a, b]) => (a === id && mine.has(b)) || (b === id && mine.has(a)));
  const can = (p: Person, group: FieldGroup) => sees(data, g, viewerId, p, group);

  // What is known about a couple is for the two of them, and for whoever may see the age and blood group of both.
  const coupleDetails = (u: { a: string; b: string }) =>
    inTree(u.a) && inTree(u.b) && (viewerId === u.a || viewerId === u.b || (can(person(u.a), 'personal') && can(person(u.b), 'personal')));
  // A couple that has parted is shown to those who may read its details, and to anyone in a family space both belong to.
  const sharedSpace = (u: { a: string; b: string }) => [...mine].some((f) => person(u.a).families.includes(f) && person(u.b).families.includes(f));
  const coupleShown = (u: { id: string; a: string; b: string }) => inTree(u.a) && inTree(u.b) && (!parted(data, u.id) || coupleDetails(u) || sharedSpace(u));
  // That a couple ended: everyone who sees a parted couple; for a death, whoever can see that one of the two has passed away.
  const seesPassing = (id: string) => isDeceased(person(id)) && can(person(id), 'identity');
  const endingShown = (u: { id: string; a: string; b: string }) =>
    !!data.unionMeta[u.id]?.endedBy && coupleShown(u) && (parted(data, u.id) || coupleDetails(u) || seesPassing(u.a) || seesPassing(u.b));
  const orders = unionOrders(data);

  // Which sibling is the elder: each child's place among the children of a parent that the viewer can see.
  const siblingOrder: Row[] = [];
  for (const parent of data.people.filter((p) => inTree(p.id))) {
    const children = (g.children.get(parent.id) ?? []).filter(inTree);
    const dates = [...new Set(children.map((c) => dateValue(person(c).birthDate)).filter((v): v is number => v !== null))].sort((x, y) => x - y);
    for (const child of children) {
      const born = dateValue(person(child).birthDate);
      siblingOrder.push({ parent_id: parent.id, child_id: child, birth_order: born === null ? null : dates.indexOf(born) + 1 });
    }
  }

  const out: Readable = {
    // Gender shows on every card the viewer can see, locked or not.
    people: data.people.filter((p) => inTree(p.id)).map((p) => ({ id: p.id, gender: p.gender })),
    sibling_order: siblingOrder,
    ended_unions: data.unions.filter(endingShown).map((u) => ({ partners: pair(u.a, u.b), by_death: data.unionMeta[u.id]?.endedBy === 'death' })),
    families: data.families.filter((f) => seesFamily(f.id)).map((f) => ({ id: f.id, name: f.name, native_name: f.nativeName ?? null, color: f.color })),
    family_members: data.people.filter((p) => inTree(p.id)).flatMap((p) => p.families.filter(seesFamily).map((f) => ({ family_id: f, person_id: p.id }))),
    family_admins: data.families.filter((f) => mine.has(f.id)).flatMap((f) => f.admins.map((a) => ({ family_id: f.id, person_id: a }))),
    // The test tree starts with no blocks. src/db/blocks.test.ts reads them for itself.
    family_blocks: [],
    family_links: data.links.filter(([a, b]) => mine.has(a) || mine.has(b)).map(([a, b]) => ({ families: pair(a, b) })),
    parent_links: [
      ...data.people.flatMap((p) => (g.parents.get(p.id) ?? []).filter((parent) => inTree(p.id) && inTree(parent)).map((parent) => ({ child_id: p.id, parent_id: parent, kind: 'birth' }))),
      // A step-parent link is shown only where both names are.
      ...data.steps
        .filter(([child, step]) => inTree(child) && inTree(step) && can(person(child), 'identity') && can(person(step), 'identity'))
        .map(([child, step]) => ({ child_id: child, parent_id: step, kind: 'step' })),
    ],
    unions: data.unions.filter(coupleShown).map((u) => ({ partners: pair(u.a, u.b) })),
    union_details: data.unions.filter(coupleDetails).map((u) => ({
      partners: pair(u.a, u.b),
      kind: data.unionMeta[u.id]?.kind ?? 'married',
      married_on: u.marriedOn ?? null,
      ended_by: data.unionMeta[u.id]?.endedBy ?? null,
      ended_on: data.unionMeta[u.id]?.endedOn ?? null,
      order: Object.fromEntries(pair(u.a, u.b).map((id) => [id, orders.get(`${u.id}:${id}`)])),
    })),
    person_claims: viewerId ? [{ person_id: viewerId }] : [],
    // The stored places are never read directly: a gap between two would give away a hidden sibling.
    sibling_places: 'denied',
    // Neither are the holds on profiles that may not be claimed yet.
    claim_holds: 'denied',
    // Nor the invitations, the claims waiting for agreement and the requests: functions answer for them.
    invitations: 'denied',
    claim_attempts: 'denied',
    requests: 'denied',
    removed_people: 'denied',
    // Nor the record of what changed: my_activity answers for it.
    tree_events: 'denied',
    person_visibility: data.people
      .filter((p) => can(p, 'identity'))
      .flatMap((p) =>
        GROUPS.filter((group) => p.visibility?.[group]).map((group) => {
          const level = p.visibility![group]!;
          return { person_id: p.id, field_group: group, level: group === 'identity' && (level === 'me' || level === 'close') ? 'family' : level };
        }),
      ),
  };
  for (const group of GROUPS) out[GROUP_TABLE[group]] = data.people.filter((p) => can(p, group)).map((p) => groupRow(p, group));
  for (const table of Object.keys(out)) if (out[table] !== 'denied') out[table] = sorted(out[table] as Row[]);
  return out;
}

/**
 * The people whose `group` the viewer may change: they may edit the profile and can see the group.
 * The day and month of birth help decide who counts as a child, so changing them also needs sight of the year.
 */
export function expectedWritable(data: TestTree, viewerId: string, group: FieldGroup): string[] {
  const g = graphOf(data);
  return data.people
    .filter((p) => canEdit(data, g, viewerId, p) && sees(data, g, viewerId, p, group) && (group !== 'birthday' || sees(data, g, viewerId, p, 'personal')))
    .map((p) => p.id)
    .sort();
}

/** Every table and view in the public schema, found by asking the database, so a new one cannot be missed. */
export async function publicTables(db: Db): Promise<string[]> {
  const rows = await db.admin<{ relname: string }>(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1`,
  );
  return rows.map((r) => r.relname);
}

/** Everything a signed-in account can read from: the tables, and the functions that answer like tables. */
export async function publicRelations(db: Db): Promise<string[]> {
  return [...(await publicTables(db)), ...READ_FUNCTIONS];
}

/** How to read one of them. */
export const readSql = (relation: string) => (READ_FUNCTIONS.includes(relation) ? `select * from public.${relation}()` : `select * from public.${relation}`);

/**
 * The app's own answer to "which of these two siblings is the elder", for checking
 * that the order the database hands out leads the app to the same relation names.
 */
export function elderByApp(data: TestTree, a: string, b: string): 1 | 0 | -1 {
  const g = graphOf(data);
  return olderThan(g.byId.get(a), g.byId.get(b));
}

/** Puts database rows into the same shape as `expectedFor`: test-tree names for ids, pairs in name order. */
function tidy(db: Db, table: string, rows: Row[]): Row[] {
  const named = rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'string' ? db.nameOf(v) : v])));
  if (table === 'family_links') return sorted(named.map((r) => ({ families: pair(String(r.family_a), String(r.family_b)) })));
  if (table === 'unions') return sorted(named.map((r) => ({ partners: pair(String(r.partner_a), String(r.partner_b)) })));
  if (table === 'ended_unions') {
    return sorted(
      rows.map((r) => {
        const { a, b } = db.partnersOf(String(r.union_id)) ?? { a: '?', b: '?' };
        return { partners: pair(a, b), by_death: r.by_death };
      }),
    );
  }
  if (table === 'union_details') {
    return sorted(
      rows.map((r) => {
        const { a, b } = db.partnersOf(String(r.union_id)) ?? { a: '?', b: '?' };
        const order = Object.fromEntries([[a, r.partner_a_order], [b, r.partner_b_order]].sort());
        return { partners: pair(a, b), kind: r.kind, married_on: r.married_on, ended_by: r.ended_by, ended_on: r.ended_on, order };
      }),
    );
  }
  if (table === 'person_claims') return sorted(named.map((r) => ({ person_id: r.person_id })));
  return sorted(named);
}

/** Everything `q` can read from every table in the public schema. */
export async function readEverything(db: Db, q: Query, tables: string[]): Promise<Readable> {
  const out: Readable = {};
  for (const table of tables) {
    await db.sandbox(async () => {
      try {
        out[table] = tidy(db, table, await q(readSql(table)));
      } catch (e) {
        if ((e as { code?: string }).code !== '42501') throw e;
        out[table] = 'denied';
      }
    });
  }
  return out;
}

/**
 * Compares what each viewer reads with what the app's rules say, table by table,
 * and returns one line per difference. An empty list means the two agree exactly.
 */
export async function differences(db: Db, data: TestTree, viewers: string[], tables: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const viewer of viewers) {
    const want = expectedFor(data, viewer);
    const got = await db.as(db.user(viewer), (q) => readEverything(db, q, tables));
    for (const table of tables) {
      if (!(table in want)) {
        out.push(`${table}: the tests do not say what this table should return`);
        continue;
      }
      const a = JSON.stringify(got[table]);
      const b = JSON.stringify(want[table]);
      if (a === b) continue;
      if (got[table] === 'denied' || want[table] === 'denied') {
        out.push(`${viewer} reading ${table}: got ${a.slice(0, 80)}, expected ${b.slice(0, 80)}`);
        continue;
      }
      const gotSet = new Set((got[table] as Row[]).map((r) => JSON.stringify(r)));
      const wantSet = new Set((want[table] as Row[]).map((r) => JSON.stringify(r)));
      const leaked = [...gotSet].filter((r) => !wantSet.has(r));
      const missing = [...wantSet].filter((r) => !gotSet.has(r));
      out.push(`${viewer} reading ${table}: ${leaked.length} rows too many, ${missing.length} missing. ${leaked[0] ? `Leaked: ${leaked[0].slice(0, 160)}` : `Missing: ${missing[0]?.slice(0, 160)}`}`);
    }
  }
  return out;
}
