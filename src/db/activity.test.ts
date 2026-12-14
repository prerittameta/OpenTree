/**
 * The changes thread and "Last change". The table that remembers changes holds references only, a
 * trigger writes it only when a signed-in profile acts, and my_activity() is the one way to read
 * it: a row comes back only if the subject is in the viewer's tree, the family is one of theirs,
 * and, for details, the viewer may read that group of that person, or, for a couple, the couple's
 * details. These tests run my_activity for every viewer and compare with src/lib/privacy.ts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { closeness } from '../lib/privacy';
import type { FieldGroup, Visibility } from '../types';
import { graphOf, sees } from './expected';
import { GROUPS, LEVELS, NO_CLAIM_USER, openDb, type Db, type Query, type TestTree } from './harness';
import { DENIED, call, unclaim, value } from './helpers';

// Several of these read as every person in the test tree, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

let db: Db;
let everyone: string[];

beforeAll(async () => {
  db = await openDb();
  everyone = db.data.people.map((p) => p.id);
}, 120_000);

/** A change that really alters one group of someone's details, whatever they held before. */
const EDIT: Record<FieldGroup, string> = {
  identity: `update person_identity set nickname = coalesce(nickname, '') || '!' where person_id = $1`,
  about: `update person_about set city = coalesce(city, '') || '!' where person_id = $1`,
  heritage: `update person_heritage set gotra = coalesce(gotra, '') || '!' where person_id = $1`,
  birthday: `update person_birthday set birth_place = coalesce(birth_place, '') || '!' where person_id = $1`,
  personal: `update person_personal set blood_group = case when blood_group = 'O+' then 'A+' else 'O+' end where person_id = $1`,
  contact: `update person_contact set phone = coalesce(phone, '') || '!' where person_id = $1`,
};

/** Changes one group of one person's details as `who`, and returns how many rows the rules let through. */
const edit = (who: string, person: string, group: FieldGroup) => db.act(db.user(who), async (q) => (await q(`${EDIT[group]} returning person_id`, [db.person(person)])).length);

interface Raw {
  kind: string;
  subject: string;
  actor: string | null;
  group: FieldGroup | null;
  partners: [string, string] | null;
  family: string;
  at: string;
}

/** Every row of the table as the owner sees it, with ids turned into the test tree's names. */
async function rawEvents(): Promise<Raw[]> {
  const rows = await db.admin<Record<string, string | null>>(
    `select e.kind, e.subject_id, e.actor_id, e.field_group, e.family_id, e.at::text as at, u.partner_a, u.partner_b
       from tree_events e left join unions u on u.id = e.union_id`,
  );
  return rows.map((r) => ({
    kind: r.kind!,
    subject: db.nameOf(r.subject_id!),
    actor: r.actor_id ? db.nameOf(r.actor_id) : null,
    group: r.field_group as FieldGroup | null,
    partners: r.partner_a ? [db.nameOf(r.partner_a), db.nameOf(r.partner_b!)] : null,
    family: db.nameOf(r.family_id!),
    at: r.at!,
  }));
}

/** What a viewer is told about one change, in the test tree's names. */
interface Shown {
  kind: string;
  subject: string;
  with: string | null;
  actor: string | null;
  group: FieldGroup | null;
  families: string[];
}
const key = (s: Shown) => JSON.stringify([s.kind, s.subject, s.with, s.actor, s.group, s.families]);

/** What privacy.ts says the viewer may be told about these changes, with the tree as `data` holds it. */
function expectedActivity(data: TestTree, viewer: string, raw: Raw[]): Shown[] {
  const g = graphOf(data);
  const me = g.byId.get(viewer);
  if (!me) return [];
  const inTree = (id: string) => g.byId.has(id) && closeness(data, g, viewer, id) !== 'none';
  const can = (id: string, group: FieldGroup) => {
    const p = g.byId.get(id);
    return !!p && sees(data, g, viewer, p, group);
  };
  // The details of a couple are for the two of them and for whoever may read both partners' age and blood group.
  const coupleDetails = ([a, b]: [string, string]) => inTree(a) && inTree(b) && (viewer === a || viewer === b || (can(a, 'personal') && can(b, 'personal')));

  const merged = new Map<string, Shown & { at: string }>();
  for (const e of raw) {
    if (!me.families.includes(e.family) || !inTree(e.subject)) continue;
    if (e.kind === 'details_changed' && !can(e.subject, e.group!)) continue;
    if (e.kind === 'couple_changed' && !coupleDetails(e.partners!)) continue;
    const shown: Shown = {
      kind: e.kind,
      subject: e.subject,
      with: e.partners ? e.partners[1] : null,
      // The actor is named only where the viewer may read the actor's name.
      actor: e.actor && inTree(e.actor) && can(e.actor, 'identity') ? e.actor : null,
      group: e.group,
      families: [e.family],
    };
    const id = JSON.stringify([e.kind, e.subject, e.actor, e.group, e.partners, e.at]);
    const have = merged.get(id);
    if (have) have.families.push(e.family);
    else merged.set(id, { ...shown, at: e.at });
  }
  return [...merged.values()].map(({ at: _at, ...s }) => ({ ...s, families: s.families.sort() }));
}

type Row = {
  kind: string;
  subject_id: string;
  with_id: string | null;
  actor_id: string | null;
  field_group: FieldGroup | null;
  family_ids: string[];
  at: Date;
};

const toShown = (r: Row): Shown => ({
  kind: r.kind,
  subject: db.nameOf(r.subject_id),
  with: r.with_id ? db.nameOf(r.with_id) : null,
  actor: r.actor_id ? db.nameOf(r.actor_id) : null,
  group: r.field_group,
  families: r.family_ids.map((f) => db.nameOf(f)).sort(),
});

const activity = (who: string, size = 100, before: Date | null = null) =>
  db.act(db.user(who), (q) => q<Row>('select * from my_activity($1, $2)', [size, before]));
const shownTo = async (who: string) => (await activity(who)).map(toShown);
const sortedKeys = (shown: Shown[]) => shown.map(key).sort();

/** The test tree with these people's levels set, so the comparison is made with the levels as stored. */
function withLevels(levels: Map<string, Partial<Record<FieldGroup, Visibility>>>): TestTree {
  const data = structuredClone(db.data);
  for (const p of data.people) if (levels.has(p.id)) p.visibility = { ...p.visibility, ...levels.get(p.id) };
  return data;
}

/** The test tree as the app would hold it if these people were not there at all. */
function without(data: TestTree, gone: string[]): TestTree {
  const out = structuredClone(data);
  out.people = out.people.filter((p) => !gone.includes(p.id)).map((p) => ({ ...p, parents: p.parents.filter((x) => !gone.includes(x)) }));
  out.unions = out.unions.filter((u) => !gone.includes(u.a) && !gone.includes(u.b));
  out.steps = out.steps.filter(([c, s]) => !gone.includes(c) && !gone.includes(s));
  out.families = out.families.map((f) => ({ ...f, admins: f.admins.filter((a) => !gone.includes(a)) }));
  return out;
}

/** People in several families and several distances from everyone else, each changing all six groups of their own profile. */
const SUBJECTS = ['mahesh', 'arjun', 'aditi', 'rohit', 'prakash', 'v_om', 'k_raj', 'megha', 'tanvi', 'g_asha', 'k_bal', 'suresh', 'meena'];

describe('what is written, and when', () => {
  it('holds references only: no column that could carry a value, a name or free text', async () => {
    const columns = await db.admin<{ column_name: string; data_type: string; udt_name: string }>(
      `select column_name, data_type, udt_name from information_schema.columns where table_schema = 'public' and table_name = 'tree_events' order by ordinal_position`,
    );
    expect(columns.map((c) => c.column_name)).toEqual(['id', 'family_id', 'kind', 'subject_id', 'actor_id', 'field_group', 'union_id', 'at']);
    for (const c of columns) {
      expect(['uuid', 'timestamp with time zone', 'USER-DEFINED'], c.column_name).toContain(c.data_type);
      if (c.data_type === 'USER-DEFINED') expect(['activity_kind', 'field_group'], c.column_name).toContain(c.udt_name);
    }
    // No domain either: a domain over text would be text.
    expect(columns.filter((c) => /text|char|json|bytea|xml/.test(c.data_type + c.udt_name))).toEqual([]);
    // And no column of any other table has been added to a family.
    const families = await db.admin<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'families' order by ordinal_position`);
    expect(families.map((c) => c.column_name)).toEqual(['id', 'name', 'native_name', 'color']);
  });

  it('writes a row for a change made by a signed-in profile, and holds neither the new value nor the old', async () => {
    await db.sandbox(async () => {
      const phone = '+91 55555 12345';
      await db.act(db.user('mahesh'), (q) => q('update person_contact set phone = $2 where person_id = $1', [db.person('mahesh'), phone]));
      const raw = await rawEvents();
      expect(raw).toEqual([expect.objectContaining({ kind: 'details_changed', subject: 'mahesh', actor: 'mahesh', group: 'contact', partners: null, family: 'sharma' })]);
      const stored = JSON.stringify(await db.admin('select row_to_json(e) as r from tree_events e'));
      expect(stored.includes('55555')).toBe(false);
      expect(stored.toLowerCase().includes('mahesh')).toBe(false);
      // Writing the value a row already holds is not a change.
      await db.act(db.user('mahesh'), (q) => q('update person_contact set phone = phone where person_id = $1', [db.person('mahesh')]));
      expect(await rawEvents()).toHaveLength(1);
    });
  });

  it('writes nothing for the project owner’s own scripts, or for an account that has claimed nobody, guest or not', async () => {
    await db.sandbox(async () => {
      for (const group of GROUPS) await db.admin(EDIT[group], [db.person('mahesh')]);
      await db.admin('update people set gender = $2 where id = $1', [db.person('mahesh'), 'o']);
      await db.admin('insert into family_admins (family_id, person_id) values ($1, $2) on conflict do nothing', [db.family('sharma'), db.person('aditi')]);
      await db.admin('delete from family_admins where person_id = $1', [db.person('aditi')]);
      await db.admin('insert into removed_people (person_id) values ($1)', [db.person('sneha')]);
      await db.admin('delete from removed_people');
      await db.admin(`update union_details set married_on = '1999' where union_id = $1`, [db.union('arjun', 'ishita')]);
      await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('mishra'), db.person('rohit')]);
      expect(await rawEvents()).toEqual([]);

      // A guest sign-in, and someone who has not claimed anyone, are no profile.
      await db.admin(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: NO_CLAIM_USER, role: 'authenticated', is_anonymous: true })]);
      await db.admin(EDIT.contact, [db.person('mahesh')]);
      await db.admin(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: NO_CLAIM_USER, role: 'authenticated' })]);
      await db.admin(EDIT.about, [db.person('mahesh')]);
      await db.admin(`select set_config('request.jwt.claims', '', true)`);
      expect(await rawEvents()).toEqual([]);
    });
  });

  it('logs an edit made with a token that was a guest’s before the account claimed a profile, as the profile it edits as', async () => {
    await db.sandbox(async () => {
      const changed = await db.act(db.user('mahesh'), (q) => q(`update person_contact set phone = '+91 2' where person_id = $1 returning person_id`, [db.person('mahesh')]), { is_anonymous: true });
      expect(changed).toHaveLength(1);
      expect(await rawEvents()).toEqual([expect.objectContaining({ kind: 'details_changed', subject: 'mahesh', actor: 'mahesh', group: 'contact' })]);
    });
  });

  it('does not stop a family being deleted by someone acting under a profile’s token', async () => {
    await db.sandbox(async () => {
      await db.admin(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: db.user('mahesh'), role: 'authenticated' })]);
      await db.admin('delete from families where id = $1', [db.family('sharma')]);
      await db.admin(`select set_config('request.jwt.claims', '', true)`);
      expect(await rawEvents()).toEqual([]);
    });
  });

  it('starts a new tree with nothing recorded, and records its first edit', async () => {
    await db.sandbox(async () => {
      const me = await db.act(NO_CLAIM_USER, (q) => value(q, 'start_family', { family_name: 'Nayar', given: 'Nina' }));
      expect(await rawEvents()).toEqual([]);
      expect(await db.act(NO_CLAIM_USER, (q) => q('select * from my_activity()'))).toEqual([]);
      await db.act(NO_CLAIM_USER, (q) => q('update person_about set city = $2 where person_id = $1', [me, 'Kochi']));
      const mine = await db.act(NO_CLAIM_USER, (q) => q<Row>('select * from my_activity()'));
      expect(mine.map((r) => [r.kind, r.subject_id, r.actor_id, r.field_group])).toEqual([['details_changed', me, me, 'about']]);
      // Nobody else hears of it.
      for (const who of ['mahesh', 'v_om', 'prakash']) expect(await shownTo(who)).toEqual([]);
    });
  });

  it('does not log a change of who sees a group', async () => {
    await db.sandbox(async () => {
      for (const group of GROUPS) {
        await db.act(db.user('mahesh'), (q) => call(q, 'set_visibility', { target_person: db.person('mahesh'), target_group: group, new_level: group === 'identity' ? 'linked' : 'family' }));
        await db.act(db.user('mahesh'), (q) => call(q, 'set_visibility', { target_person: db.person('mahesh'), target_group: group, new_level: null }));
      }
      expect(await rawEvents()).toEqual([]);
    });
  });

  it('logs a new relative once per family, as being added, and not the details they were given', async () => {
    await db.sandbox(async () => {
      const mum = await db.act(db.user('megha'), (q) => value(q, 'add_relative', { base_id: db.person('megha'), kind: 'parent', given: 'Mum', surname: 'Bhatt', birth_year: 1960, birth_month: 3, birth_day: 4 }));
      expect(await rawEvents()).toEqual([expect.objectContaining({ kind: 'person_added', subject: mum, actor: 'megha', group: null, partners: null, family: 'sharma' })]);

      // A partner is a person added and a couple formed, once each, though the couple's details are written straight after.
      const wife = await db.act(db.user('megha'), (q) => value(q, 'add_relative', { base_id: db.person('megha'), kind: 'partner', given: 'Pat', married: true }));
      const raw = (await rawEvents()).filter((e) => e.subject === wife || (e.partners ?? ([] as string[])).includes(wife));
      expect(raw.map((e) => [e.kind, e.family]).sort()).toEqual([['couple_changed', 'sharma'], ['person_added', 'sharma']]);
      expect(await rawEvents()).toHaveLength(3);
    });
  });
});

describe('who may read each change', () => {
  it('gives every viewer what privacy.ts allows, with every group at every level', async () => {
    await db.sandbox(async () => {
      // Each of these people changes all six groups of their own profile, and a few edit someone else's.
      for (const s of SUBJECTS) for (const group of GROUPS) expect(await edit(s, s, group), `${s} ${group}`).toBe(1);
      expect(await edit('mahesh', 'rajesh', 'about')).toBe(1);
      expect(await edit('mahesh', 'kamla', 'heritage')).toBe(1);
      expect(await edit('prakash', 'vikram', 'about')).toBe(1);
      const raw = await rawEvents();
      expect(raw.length).toBeGreaterThanOrEqual(SUBJECTS.length * GROUPS.length);
      expect(raw.every((e) => e.actor !== null)).toBe(true);

      // Four rounds, each putting every group of every subject at a different level, so that each of the
      // four levels is tried for each of the six groups on each subject.
      const readers = new Map<string, Set<string>>();
      for (let round = 0; round < 4; round++) {
        const levels = new Map<string, Partial<Record<FieldGroup, Visibility>>>();
        SUBJECTS.forEach((s, i) => levels.set(s, Object.fromEntries(GROUPS.map((group, g) => [group, LEVELS[(i + g + round) % 4]]))));
        const data = withLevels(levels);
        await db.setLevels(data);

        for (const viewer of everyone) {
          const got = await activity(viewer);
          expect(sortedKeys(got.map(toShown)), `round ${round}, ${viewer}`).toEqual(sortedKeys(expectedActivity(data, viewer, raw)));
          // Newest first.
          expect(got.map((r) => r.at.getTime())).toEqual(got.map((r) => r.at.getTime()).sort((a, b) => b - a));
          for (const r of got) {
            if (r.kind !== 'details_changed' || !r.field_group) continue;
            const level = levels.get(db.nameOf(r.subject_id))?.[r.field_group];
            if (!level) continue;
            const k = `${r.field_group}:${level}`;
            (readers.get(k) ?? readers.set(k, new Set()).get(k)!).add(viewer);
          }
        }
        // A signed-in account with no profile reads nothing.
        expect(await db.act(NO_CLAIM_USER, (q) => q('select * from my_activity()'))).toEqual([]);
      }

      // Neither all nor none: for every group, the wider the level, the more people read the change, and the narrowest is not everyone.
      for (const group of GROUPS) {
        const count = (level: Visibility) => readers.get(`${group}:${level}`)?.size ?? 0;
        expect(count('me'), group).toBeLessThanOrEqual(count('close'));
        expect(count('close'), group).toBeLessThanOrEqual(count('family'));
        expect(count('family'), group).toBeLessThanOrEqual(count('linked'));
        expect(count('me'), group).toBeGreaterThan(0);
        if (group !== 'identity') {
          expect(count('me'), group).toBeLessThan(count('close'));
          expect(count('close'), group).toBeLessThan(count('family'));
        }
      }
    });
  }, 120_000);

  it('never shows a change to a contact number, or to age or blood group, to someone who may not read that group', async () => {
    await db.sandbox(async () => {
      const phone = '+91 99999 54321';
      await db.act(db.user('mahesh'), (q) => q('update person_contact set phone = $2 where person_id = $1', [db.person('mahesh'), phone]));
      await db.act(db.user('mahesh'), (q) => q(`update person_personal set blood_group = 'B-' where person_id = $1`, [db.person('mahesh')]));
      const raw = await rawEvents();
      expect(raw.map((e) => e.group).sort()).toEqual(['contact', 'personal']);

      const readable = async (viewer: string, table: string) => (await db.act(db.user(viewer), (q) => q(`select 1 from ${table} where person_id = $1`, [db.person('mahesh')]))).length === 1;
      const told: Record<string, string[]> = { contact: [], personal: [] };
      const notTold: Record<string, string[]> = { contact: [], personal: [] };
      for (const viewer of everyone) {
        const rows = await activity(viewer);
        for (const group of ['contact', 'personal'] as const) {
          const hears = rows.some((r) => r.kind === 'details_changed' && r.field_group === group && db.nameOf(r.subject_id) === 'mahesh');
          const reads = await readable(viewer, group === 'contact' ? 'person_contact' : 'person_personal');
          expect(hears, `${viewer} ${group}`).toBe(reads);
          (hears ? told : notTold)[group].push(viewer);
        }
        // No sign of the number, the blood group, or either value in anything handed back.
        const text = JSON.stringify(rows);
        expect(text.includes('99999') || text.includes('B-'), viewer).toBe(false);
      }
      // The test is not vacuous: some people hear of each and many do not, among them people of the same family.
      for (const group of ['contact', 'personal']) {
        expect(told[group]).toContain('mahesh');
        expect(told[group]).toContain('kamla');
        expect(notTold[group]).toEqual(expect.arrayContaining(['aditi', 'arjun', 'karan', 'v_om', 'prakash']));
      }

      // "Last change" is the newest thing each viewer may read: those who may not read it are shown the one before, or none.
      await db.act(db.user('arjun'), (q) => q('update person_about set city = $2 where person_id = $1', [db.person('arjun'), 'Mysuru']));
      const last = async (viewer: string) => (await db.act(db.user(viewer), (q) => q<Row>('select * from my_activity(1)')))[0];
      expect(db.nameOf((await last('aditi')).subject_id)).toBe('arjun');
      expect(db.nameOf((await last('kamla')).subject_id)).toBe('arjun');
      await db.act(db.user('mahesh'), (q) => q(`update person_contact set phone = '+91 11111 22222' where person_id = $1`, [db.person('mahesh')]));
      expect(db.nameOf((await last('kamla')).subject_id)).toBe('mahesh');
      expect(await last('kamla')).toMatchObject({ field_group: 'contact' });
      expect(await last('aditi')).toMatchObject({ field_group: 'about' });
      expect(db.nameOf((await last('aditi')).subject_id)).toBe('arjun');
    });
  });

  it('shows a change that is later opened to someone, and hides it again, as the level moves', async () => {
    await db.sandbox(async () => {
      await db.act(db.user('mahesh'), (q) => q(`update person_contact set phone = '+91 12345 67890' where person_id = $1`, [db.person('mahesh')]));
      const aditiHears = async () => (await shownTo('aditi')).some((s) => s.subject === 'mahesh' && s.group === 'contact');
      expect(await aditiHears()).toBe(false);
      const before = (await rawEvents()).length;
      await db.act(db.user('mahesh'), (q) => call(q, 'set_visibility', { target_person: db.person('mahesh'), target_group: 'contact', new_level: 'family' }));
      expect(await aditiHears()).toBe(true);
      await db.act(db.user('mahesh'), (q) => call(q, 'set_visibility', { target_person: db.person('mahesh'), target_group: 'contact', new_level: 'me' }));
      expect(await aditiHears()).toBe(false);
      expect(await rawEvents()).toHaveLength(before);
    });
  });

  it('names the actor only where the viewer may read the actor’s name', async () => {
    await db.sandbox(async () => {
      // Neel Verma, who is in no Sharma family and whom most of them cannot see, changes his daughter's profile.
      expect(await edit('v_neel', 'n_zoya', 'about')).toBe(1);
      const raw = await rawEvents();
      expect(raw.map((e) => [e.subject, e.actor, e.family])).toEqual([['n_zoya', 'v_neel', 'sharma']]);
      const named: string[] = [];
      const unnamed: string[] = [];
      for (const viewer of everyone) {
        const got = await shownTo(viewer);
        expect(sortedKeys(got), viewer).toEqual(sortedKeys(expectedActivity(db.data, viewer, raw)));
        if (got.length) (got[0].actor ? named : unnamed).push(viewer);
      }
      expect(named).toEqual(expect.arrayContaining(['n_zoya', 'tanvi']));
      // He is in the child's tree but not in the family the change belongs to, so the thread is not his to read.
      expect(await shownTo('v_neel')).toEqual([]);
      expect(unnamed).toEqual(expect.arrayContaining(['mahesh', 'rohit', 'arjun']));
      expect(named).not.toContain('mahesh');
    });
  });
});

describe('profiles on hold', () => {
  it('keeps the adding of a profile from the account it waits for, until that account agrees', async () => {
    await db.sandbox(async () => {
      const mum = await db.act(db.user('megha'), (q) => value(q, 'add_relative', { base_id: db.person('megha'), kind: 'parent', given: 'Mum' }));
      const hears = async (who: string) => (await shownTo(who)).some((s) => s.kind === 'person_added');
      expect(await hears('rohit')).toBe(true);
      await db.admin('update claim_holds set waits_for = $2 where person_id = $1', [mum, [db.person('rohit')]]);
      expect(await hears('rohit')).toBe(false);
      expect(await hears('kamla')).toBe(true);
      expect(await hears('megha')).toBe(true);
      await db.admin('update claim_holds set waits_for = $2 where person_id = $1', [mum, []]);
      expect(await hears('rohit')).toBe(true);
    });
  });
});

describe('people who are removed and brought back', () => {
  it('takes every event about them out of sight, and returns them all on restore', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['sneha']);
      expect(await edit('mahesh', 'sneha', 'about')).toBe(1);
      await db.act(db.user('mahesh'), (q) => q(`update person_identity set nickname = 'Snehu' where person_id = $1`, [db.person('sneha')]));
      const watchers = ['rohit', 'advik', 'mahesh', 'arjun', 'aditi', 'kamla', 'rajesh', 'v_om', 'k_raj', 'prakash', 'tanvi', 'megha'];
      const hearsOfHer = async () => {
        const out: string[] = [];
        for (const w of watchers) if ((await shownTo(w)).some((s) => s.subject === 'sneha')) out.push(w);
        return out;
      };
      const before = await hearsOfHer();
      expect(before).toEqual(expect.arrayContaining(['rohit', 'mahesh']));

      await db.act(db.user('mahesh'), (q) => call(q, 'remove_person', { person_id: db.person('sneha') }));
      // The removal itself is an event about her, so it too is out of sight, and so is everything else.
      expect(await hearsOfHer()).toEqual([]);
      const raw = await rawEvents();
      expect(raw.filter((e) => e.subject === 'sneha').map((e) => e.kind).sort()).toEqual(['details_changed', 'details_changed', 'person_removed']);
      // What everyone else is told is what privacy.ts says for a tree without her.
      const gone = without(db.data, ['sneha']);
      for (const w of watchers.filter((x) => x !== 'sneha')) expect(sortedKeys(await shownTo(w)), w).toEqual(sortedKeys(expectedActivity(gone, w, raw)));

      await db.act(db.user('mahesh'), (q) => call(q, 'restore_person', { person_id: db.person('sneha') }));
      const after = await rawEvents();
      expect(after.filter((e) => e.subject === 'sneha').map((e) => e.kind).sort()).toEqual(['details_changed', 'details_changed', 'person_removed', 'person_restored']);
      expect(await hearsOfHer()).toEqual(before);
      for (const w of watchers.filter((x) => x !== 'sneha')) expect(sortedKeys(await shownTo(w)), w).toEqual(sortedKeys(expectedActivity(db.data, w, after)));
      // Someone who removes themselves and brings themselves back is the actor of both.
      await db.act(db.user('aditi'), (q) => call(q, 'remove_person', { person_id: db.person('aditi') }));
      await db.act(db.user('aditi'), (q) => call(q, 'restore_person', { person_id: db.person('aditi') }));
      const own = (await rawEvents()).filter((e) => e.subject === 'aditi');
      expect(own.map((e) => [e.kind, e.actor, e.family]).sort()).toEqual([
        ['person_removed', 'aditi', 'mishra'], ['person_removed', 'aditi', 'sharma'], ['person_restored', 'aditi', 'mishra'], ['person_restored', 'aditi', 'sharma'],
      ]);
    });
  });

  it('shows a removed person’s account nothing, and shows others nothing of them while they are away', async () => {
    await db.sandbox(async () => {
      expect(await edit('aditi', 'aditi', 'about')).toBe(1);
      await db.act(db.user('aditi'), (q) => call(q, 'remove_person', { person_id: db.person('aditi') }));
      expect(await shownTo('aditi')).toEqual([]);
      for (const w of ['suresh', 'meena', 'arjun', 'mahesh']) expect((await shownTo(w)).some((s) => s.subject === 'aditi'), w).toBe(false);
      await db.act(db.user('aditi'), (q) => call(q, 'restore_person', { person_id: db.person('aditi') }));
      expect((await shownTo('suresh')).some((s) => s.subject === 'aditi' && s.group === 'about')).toBe(true);
    });
  });
});

describe('admins and couples', () => {
  it('records an admin being made, and one stepping down, for the members of that family only', async () => {
    await db.sandbox(async () => {
      await db.act(db.user('mahesh'), (q) => call(q, 'make_admin', { family_id: db.family('sharma'), person_id: db.person('aditi') }));
      await db.act(db.user('arjun'), (q) => call(q, 'step_down', { family_id: db.family('sharma') }));
      // Making someone an admin twice changes nothing and logs nothing.
      await db.act(db.user('mahesh'), (q) => call(q, 'make_admin', { family_id: db.family('sharma'), person_id: db.person('aditi') }));
      const raw = await rawEvents();
      expect(raw.map((e) => [e.kind, e.subject, e.actor, e.family]).sort()).toEqual([
        ['admin_made', 'aditi', 'mahesh', 'sharma'],
        ['admin_stepped_down', 'arjun', 'arjun', 'sharma'],
      ]);
      for (const viewer of everyone) expect(sortedKeys(await shownTo(viewer)), viewer).toEqual(sortedKeys(expectedActivity(db.data, viewer, raw)));
      expect((await shownTo('rohit')).map((s) => s.kind).sort()).toEqual(['admin_made', 'admin_stepped_down']);
      for (const outsider of ['prakash', 'v_om', 'k_raj']) expect(await shownTo(outsider), outsider).toEqual([]);
    });
  });

  it('does not log the role being dropped when a profile is claimed, or given to the first member of a new tree', async () => {
    await db.sandbox(async () => {
      // Another account is the one acting: the role is taken from Aditi, which is not her stepping down.
      await db.admin('insert into family_admins (family_id, person_id) values ($1, $2)', [db.family('sharma'), db.person('aditi')]);
      await db.admin(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: db.user('arjun'), role: 'authenticated' })]);
      await db.admin('delete from family_admins where person_id = $1', [db.person('aditi')]);
      expect(await rawEvents()).toEqual([]);
      await db.admin(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: db.user('arjun'), role: 'authenticated' })]);
      await db.admin('delete from family_admins where person_id = $1', [db.person('arjun')]);
      expect(await rawEvents()).toEqual([expect.objectContaining({ kind: 'admin_stepped_down', subject: 'arjun', actor: 'arjun' })]);
      await db.admin(`select set_config('request.jwt.claims', '', true)`);
    });
  });

  it('records a change to a couple only for those who may read the couple’s details', async () => {
    await db.sandbox(async () => {
      // Ishita has no account, so Arjun may act for them both.
      await unclaim(db, ['ishita']);
      await db.act(db.user('arjun'), (q) => call(q, 'set_union', { target_union: db.union('arjun', 'ishita'), new_kind: 'married', new_married_on: '2020-02-02' }));
      const raw = await rawEvents();
      const [a, b] = [db.partnersOf(db.union('arjun', 'ishita'))!.a, db.partnersOf(db.union('arjun', 'ishita'))!.b];
      expect(raw.map((e) => [e.kind, e.subject, e.actor, [...(e.partners ?? [])].sort()]).sort()).toEqual([
        ['couple_changed', a, 'arjun', ['arjun', 'ishita']], ['couple_changed', a, 'arjun', ['arjun', 'ishita']],
      ].sort());
      expect(raw.map((e) => e.family).sort()).toEqual(['mishra', 'sharma']);

      const viewers = everyone.filter((p) => p !== 'ishita');
      const hearing: string[] = [];
      for (const viewer of viewers) {
        const got = sortedKeys(await shownTo(viewer));
        expect(got, viewer).toEqual(sortedKeys(expectedActivity(db.data, viewer, raw)));
        if (got.length) hearing.push(viewer);
      }
      expect(hearing).toContain('arjun');
      // A sister who is close to Arjun but not to his wife may see that they are a couple, not what changed.
      expect(hearing).not.toContain('aditi');
      expect((await shownTo('aditi')).some((s) => s.kind === 'couple_changed')).toBe(false);
      expect(JSON.stringify(await activity('arjun')).includes('2020')).toBe(false);
      void b;
    });
  });
});

describe('reading in pages, and who may read at all', () => {
  it('pages newest first without skipping or repeating a change, and caps the page size', async () => {
    await db.sandbox(async () => {
      for (const s of ['mahesh', 'suresh']) for (const group of GROUPS) await edit(s, s, group);
      await db.act(db.user('mahesh'), (q) => call(q, 'make_admin', { family_id: db.family('sharma'), person_id: db.person('aditi') }));
      await db.act(db.user('megha'), (q) => value(q, 'add_relative', { base_id: db.person('megha'), kind: 'parent', given: 'Mum' }));
      for (const viewer of ['mahesh', 'rohit', 'arjun', 'megha']) {
        const all = await activity(viewer, 100);
        expect(all.length).toBeGreaterThan(5);
        const seen: Row[] = [];
        let before: Date | null = null;
        for (let page = 0; page < 40; page++) {
          const got: Row[] = await activity(viewer, 3, before);
          if (got.length === 0) break;
          expect(got.length).toBeGreaterThanOrEqual(1);
          seen.push(...got);
          before = got[got.length - 1].at;
        }
        expect(sortedKeys(seen.map(toShown)), viewer).toEqual(sortedKeys(all.map(toShown)));
        expect(seen.map((r) => r.at.getTime())).toEqual([...seen.map((r) => r.at.getTime())].sort((x, y) => y - x));
      }
      // The first row is the newest the viewer may read.
      const [first] = await activity('rohit', 1);
      expect(first.at.getTime()).toBe((await activity('rohit', 100))[0].at.getTime());
      // A size below one is one, a size above a hundred is a hundred, and none given is twenty.
      expect(await db.act(db.user('mahesh'), (q) => q('select * from my_activity(0)'))).toHaveLength((await activity('mahesh', 1)).length);
      expect((await db.act(db.user('mahesh'), (q) => q('select * from my_activity(100000)'))).length).toBeLessThanOrEqual(100);
      expect((await db.act(db.user('mahesh'), (q) => q('select * from my_activity()'))).length).toBeLessThanOrEqual(20);
    });
  });

  it('is for signed-in profiles only, and the table itself stays closed', async () => {
    await db.sandbox(async () => {
      await edit('mahesh', 'mahesh', 'contact');
      await db.asAnon(async (q) => expect((await db.refused(q, 'select * from public.my_activity()')).code).toBe(DENIED));
      await db.act(NO_CLAIM_USER, async (q) => {
        expect(await q('select * from my_activity()')).toEqual([]);
        expect((await db.refused(q, 'select * from public.tree_events')).code).toBe(DENIED);
        expect((await db.refused(q, 'insert into public.tree_events (family_id, kind, subject_id) values ($1, $2, $3)', [db.family('sharma'), 'person_added', db.person('mahesh')])).code).toBe(DENIED);
      });
      await db.act(db.user('mahesh'), async (q) => {
        for (const sql of ['select * from public.tree_events', 'delete from public.tree_events', 'update public.tree_events set kind = kind', 'truncate public.tree_events']) {
          expect((await db.refused(q, sql)).code, sql).toBe(DENIED);
        }
      });
      // Somebody's own call to the logging helpers is refused.
      await db.act(db.user('mahesh'), async (q) => {
        expect((await db.refused(q, `select private.log_event('person_added', $1, array[$2]::uuid[])`, [db.person('mahesh'), db.family('sharma')])).code).toBe(DENIED);
      });
    });
  });

  it('is left alone by a change that touches no details: a person added by the owner’s scripts is not logged', async () => {
    await db.sandbox(async () => {
      const q: Query = db.admin;
      await q('insert into people default values');
      expect(await rawEvents()).toEqual([]);
    });
  });
});
