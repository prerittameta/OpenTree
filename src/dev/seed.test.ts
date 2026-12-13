/**
 * The seed and attach commands, run against the real migrations in a database
 * inside the test process: what an account linked to Arjun then gets through the
 * app's own loader is the sample family, as the prototype shows it to him.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { sampleData } from '../data/sample';
import { openDb, type Db } from '../db/harness';
import { buildGraph, fullName } from '../lib/graph';
import { kinshipFrom, shortLabel } from '../lib/kinship';
import { canSee } from '../lib/privacy';
import { loadTree } from '../lib/remote';
import { attachSql, seedIds, seedSql } from './seed';
import { asAccount } from './sqlStore';

const sample = sampleData();
const ids = seedIds(sample);
const sampleGraph = buildGraph(sample);
const ACCOUNT = '5eed00ff-0000-4000-8000-000000000001';
const OTHER = '5eed00ff-0000-4000-8000-000000000002';

let db: Db;
beforeAll(async () => {
  db = await openDb();
  // The test database's accounts have no email; the hosted ones do.
  await db.admin('alter table auth.users add column email text, add column email_confirmed_at timestamptz');
  await db.admin('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now()), ($3, $4, now())', [ACCOUNT, 'You@Example.com', OTHER, 'karan@example.com']);
  // An account someone made with another person's address, without ever opening a link sent to it.
  await db.admin(`insert into auth.users (id, email) values ('5eed00ff-0000-4000-8000-000000000003', 'unconfirmed@example.com')`);
}, 120_000);

const scene = (work: () => Promise<void>) => () => db.sandbox(work);
const countOf = async (table: string) => Number((await db.admin(`select count(*)::int as n from ${table}`))[0].n);

describe('loading the sample family into a project', () => {
  it(
    'loads all 58 people once, however often it is run',
    scene(async () => {
      const before = await countOf('people');
      await db.pg.exec(seedSql(sample));
      const tables = ['people', 'families', 'family_members', 'parent_links', 'unions', 'sibling_places', 'person_visibility', 'family_admins', 'family_links'];
      const once = await Promise.all(tables.map(countOf));
      expect(once[0] - before).toBe(58);

      // Someone changes the sample, and the seed is run again: the sample is back, with nothing doubled.
      await db.admin(`update person_identity set given = 'Changed' where person_id = $1`, [ids.person.get('arjun')]);
      await db.pg.exec(seedSql(sample));
      expect(await Promise.all(tables.map(countOf))).toEqual(once);
      expect((await db.admin('select given from person_identity where person_id = $1', [ids.person.get('arjun')]))[0].given).toBe('Arjun');
    }),
  );

  it(
    'shows an account linked to Arjun the sample family as the prototype shows it to him',
    scene(async () => {
      await db.pg.exec(seedSql(sample));
      await db.pg.exec(attachSql(sample, 'you@example.com', 'arjun'));

      const tree = (await asAccount(db.pg, ACCOUNT, loadTree))!;
      const graph = buildGraph(tree);
      expect(tree.meId).toBe(ids.person.get('arjun'));
      expect(tree.people).toHaveLength(58);
      // The people arrive in the sample's own order, and Sharma before Mishra, so the canvas is laid out the same.
      expect(tree.people.map((p) => p.id)).toEqual(sample.people.map((p) => ids.person.get(p.id)));
      expect(tree.families.map((f) => f.name)).toEqual(['Sharma', 'Mishra']);
      expect(tree.families[0].admins.sort()).toEqual([ids.person.get('arjun'), ids.person.get('mahesh')].sort());
      expect(tree.links).toHaveLength(1);

      const kin = kinshipFrom(graph, tree.meId);
      const want = kinshipFrom(sampleGraph, 'arjun');
      for (const real of sample.people) {
        const p = tree.people.find((x) => x.id === ids.person.get(real.id))!;
        expect(fullName(p)).toBe(fullName(real));
        expect(p.nativeName).toBe(real.nativeName);
        expect(p.families).toEqual(real.families.map((f) => ids.family.get(f)));
        expect(p.parents).toEqual(real.parents.map((id) => ids.person.get(id)));
        expect(shortLabel(kin.get(p.id), 'hi'), real.id).toBe(shortLabel(want.get(real.id), 'hi'));
        // Arjun is in both families, so he sees what the prototype shows him, group by group.
        for (const group of ['identity', 'about', 'heritage', 'birthday', 'personal', 'contact'] as const) {
          expect(canSee(tree, graph, tree.meId, p, group), `${real.id} ${group}`).toBe(canSee(sample, sampleGraph, 'arjun', real, group));
        }
      }
      expect(shortLabel(kin.get(ids.person.get('sneha')!), 'hi')).toBe('भाभी / Cousin’s wife');
      // Those who have passed away arrive as such, with their dates where Arjun may see them.
      expect(tree.people.filter((p) => p.deceased).map((p) => p.given).sort()).toEqual(['Anita', 'Ramprasad', 'Shanti']);
      expect(tree.unions.filter((u) => u.ended === 'death')).toHaveLength(3);
    }),
  );

  it(
    'links one account to one person, and moves the link when asked again',
    scene(async () => {
      await db.pg.exec(seedSql(sample));
      await db.pg.exec(attachSql(sample, 'you@example.com', 'arjun'));
      await db.pg.exec(attachSql(sample, 'karan@example.com', 'karan'));
      // Karan is a Sharma only: the Mishra children and Shreya are locked for him, as in the prototype.
      const tree = (await asAccount(db.pg, OTHER, loadTree))!;
      const locked = tree.people.filter((p) => !p.seen!.includes('identity')).map((p) => p.id);
      expect(locked.sort()).toEqual(['diya', 'reyansh', 'saanvi', 'shreya'].map((id) => ids.person.get(id)).sort());

      await db.pg.exec(attachSql(sample, 'you@example.com', 'karan'));
      expect(await db.admin('select user_id from person_claims where person_id = any($1::uuid[])', [[ids.person.get('arjun'), ids.person.get('karan')]])).toEqual([{ user_id: ACCOUNT }]);
    }),
  );

  it(
    'says what to do when the account or the sample is not there, and takes only a plain email',
    scene(async () => {
      // Each refusal is tried on its own, so that it does not end the test's transaction.
      const refused = (sql: string) => expect(db.sandbox(() => db.pg.exec(sql))).rejects;
      await refused(attachSql(sample, 'you@example.com', 'arjun')).toThrow('The sample family is not loaded. Run the seed first.');
      await db.pg.exec(seedSql(sample));
      await refused(attachSql(sample, 'nobody@example.com', 'arjun')).toThrow('Nobody has signed in with nobody@example.com yet.');
      await refused(attachSql(sample, 'unconfirmed@example.com', 'arjun')).toThrow('Nobody has signed in with unconfirmed@example.com yet.');
      // Asked not to replace, it leaves a link that is already there alone.
      await db.pg.exec(attachSql(sample, 'you@example.com', 'arjun'));
      await refused(attachSql(sample, 'karan@example.com', 'arjun', false)).toThrow('The sample person arjun is already linked to an account.');
      expect(await db.admin('select user_id from person_claims where person_id = $1', [ids.person.get('arjun')])).toEqual([{ user_id: ACCOUNT }]);
      expect(() => attachSql(sample, "x'; drop table people; --@example.com", 'arjun')).toThrow('does not look like an email address');
      expect(() => attachSql(sample, 'you@example.com', 'nobody')).toThrow('Nobody called "nobody" in the sample family');
    }),
  );
});
