/**
 * Reading. The database must hand each viewer exactly what src/lib/privacy.ts and
 * the app's screens would show them, and nothing else, whatever table they ask.
 * These tests fail if a rule leaks and also if a rule hides too much.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { closeness, type Closeness } from '../lib/privacy';
import type { FieldGroup } from '../types';
import { GROUP_TABLE, differences, elderByApp, expectedFor, graphOf, publicRelations, readEverything, readSql, sees } from './expected';
import { CLOSED_TABLES, GROUPS, NO_CLAIM_USER, openDb, type Db, type Row } from './harness';

let db: Db;
let tables: string[];
/** The tables and functions a signed-in account may read from at all; the rest refuse outright. */
let open: string[];
let everyone: string[];

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
  open = tables.filter((t) => expectedFor(db.data, null)[t] !== 'denied');
  everyone = db.data.people.map((p) => p.id);
}, 120_000);

describe('the test tree', () => {
  it('holds the whole sample family and viewers at every distance', () => {
    const g = graphOf(db.data);
    expect(db.data.people.filter((p) => p.families.includes('sharma') || p.families.includes('mishra')).length).toBe(59);
    const seen = new Set<Closeness>();
    for (const viewer of everyone) for (const person of everyone) seen.add(closeness(db.data, g, viewer, person));
    expect([...seen].sort()).toEqual(['close', 'family', 'linked', 'none', 'self']);
    // Both answers occur for every group, so a rule that always says yes or always says no cannot pass.
    for (const group of GROUPS) {
      const answers = new Set(everyone.flatMap((viewer) => db.data.people.map((p) => sees(db.data, g, viewer, p, group))));
      expect([...answers].sort(), group).toEqual([false, true]);
    }
  });
});

describe('what each viewer can read', () => {
  it('matches the app for every viewer, every person and every table, with the levels as stored', async () => {
    expect(await differences(db, db.data, everyone, tables)).toEqual([]);
  }, 120_000);

  it('works out how near two people stand exactly as the app does, for every pair', async () => {
    const g = graphOf(db.data);
    const rank: Record<Closeness, number> = { self: 0, close: 1, family: 2, linked: 3, none: 4 };
    const rows = await db.admin<{ viewer: string; person: string; near: number }>(
      'select v.id as viewer, p.id as person, private.closeness(v.id, p.id) as near from people v cross join people p',
    );
    expect(rows.length).toBe(everyone.length ** 2);
    const wrong = rows.filter((r) => r.near !== rank[closeness(db.data, g, db.nameOf(r.viewer), db.nameOf(r.person))]);
    expect(wrong.map((r) => `${db.nameOf(r.viewer)} to ${db.nameOf(r.person)}: ${r.near}`)).toEqual([]);
  });

  it('gives the answers the app gives in its own privacy tests', async () => {
    const reads = async (viewer: string, person: string, group: FieldGroup) =>
      (await db.as(db.user(viewer), (q) => q(`select 1 from ${GROUP_TABLE[group]} where person_id = $1`, [db.person(person)]))).length === 1;
    expect(await reads('suresh', 'arjun', 'contact')).toBe(true);
    expect(await reads('mahesh', 'arjun', 'contact')).toBe(false);
    expect(await reads('mahesh', 'arjun', 'heritage')).toBe(true);
    expect(await reads('prakash', 'mahesh', 'heritage')).toBe(false);
    expect(await reads('prakash', 'mahesh', 'identity')).toBe(true);
    expect(await reads('suresh', 'aditi', 'contact')).toBe(false);
    expect(await reads('mahesh', 'harishankar', 'contact')).toBe(true);
    expect(await reads('mahesh', 'shreya', 'identity')).toBe(false);
    expect(await reads('mahesh', 'reyansh', 'identity')).toBe(false);
    expect(await reads('prakash', 'reyansh', 'identity')).toBe(true);
  });

  it('keeps the year of birth apart from the birthday', async () => {
    // Arjun and his uncle Mahesh share a family but are not close: the day and month, not the year.
    const got = await db.as(db.user('arjun'), (q) => readEverything(db, q, ['person_birthday', 'person_personal']));
    expect(got.person_birthday).toContainEqual(expect.objectContaining({ person_id: 'mahesh', birth_month: 7, birth_day: 21 }));
    expect((got.person_personal as Row[]).some((r) => r.person_id === 'mahesh')).toBe(false);
  });
});

describe('a family admin', () => {
  it('sees the whole structure of their family', async () => {
    const got = await db.as(db.user('mahesh'), (q) => readEverything(db, q, ['people', 'family_members', 'parent_links', 'unions']));
    const sharmas = db.data.people.filter((p) => p.families.includes('sharma'));
    for (const p of sharmas) {
      expect(got.people).toContainEqual({ id: p.id, gender: p.gender });
      expect(got.family_members).toContainEqual({ family_id: 'sharma', person_id: p.id });
      // A parent from outside the family, such as Zoya's father, is not part of the family's structure.
      for (const parent of p.parents.filter((id) => sharmas.some((s) => s.id === id))) {
        expect(got.parent_links).toContainEqual({ child_id: p.id, parent_id: parent, kind: 'birth' });
      }
    }
  });

  it('reads no more of anyone than another relative standing equally near', async () => {
    const g = graphOf(db.data);
    const admins = db.data.families.flatMap((f) => f.admins);
    expect(admins).toEqual(expect.arrayContaining(['arjun', 'mahesh', 'prakash']));
    for (const admin of admins) {
      const got = await db.as(db.user(admin), (q) => readEverything(db, q, Object.values(GROUP_TABLE)));
      for (const group of GROUPS) {
        const read = new Set((got[GROUP_TABLE[group]] as Row[]).map((r) => r.person_id));
        for (const p of db.data.people) expect(read.has(p.id), `${admin} reading ${group} of ${p.id}`).toBe(sees(db.data, g, admin, p, group));
      }
    }
    // Arjun looks after the Sharmas, yet his uncle's phone number and his cousin's age stay private from him.
    const arjun = await db.as(db.user('arjun'), (q) => readEverything(db, q, ['person_contact', 'person_personal']));
    expect((arjun.person_contact as Row[]).some((r) => r.person_id === 'mahesh')).toBe(false);
    expect((arjun.person_personal as Row[]).some((r) => r.person_id === 'priya')).toBe(false);
  });
});

describe('a locked card', () => {
  it('gives away only its place in the tree, its families, its gender and its place among its siblings', async () => {
    const g = graphOf(db.data);
    let locked = 0;
    for (const viewer of everyone) {
      const hidden = db.data.people.filter((p) => closeness(db.data, g, viewer, p.id) !== 'none' && !sees(db.data, g, viewer, p, 'identity'));
      if (!hidden.length) continue;
      const raw: Record<string, Row[]> = {};
      await db.as(db.user(viewer), async (q) => {
        for (const table of open) raw[table] = await q(readSql(table));
      });
      const everything = JSON.stringify(raw);
      for (const p of hidden) {
        locked++;
        const id = db.person(p.id);
        const mentions = open.filter((table) => raw[table].some((row) => Object.values(row).includes(id)));
        // The card itself, the family rings around it, the lines to parents, children and partner,
        // and which sibling is the elder.
        expect(mentions.filter((t) => !['people', 'family_members', 'parent_links', 'unions', 'sibling_order'].includes(t)), `${viewer} looking at ${p.id}`).toEqual([]);
        for (const row of raw.parent_links.filter((r) => Object.values(r).includes(id))) expect(row.kind).toBe('birth');
        // The card says who it is by id and gender, so the relation can be named, and nothing more.
        expect(raw.people.filter((r) => r.id === id)).toEqual([{ id, gender: p.gender }]);
        // The order is a small whole number, never a date.
        for (const row of raw.sibling_order.filter((r) => Object.values(r).includes(id))) {
          expect(Object.keys(row).sort()).toEqual(['birth_order', 'child_id', 'parent_id']);
          expect(row.birth_order === null || (Number.isInteger(row.birth_order) && Number(row.birth_order) < 20)).toBe(true);
        }
        // Nothing that is theirs alone appears anywhere, in any table.
        for (const secret of [p.nativeName, p.email, p.phone, p.bio, p.occupation]) {
          if (secret && db.data.people.filter((other) => JSON.stringify(other).includes(secret)).length === 1) {
            expect(everything.includes(secret), `${viewer} can find "${secret}" of ${p.id}`).toBe(false);
          }
        }
      }
    }
    expect(locked).toBeGreaterThan(100);
  }, 120_000);

  it('stays locked even when one group is set wider than the name', async () => {
    // Tina is a child, so linked families see a locked card, though her "About" is set to linked families.
    const g = graphOf(db.data);
    const tina = db.data.people.find((p) => p.id === 'g_tina')!;
    expect(closeness(db.data, g, 'prakash', 'g_tina')).toBe('linked');
    const got = await db.as(db.user('prakash'), (q) => readEverything(db, q, tables));
    expect(got.people).toContainEqual({ id: 'g_tina', gender: 'f' });
    for (const group of GROUPS) expect((got[GROUP_TABLE[group]] as Row[]).some((r) => r.person_id === tina.id), group).toBe(false);
    expect((got.person_visibility as Row[]).some((r) => r.person_id === tina.id)).toBe(false);
  });
});

describe('gender and which sibling is the elder', () => {
  it('show on every card the viewer can see, so the app names relations as it does today', async () => {
    const g = graphOf(db.data);
    let pairs = 0;
    for (const viewer of db.data.people.map((p) => p.id)) {
      const got = await db.as(db.user(viewer), (q) => readEverything(db, q, ['people', 'sibling_order']));
      const gender = new Map((got.people as Row[]).map((r) => [String(r.id), r.gender]));
      // Gender: on every card in the tree, locked or not, and on no other.
      for (const p of db.data.people) expect(gender.get(p.id), `${viewer} looking at ${p.id}`).toBe(closeness(db.data, g, viewer, p.id) === 'none' ? undefined : p.gender);
      // Order: for every two children of one parent, the numbers say what the app's own comparison says.
      const byParent = new Map<string, Row[]>();
      for (const row of got.sibling_order as Row[]) byParent.set(String(row.parent_id), [...(byParent.get(String(row.parent_id)) ?? []), row]);
      for (const rows of byParent.values()) {
        for (const a of rows) {
          for (const b of rows) {
            if (a === b) continue;
            const fromDb = a.birth_order === null || b.birth_order === null || a.birth_order === b.birth_order ? 0 : Number(a.birth_order) < Number(b.birth_order) ? 1 : -1;
            expect(fromDb, `${viewer}: ${a.child_id} and ${b.child_id}`).toBe(elderByApp(db.data, String(a.child_id), String(b.child_id)));
            pairs++;
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(1000);
    // No two children of one parent in the test tree share a date, so every pair above has a definite answer.
    for (const p of db.data.people) {
      const dates = (g.children.get(p.id) ?? []).map((c) => g.byId.get(c)!.birthDate);
      expect(new Set(dates).size, p.id).toBe(dates.length);
    }
  }, 120_000);

  it('gives two children with the same date of birth different places when a tree is loaded in bulk', async () => {
    // Otherwise a shared place would tell anyone who knows one twin's date the other's, however private it is kept.
    await db.sandbox(async () => {
      await db.admin('update person_personal set birth_year = 1995 where person_id = $1', [db.person('aditi')]);
      await db.admin('update person_birthday set birth_month = 9, birth_day = 12 where person_id = $1', [db.person('aditi')]);
      await db.admin('select private.order_siblings_by_birth()');
      const got = await db.as(db.user('mahesh'), (q) => q<{ birth_order: number }>('select birth_order from sibling_order() where parent_id = $1 order by 1', [db.person('suresh')]));
      expect(got.map((r) => r.birth_order)).toEqual([1, 2]);
    });
  });

  it('tell a linked family that a locked child is the elder daughter, and nothing about her age', async () => {
    // Reyansh and Saanvi are small children of the Mishras. Mahesh, in the linked family, sees two locked cards.
    const got = await db.as(db.user('mahesh'), (q) => readEverything(db, q, tables));
    expect(got.people).toContainEqual({ id: 'reyansh', gender: 'm' });
    expect(got.people).toContainEqual({ id: 'saanvi', gender: 'f' });
    expect(got.sibling_order).toContainEqual({ parent_id: 'vikram', child_id: 'reyansh', birth_order: 1 });
    expect(got.sibling_order).toContainEqual({ parent_id: 'vikram', child_id: 'saanvi', birth_order: 2 });
    for (const child of ['reyansh', 'saanvi']) {
      for (const group of GROUPS) expect((got[GROUP_TABLE[group]] as Row[]).some((r) => r.person_id === child), `${child} ${group}`).toBe(false);
    }
    expect(JSON.stringify(got).includes('2019') || JSON.stringify(got).includes('"birth_year":2022')).toBe(false);
  });

  it('count only the children the viewer can see, so the numbers do not give away a hidden sibling', async () => {
    // Zoya's father Neel sees her, but not her mother's family; her mother sees both families.
    // Dev's mother Lila sees only Dev among Raj's four children.
    const lila = await db.as(db.user('k_lila'), (q) => readEverything(db, q, ['sibling_order']));
    expect(lila.sibling_order).toEqual([
      { parent_id: 'k_lila', child_id: 'k_dev', birth_order: 1 },
      { parent_id: 'k_raj', child_id: 'k_dev', birth_order: 1 },
    ]);
    const raj = await db.as(db.user('k_raj'), (q) => readEverything(db, q, ['sibling_order']));
    expect((raj.sibling_order as Row[]).filter((r) => r.parent_id === 'k_raj')).toEqual([
      { parent_id: 'k_raj', child_id: 'k_anu', birth_order: 1 },
      { parent_id: 'k_raj', child_id: 'k_bal', birth_order: 2 },
      { parent_id: 'k_raj', child_id: 'k_dev', birth_order: 3 },
    ]);
  });
});

describe('someone outside the family', () => {
  it('reads nothing at all without signing in', async () => {
    for (const table of tables) {
      const error = await db.asAnon((q) => db.refused(q, readSql(table)));
      expect(error.code, table).toBe('42501');
    }
  });

  it('reads nothing when signed in without a profile in any tree', async () => {
    const got = await db.as(NO_CLAIM_USER, (q) => readEverything(db, q, tables));
    expect(got).toEqual(expectedFor(db.data, null));
    for (const table of open) expect(got[table], table).toEqual([]);
    expect(tables.filter((t) => !open.includes(t))).toEqual(CLOSED_TABLES);
  });

  it('reads nothing of the Sharmas or the Mishras from an unrelated family', async () => {
    const sample = db.data.people.filter((p) => p.families.includes('sharma') || p.families.includes('mishra'));
    for (const viewer of ['v_om', 'k_raj', 'k_sam']) {
      const raw = await db.as(db.user(viewer), async (q) => {
        const out: Row[] = [];
        for (const table of open) out.push(...(await q(readSql(table))));
        return JSON.stringify(out);
      });
      for (const p of sample) {
        expect(raw.includes(db.person(p.id)), `${viewer} sees ${p.id}`).toBe(false);
        expect(raw.includes(p.nativeName!), `${viewer} sees the name of ${p.id}`).toBe(false);
      }
      expect(raw.includes(db.family('sharma')) || raw.includes(db.family('mishra'))).toBe(false);
    }
  });
});

describe('marriages, partners and step-parents', () => {
  const read = (viewer: string) => db.as(db.user(viewer), (q) => readEverything(db, q, tables));
  const has = (rows: Row[] | 'denied', match: Row) => (rows as Row[]).some((row) => Object.entries(match).every(([k, v]) => JSON.stringify(row[k]) === JSON.stringify(v)));

  it('lets a husband read both his marriages, in order, and how the first ended', async () => {
    const raj = await read('k_raj');
    expect(raj.union_details).toContainEqual({ partners: ['k_raj', 'k_sita'], kind: 'married', married_on: '1988', ended_by: 'divorce', ended_on: '1995', order: { k_raj: 1, k_sita: 1 } });
    expect(raj.union_details).toContainEqual({ partners: ['k_gita', 'k_raj'], kind: 'married', married_on: '1997', ended_by: null, ended_on: null, order: { k_gita: 2, k_raj: 2 } });
    // He is not close to his former wife any more: her name, but not her phone number.
    expect(has(raj.person_identity, { person_id: 'k_sita' })).toBe(true);
    expect(has(raj.person_contact, { person_id: 'k_sita' })).toBe(false);
    expect(has(raj.person_contact, { person_id: 'k_gita' })).toBe(true);
  });

  it('lets a child of the first marriage see that the second exists, but not its details', async () => {
    const anu = await read('k_anu');
    expect(has(anu.unions, { partners: ['k_gita', 'k_raj'] })).toBe(true);
    expect(has(anu.union_details, { partners: ['k_gita', 'k_raj'] })).toBe(false);
    // Her own parents' marriage and its end are hers to read: she is close to both.
    expect(has(anu.union_details, { partners: ['k_raj', 'k_sita'], ended_by: 'divorce' })).toBe(true);
    // Her half-brother is a sibling; her step-mother is family, not close.
    expect(has(anu.person_contact, { person_id: 'k_bal' })).toBe(true);
    expect(has(anu.person_contact, { person_id: 'k_gita' })).toBe(false);
  });

  it('tells a child of the second marriage that the first one ended, but not how', async () => {
    // Bal shares the Kapoor family space with his father and his father's first wife.
    const bal = await read('k_bal');
    expect(has(bal.unions, { partners: ['k_raj', 'k_sita'] })).toBe(true);
    expect(bal.ended_unions).toContainEqual({ partners: ['k_raj', 'k_sita'], by_death: false });
    expect(has(bal.union_details, { partners: ['k_raj', 'k_sita'] })).toBe(false);
    expect(JSON.stringify(bal).includes('divorce')).toBe(false);
    // His own parents' marriage is his to read in full, and it has not ended.
    expect(has(bal.union_details, { partners: ['k_gita', 'k_raj'], ended_by: null })).toBe(true);
    expect(has(bal.ended_unions, { partners: ['k_gita', 'k_raj'] })).toBe(false);
  });

  it('tells the rest of the family space the same: ended, not how, and no other detail', async () => {
    // Zoe is in the Kapoor family and close to neither Raj nor Sita.
    const zoe = await read('k_zoe');
    expect(has(zoe.unions, { partners: ['k_raj', 'k_sita'] })).toBe(true);
    expect(zoe.ended_unions).toContainEqual({ partners: ['k_raj', 'k_sita'], by_death: false });
    expect(has(zoe.union_details, { partners: ['k_raj', 'k_sita'] })).toBe(false);
    expect(JSON.stringify(zoe).includes('divorce') || JSON.stringify(zoe).includes('separation')).toBe(false);
    // The two partners, and their daughter who is close to both, read how it ended.
    for (const viewer of ['k_raj', 'k_sita', 'k_anu']) {
      const got = await read(viewer);
      expect(has(got.union_details, { partners: ['k_raj', 'k_sita'], ended_by: 'divorce', ended_on: '1995' }), viewer).toBe(true);
      expect(got.ended_unions, viewer).toContainEqual({ partners: ['k_raj', 'k_sita'], by_death: false });
    }
  });

  it('tells a linked family nothing of a divorce, and a family nothing of a separation from someone outside it', async () => {
    // The Vermas are linked to the Kapoors: they see Raj and Sita, not that the two were ever married.
    const om = await read('v_om');
    expect(has(om.people, { id: 'k_raj' }) && has(om.people, { id: 'k_sita' })).toBe(true);
    expect(has(om.unions, { partners: ['k_raj', 'k_sita'] })).toBe(false);
    expect(has(om.ended_unions, { partners: ['k_raj', 'k_sita'] })).toBe(false);
    // Mira was never in the Kapoor family space, so the family sees neither her nor that Bal and she parted.
    for (const viewer of ['k_raj', 'k_gita', 'k_zoe', 'k_anu']) {
      const got = await read(viewer);
      expect(has(got.unions, { partners: ['k_bal', 'k_mira'] }), viewer).toBe(false);
      expect(has(got.ended_unions, { partners: ['k_bal', 'k_mira'] }), viewer).toBe(false);
    }
    // Bal and Mira are no longer in each other's tree at all, so neither is shown the other, nor the couple.
    for (const viewer of ['k_bal', 'k_mira']) {
      const got = await read(viewer);
      expect(has(got.unions, { partners: ['k_bal', 'k_mira'] }), viewer).toBe(false);
      expect(has(got.ended_unions, { partners: ['k_bal', 'k_mira'] }), viewer).toBe(false);
      expect(has(got.union_details, { partners: ['k_bal', 'k_mira'] }), viewer).toBe(false);
    }
  });

  it('shows that a marriage ended in a death to whoever can see that the husband or wife has passed away', async () => {
    // Ramprasad's passing is on his card for his own family and for the linked family.
    for (const viewer of ['mahesh', 'priya', 'prakash']) {
      const got = await read(viewer);
      expect(has(got.person_identity, { person_id: 'ramprasad', death_date: '2009-11-18' }), viewer).toBe(true);
      expect(got.ended_unions, viewer).toContainEqual({ partners: ['ramprasad', 'savitri'], by_death: true });
    }
    // The dates and the rest stay with those both partners let in: Savitri's son, not her grandson's wife.
    expect(has((await read('mahesh')).union_details, { partners: ['ramprasad', 'savitri'], ended_by: 'death' })).toBe(true);
    expect(has((await read('pooja')).union_details, { partners: ['ramprasad', 'savitri'] })).toBe(false);
    // Hari is outside every family space: only his wife and daughter can see that he has passed away.
    expect((await read('k_ria')).ended_unions).toContainEqual({ partners: ['k_gita', 'k_hari'], by_death: true });
    expect(has((await read('k_raj')).ended_unions, { partners: ['k_gita', 'k_hari'] })).toBe(false);
  });

  it('does not show that a marriage ended in a death to someone who cannot see who has passed away', async () => {
    // With Shanti's name kept to her own family, the Sharmas see a locked card and a couple, not a widower.
    const tree = structuredClone(db.data);
    tree.people.find((p) => p.id === 'shanti')!.visibility = { identity: 'family' };
    await db.sandbox(async () => {
      await db.setLevels(tree);
      const mahesh = await read('mahesh');
      expect(has(mahesh.person_identity, { person_id: 'shanti' })).toBe(false);
      expect(has(mahesh.unions, { partners: ['harishankar', 'shanti'] })).toBe(true);
      expect(has(mahesh.ended_unions, { partners: ['harishankar', 'shanti'] })).toBe(false);
      expect((await read('prakash')).ended_unions).toContainEqual({ partners: ['harishankar', 'shanti'], by_death: true });
      expect(await differences(db, tree, ['mahesh', 'prakash', 'arjun', 'harishankar'], tables)).toEqual([]);
    });
  });

  it('still ends the two being close family', async () => {
    const g = graphOf(db.data);
    expect(closeness(db.data, g, 'k_raj', 'k_sita')).toBe('family');
    expect(closeness(db.data, g, 'k_bal', 'k_mira')).toBe('none');
    const raj = await read('k_raj');
    expect(has(raj.person_contact, { person_id: 'k_sita' })).toBe(false);
    expect(has(raj.person_personal, { person_id: 'k_sita' })).toBe(false);
  });

  it('lets a former wife read her own ended marriage and nothing private of her former husband', async () => {
    const sita = await read('k_sita');
    expect(has(sita.union_details, { partners: ['k_raj', 'k_sita'], ended_by: 'divorce' })).toBe(true);
    expect(has(sita.person_identity, { person_id: 'k_raj' })).toBe(true);
    expect(has(sita.person_contact, { person_id: 'k_raj' })).toBe(false);
    expect(has(sita.person_personal, { person_id: 'k_raj' })).toBe(false);
    expect(has(sita.union_details, { partners: ['k_gita', 'k_raj'] })).toBe(false);
  });

  it('shows a former partner outside the family her child and nothing of the other parent', async () => {
    const mira = await read('k_mira');
    expect(has(mira.person_contact, { person_id: 'k_tara' })).toBe(true);
    expect(mira.people).toEqual([{ id: 'k_mira', gender: 'f' }, { id: 'k_tara', gender: 'f' }]);
    expect(mira.unions).toEqual([]);
    expect(mira.union_details).toEqual([]);
    expect(mira.parent_links).toEqual([{ child_id: 'k_tara', parent_id: 'k_mira', kind: 'birth' }]);
    expect(JSON.stringify(mira).includes('k_bal')).toBe(false);
  });

  it('treats partners who live together without marrying as close family', async () => {
    const sam = await read('k_sam');
    expect(sam.union_details).toEqual([{ partners: ['k_anu', 'k_sam'], kind: 'partners', married_on: '2015', ended_by: null, ended_on: null, order: { k_anu: 1, k_sam: 1 } }]);
    expect(has(sam.person_contact, { person_id: 'k_anu' })).toBe(true);
    // He is in no family space, so the rest of her family is out of his sight.
    expect(sam.people).toEqual([{ id: 'k_anu', gender: 'f' }, { id: 'k_sam', gender: 'm' }]);
  });

  it('treats two parents who never married as close family, with no couple recorded', async () => {
    const lila = await read('k_lila');
    expect(lila.unions).toEqual([]);
    expect(has(lila.person_contact, { person_id: 'k_raj' })).toBe(true);
    expect(has(lila.person_contact, { person_id: 'k_dev' })).toBe(true);
    expect(has(lila.parent_links, { child_id: 'k_dev', parent_id: 'k_raj' })).toBe(true);
  });

  it('keeps a marriage that ended in a death as close as a current one', async () => {
    const gita = await read('k_gita');
    expect(has(gita.union_details, { partners: ['k_gita', 'k_hari'], ended_by: 'death', order: { k_gita: 1, k_hari: 1 } })).toBe(true);
    expect(has(gita.person_contact, { person_id: 'k_hari' })).toBe(true);
    // Their daughter is close to both, so she can read it; her step-father is not close to Hari.
    expect(has((await read('k_ria')).union_details, { partners: ['k_gita', 'k_hari'], ended_by: 'death' })).toBe(true);
    expect(has((await read('k_raj')).union_details, { partners: ['k_gita', 'k_hari'] })).toBe(false);
  });

  it('shows a step-parent link without making the two close family', async () => {
    const ria = await read('k_ria');
    expect(ria.parent_links).toContainEqual({ child_id: 'k_ria', parent_id: 'k_raj', kind: 'step' });
    expect(has(ria.person_contact, { person_id: 'k_gita' })).toBe(true);
    expect(has(ria.person_contact, { person_id: 'k_raj' })).toBe(false);
    // Zoe is Tara's step-mother though she never married Tara's father.
    expect((await read('k_bal')).parent_links).toContainEqual({ child_id: 'k_tara', parent_id: 'k_zoe', kind: 'step' });
    // A linked family sees Tara, a child, as a locked card, so not who her step-mother is.
    const om = await read('v_om');
    expect(has(om.people, { id: 'k_tara', gender: 'f' })).toBe(true);
    expect(has(om.parent_links, { child_id: 'k_tara', kind: 'step' })).toBe(false);
  });

  it('holds a child with one known parent', async () => {
    const dev = await read('k_dev');
    expect((dev.parent_links as Row[]).filter((r) => r.child_id === 'k_nia')).toEqual([{ child_id: 'k_nia', parent_id: 'k_dev', kind: 'birth' }]);
    expect(has(dev.person_contact, { person_id: 'k_nia' })).toBe(true);
  });
});

describe('the tests themselves', () => {
  /** Applies a loosened rule, counts what the comparison then reports, and puts the rule back. */
  const leaksWith = (sql: string) =>
    db.sandbox(async () => {
      await db.admin(sql);
      return (await differences(db, db.data, ['mahesh', 'prakash', 'k_bal', 'v_om'], tables)).length;
    });

  it('notice when a rule is loosened', async () => {
    expect(await leaksWith(`alter policy "Read contact when allowed" on person_contact using (true)`)).toBeGreaterThan(0);
    expect(await leaksWith(`alter policy "Read age and blood group when allowed" on person_personal using (person_id in (select private.visible_people('birthday')))`)).toBeGreaterThan(0);
    expect(await leaksWith(`alter policy "Couples in my tree" on unions using (partner_a in (select private.my_tree()) and partner_b in (select private.my_tree()))`)).toBeGreaterThan(0);
    expect(await leaksWith(`alter policy "Details of couples I am part of or close to both of" on union_details using (union_id in (select private.visible_unions()))`)).toBeGreaterThan(0);
    // The two functions that answer like tables are compared as well.
    expect(
      await leaksWith(`create or replace function public.ended_unions() returns table (union_id uuid, by_death boolean) language sql stable security definer set search_path = '' as
        $f$ select u.id, d.ended_by = 'death' from public.unions u join public.union_details d on d.union_id = u.id
             where d.ended_by is not null and u.partner_a = any (array(select private.my_tree())) and u.partner_b = any (array(select private.my_tree())) $f$`),
    ).toBeGreaterThan(0);
    expect(
      await leaksWith(`create or replace function public.sibling_order() returns table (parent_id uuid, child_id uuid, birth_order integer) language sql stable security definer set search_path = '' as
        $f$ select l.parent_id, l.child_id, (dense_rank() over (partition by l.parent_id order by pp.birth_year))::integer
              from public.parent_links l join public.person_personal pp on pp.person_id = l.child_id
             where l.kind = 'birth' and l.parent_id = any (array(select private.my_tree())) $f$`),
    ).toBeGreaterThan(0);
    expect(await leaksWith(`alter table person_about disable row level security`)).toBeGreaterThan(0);
    // And with nothing loosened, nothing is reported.
    expect(await leaksWith('select 1')).toBe(0);
  }, 120_000);
});
