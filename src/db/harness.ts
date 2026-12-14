/**
 * A Postgres that runs inside the test process, set up the way Supabase sets up a
 * project, with the migrations applied and a made-up tree loaded. Nothing here
 * needs a network, Docker or a secret, and nothing here ships to the browser.
 */
import { PGlite } from '@electric-sql/pglite';
import { sampleData } from '../data/sample';
import { dateValue } from '../lib/graph';
import type { FieldGroup, Person, TreeData, Visibility } from '../types';

const migrationFiles = import.meta.glob<string>('../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** The migrations in the order Supabase applies them: by file name. */
export const MIGRATIONS: { name: string; sql: string }[] = Object.entries(migrationFiles)
  .map(([path, sql]) => ({ name: path.split('/').pop()!, sql }))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * What a Supabase project has before any migration of ours: the three roles the
 * API uses, auth.users, and auth.uid() reading the signed-in account from the
 * request. The default privileges are the widest Supabase has ever shipped, where
 * every new table and function in public is handed to anon and authenticated, so
 * the migration is tested against the worst case.
 */
export const SUPABASE_SHIM = `
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;

  create schema auth;
  create table auth.users (id uuid primary key);

  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    )::uuid
  $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create function auth.role() returns text language sql stable as $$
    select auth.jwt() ->> 'role'
  $$;

  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

/**
 * The functions a signed-in account reads from as if they were tables. The
 * comparison with the app covers them the same way.
 */
export const READ_FUNCTIONS = ['ended_unions', 'sibling_order'];

/** Tables no browser may touch at all: they are reached only through functions. */
export const CLOSED_TABLES = ['claim_attempts', 'claim_holds', 'invitations', 'removed_people', 'requests', 'sibling_places', 'tree_events'];

export const GROUPS: FieldGroup[] = ['identity', 'about', 'heritage', 'birthday', 'personal', 'contact'];
export const LEVELS: Visibility[] = ['me', 'close', 'family', 'linked'];

/** A signed-in account that has claimed nobody. */
export const NO_CLAIM_USER = uuid(0x2f, 9999);

function uuid(kind: number, n: number): string {
  return `${kind.toString(16).padStart(8, '0')}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

/** What the tables hold about a couple that the prototype's tree cannot say. */
export interface UnionMeta {
  kind: 'married' | 'partners';
  endedBy?: 'divorce' | 'separation' | 'death';
  endedOn?: string;
}

/** The prototype's tree, plus the family structures only the database knows about. */
export interface TestTree extends TreeData {
  /** By union id. A union with no entry is a marriage that has not ended. */
  unionMeta: Record<string, UnionMeta>;
  /** Step-parent links, as [child, step-parent]. */
  steps: [string, string][];
}

/**
 * The sample family, plus people the sample has no room for, so that the rules are
 * also tried against strangers and against every kind of household:
 *   - the Guptas, linked to the Mishras but not to the Sharmas;
 *   - the Vermas, linked only to the Kapoors;
 *   - Neel Verma, married to Tanvi Shukla without joining her family, and their daughter;
 *   - the Kapoors: Raj divorced Sita (daughter Anu) and married Gita (son Bal). Gita's
 *     first husband Hari died (daughter Ria, whose step-father is Raj). Raj also has a
 *     son, Dev, with Lila, whom he never married. Dev's daughter Nia has one known
 *     parent. Anu lives with Sam without marrying. Bal and Mira had Tara, never married
 *     and have separated; Bal now lives with Zoe, who is Tara's step-mother.
 */
export function testTree(): TestTree {
  const data: TestTree = { ...sampleData(), unionMeta: {}, steps: [] };
  const add = (id: string, given: string, surname: string, gender: Person['gender'], birthDate: string, parents: string[], families: string[], more: Partial<Person> = {}) =>
    data.people.push({
      id, given, surname, gender, birthDate, parents, families,
      nativeName: `${given} ${surname} (native)`,
      occupation: `${given}'s work`,
      city: `${given}'s city`,
      gotra: `${given}'s gotra`,
      bloodGroup: 'AB-',
      phone: `+91 70000 ${id.length}${given.length}000`,
      email: `${id}@example.com`,
      ...more,
    });
  const couple = (a: string, b: string, marriedOn: string, meta?: UnionMeta) => {
    const id = `u_${a}_${b}`;
    data.unions.push({ id, a, b, marriedOn });
    if (meta) data.unionMeta[id] = meta;
  };

  add('g_ravi', 'Ravi', 'Gupta', 'm', '1970-05-05', [], ['gupta']);
  add('g_asha', 'Asha', 'Gupta', 'f', '1975-06-06', [], ['gupta'], { visibility: { about: 'linked', contact: 'linked' } });
  // Her card is locked for linked families, yet one group is set wider than her name.
  add('g_tina', 'Tina', 'Gupta', 'f', '2012-07-07', ['g_ravi', 'g_asha'], ['gupta'], { visibility: { about: 'linked' } });
  couple('g_ravi', 'g_asha', '2005-11-20');

  add('v_om', 'Om', 'Verma', 'm', '1960-02-02', [], ['verma']);
  add('v_uma', 'Uma', 'Verma', 'f', '1963-03-03', [], ['verma']);
  add('v_neel', 'Neel', 'Verma', 'm', '1992-04-04', ['v_om', 'v_uma'], ['verma']);
  add('n_zoya', 'Zoya', 'Verma', 'f', '2024-08-08', ['tanvi', 'v_neel'], ['sharma']);
  couple('v_om', 'v_uma', '1988');
  couple('v_neel', 'tanvi', '2022');

  add('k_raj', 'Raj', 'Kapoor', 'm', '1965-01-10', [], ['kapoor']);
  add('k_sita', 'Sita', 'Kapoor', 'f', '1967-02-11', [], ['kapoor']);
  add('k_anu', 'Anu', 'Kapoor', 'f', '1990-03-12', ['k_raj', 'k_sita'], ['kapoor']);
  add('k_gita', 'Gita', 'Kapoor', 'f', '1970-04-13', [], ['kapoor']);
  add('k_bal', 'Bal', 'Kapoor', 'm', '1999-05-14', ['k_raj', 'k_gita'], ['kapoor']);
  add('k_hari', 'Hari', 'Anand', 'm', '1968-06-15', [], [], { deathDate: '1996-01-01' });
  add('k_ria', 'Ria', 'Anand', 'f', '1994-07-16', ['k_hari', 'k_gita'], ['kapoor']);
  add('k_lila', 'Lila', 'Bose', 'f', '1972-08-17', [], []);
  add('k_dev', 'Dev', 'Kapoor', 'm', '2001-09-18', ['k_raj', 'k_lila'], ['kapoor']);
  add('k_nia', 'Nia', 'Kapoor', 'f', '2023-10-19', ['k_dev'], ['kapoor']);
  add('k_sam', 'Sam', 'Dutta', 'm', '1989-11-20', [], []);
  add('k_mira', 'Mira', 'Sen', 'f', '2000-12-21', [], []);
  add('k_tara', 'Tara', 'Kapoor', 'f', '2022-01-22', ['k_bal', 'k_mira'], ['kapoor']);
  add('k_zoe', 'Zoe', 'Kapoor', 'f', '2001-02-23', [], ['kapoor']);
  couple('k_raj', 'k_sita', '1988', { kind: 'married', endedBy: 'divorce', endedOn: '1995' });
  couple('k_hari', 'k_gita', '1992-02-02', { kind: 'married', endedBy: 'death', endedOn: '1996-01-01' });
  couple('k_raj', 'k_gita', '1997');
  couple('k_anu', 'k_sam', '2015', { kind: 'partners' });
  couple('k_bal', 'k_mira', '2020', { kind: 'partners', endedBy: 'separation', endedOn: '2023-03' });
  couple('k_bal', 'k_zoe', '2024', { kind: 'partners' });
  data.steps.push(['k_ria', 'k_raj'], ['k_tara', 'k_zoe']);

  // Three marriages in the sample family ended when a husband or wife passed away.
  data.unionMeta.u_ramprasad_savitri = { kind: 'married', endedBy: 'death', endedOn: '2009-11-18' };
  data.unionMeta.u_dinesh_anita = { kind: 'married', endedBy: 'death', endedOn: '1997-08-22' };
  data.unionMeta.u_harishankar_shanti = { kind: 'married', endedBy: 'death', endedOn: '2018-04-09' };

  data.families.push(
    { id: 'gupta', name: 'Gupta', nativeName: 'गुप्ता परिवार', color: 'marigold', admins: ['g_ravi'] },
    { id: 'verma', name: 'Verma', color: 'teal', admins: ['v_om'] },
    { id: 'kapoor', name: 'Kapoor', color: 'marigold', admins: ['k_raj'] },
  );
  data.links.push(['gupta', 'mishra'], ['kapoor', 'verma']);

  // Everyone but a few gets a time and a place of birth, so that the comparison has something to hide.
  data.people.forEach((p, i) => {
    if (i % 5 !== 3) p.birthTime ??= `${String((i * 7) % 24).padStart(2, '0')}:${String((i * 13) % 60).padStart(2, '0')}`;
    if (i % 4 !== 1) p.birthPlace ??= `${p.given}'s birthplace`;
  });
  return data;
}

/** Where a couple comes among each partner's couples, earliest wedding first: `${unionId}:${personId}` to 1, 2, 3. */
export function unionOrders(data: TreeData): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of data.people) {
    data.unions
      .filter((u) => u.a === p.id || u.b === p.id)
      .sort((x, y) => (dateValue(x.marriedOn) ?? Infinity) - (dateValue(y.marriedOn) ?? Infinity))
      .forEach((u, i) => out.set(`${u.id}:${p.id}`, i + 1));
  }
  return out;
}

export type Row = Record<string, unknown>;
export type Query = <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]>;

export interface Db {
  pg: PGlite;
  data: TestTree;
  /** The database id of a person in the test tree. */
  person(id: string): string;
  /** The database id of a family in the test tree. */
  family(id: string): string;
  /** The account that has claimed a person in the test tree. */
  user(id: string): string;
  /** The database id of a couple in the test tree, by its two partners. */
  union(a: string, b: string): string;
  /** The test tree's own id for a database person or family id. */
  nameOf(dbId: string): string;
  /** The two partners of a couple, by test-tree id, in the order the table holds them. */
  partnersOf(unionDbId: string): { a: string; b: string } | undefined;
  /** Runs as the database owner, outside every rule. */
  admin: Query;
  /** Runs `fn` and then undoes everything it changed. */
  sandbox<T>(fn: () => Promise<T>): Promise<T>;
  /** Runs `fn` as a signed-in account, the way Supabase presents one, then undoes its changes. */
  as<T>(userId: string, fn: (q: Query) => Promise<T>, moreClaims?: Row): Promise<T>;
  /**
   * Runs `fn` as a signed-in account and keeps what it changed. Only inside `sandbox`, which undoes it
   * all at the end: it is for flows in which several accounts act one after another.
   */
  act<T>(userId: string, fn: (q: Query) => Promise<T>, moreClaims?: Row): Promise<T>;
  /** Runs `fn` as a browser with the publishable key and no sign-in, then undoes its changes. */
  asAnon<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  /** Runs one statement that is expected to be refused, and returns the error. */
  refused(q: Query, sql: string, params?: unknown[]): Promise<{ code: string; message: string }>;
  /** Makes the stored levels match `data.people[].visibility`. */
  setLevels(data: TreeData): Promise<void>;
}

/** The month and day of a YYYY[-MM[-DD]] date, split the way the tables hold them. */
export function birthParts(p: Person): { year: number | null; month: number | null; day: number | null } {
  const [y, m, d] = (p.birthDate ?? '').split('-');
  return { year: y ? +y : null, month: m ? +m : null, day: d ? +d : null };
}

export async function openDb(): Promise<Db> {
  const pg = new PGlite();
  // The app decides who is under 18 by the device's date; give the database the same day.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  await pg.exec(`set timezone = '${zone.replace(/'/g, '')}'`);
  await pg.exec(SUPABASE_SHIM);
  for (const m of MIGRATIONS) await pg.exec(m.sql);

  const data = testTree();
  const people = new Map(data.people.map((p, i) => [p.id, uuid(0x1a, i + 1)]));
  const users = new Map(data.people.map((p, i) => [p.id, uuid(0x2f, i + 1)]));
  const families = new Map(data.families.map((f, i) => [f.id, uuid(0x3c, i + 1)]));
  const names = new Map([...people, ...families].map(([name, id]) => [id, name]));
  const unions = new Map<string, string>();
  const partners = new Map<string, { a: string; b: string }>();
  const need = (map: Map<string, string>, id: string) => {
    const found = map.get(id);
    if (!found) throw new Error(`Nothing called ${id} in the test tree`);
    return found;
  };

  let depth = 0;
  const run: Query = async <T extends Row>(sql: string, params?: unknown[]) => (await pg.query<T>(sql, params)).rows;

  const sandbox = async <T>(fn: () => Promise<T>): Promise<T> => {
    const mark = `sp_${depth}`;
    await pg.exec(depth === 0 ? 'begin' : `savepoint ${mark}`);
    depth++;
    try {
      return await fn();
    } finally {
      depth--;
      await pg.exec(depth === 0 ? 'rollback' : `rollback to savepoint ${mark}`);
    }
  };

  const withRole = <T>(role: 'anon' | 'authenticated', claims: Row, fn: (q: Query) => Promise<T>) =>
    sandbox(async () => {
      // PostgREST does exactly this for each request: switch role, then expose the token's claims.
      await pg.exec(`set local role ${role}`);
      await pg.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      return fn(run);
    });

  const db: Db = {
    pg,
    data,
    person: (id) => need(people, id),
    family: (id) => need(families, id),
    user: (id) => need(users, id),
    union: (a, b) => need(unions, [a, b].sort().join('|')),
    nameOf: (dbId) => names.get(dbId) ?? dbId,
    partnersOf: (unionDbId) => partners.get(unionDbId),
    admin: run,
    sandbox,
    as: (userId, fn, moreClaims) => withRole('authenticated', { sub: userId, role: 'authenticated', aud: 'authenticated', ...moreClaims }, fn),
    act: (userId, fn, moreClaims) => {
      const inner = async () => {
        await pg.exec('set local role authenticated');
        await pg.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated', ...moreClaims })]);
        try {
          return await fn(run);
        } finally {
          await pg.exec('reset role');
          await pg.query(`select set_config('request.jwt.claims', '', true)`);
        }
      };
      // Outside a sandbox there is no transaction for the role to be set in, so make one.
      return depth === 0 ? sandbox(inner) : inner();
    },
    asAnon: (fn) => withRole('anon', { role: 'anon' }, fn),
    refused: async (q, sql, params) => {
      let error: unknown;
      await sandbox(async () => {
        try {
          await q(sql, params);
        } catch (e) {
          error = e;
        }
      });
      if (!error) throw new Error(`Expected a refusal, but this went through: ${sql}`);
      const { code, message } = error as { code?: string; message?: string };
      return { code: code ?? '', message: message ?? String(error) };
    },
    setLevels: async (tree) => {
      await run('delete from person_visibility');
      for (const p of tree.people) {
        for (const group of GROUPS) {
          const level = p.visibility?.[group];
          if (!level) continue;
          // The table refuses a name-and-photo level narrower than the family, as the app's rule does.
          const stored = group === 'identity' && (level === 'me' || level === 'close') ? 'family' : level;
          await run('insert into person_visibility (person_id, field_group, level) values ($1, $2, $3)', [need(people, p.id), group, stored]);
        }
      }
    },
  };

  // Load the tree as the project owner would, outside the rules.
  for (const f of data.families) {
    await run('insert into families (id, name, native_name, color) values ($1, $2, $3, $4)', [db.family(f.id), f.name, f.nativeName ?? null, f.color]);
  }
  for (const p of data.people) {
    const id = db.person(p.id);
    const born = birthParts(p);
    await run('insert into people (id, gender) values ($1, $2)', [id, p.gender]);
    await run(
      `update person_identity set given = $2, surname = $3, maiden_name = $4, native_name = $5, nickname = $6,
              photo = $7, deceased = $8, death_date = $9 where person_id = $1`,
      [id, p.given, p.surname, p.maidenName ?? null, p.nativeName ?? null, p.nickname ?? null, p.photo ?? null, !!p.deceased, p.deathDate ?? null],
    );
    await run('update person_about set occupation = $2, city = $3, bio = $4 where person_id = $1', [id, p.occupation ?? null, p.city ?? null, p.bio ?? null]);
    await run('update person_heritage set gotra = $2, kuldevta = $3, native_village = $4, rashi = $5, nakshatra = $6 where person_id = $1', [
      id, p.gotra ?? null, p.kuldevta ?? null, p.nativeVillage ?? null, p.rashi ?? null, p.nakshatra ?? null,
    ]);
    await run('update person_birthday set birth_month = $2, birth_day = $3, birth_time = $4, birth_place = $5 where person_id = $1', [
      id, born.month, born.day, p.birthTime ?? null, p.birthPlace ?? null,
    ]);
    await run('update person_personal set birth_year = $2, blood_group = $3 where person_id = $1', [id, born.year, p.bloodGroup ?? null]);
    await run('update person_contact set phone = $2, email = $3, whatsapp = $4, instagram = $5, facebook = $6, linkedin = $7 where person_id = $1', [
      id, p.phone ?? null, p.email ?? null, p.whatsapp ?? null, p.instagram ?? null, p.facebook ?? null, p.linkedin ?? null,
    ]);
    for (const f of p.families) await run('insert into family_members (family_id, person_id) values ($1, $2)', [db.family(f), id]);
  }
  for (const p of data.people) {
    for (const parent of p.parents) await run('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person(p.id), db.person(parent)]);
  }
  for (const [child, step] of data.steps) {
    await run(`insert into parent_links (child_id, parent_id, kind) values ($1, $2, 'step')`, [db.person(child), db.person(step)]);
  }
  const orders = unionOrders(data);
  for (const u of data.unions) {
    const [row] = await run<{ id: string; partner_a: string; partner_b: string }>(
      'insert into unions (partner_a, partner_b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid)) returning id, partner_a, partner_b',
      [db.person(u.a), db.person(u.b)],
    );
    const a = db.nameOf(row.partner_a);
    const b = db.nameOf(row.partner_b);
    unions.set([a, b].sort().join('|'), row.id);
    partners.set(row.id, { a, b });
    const meta = data.unionMeta[u.id];
    await run('update union_details set kind = $2, married_on = $3, ended_by = $4, ended_on = $5, partner_a_order = $6, partner_b_order = $7 where union_id = $1', [
      row.id, meta?.kind ?? 'married', u.marriedOn ?? null, meta?.endedBy ?? null, meta?.endedOn ?? null, orders.get(`${u.id}:${a}`), orders.get(`${u.id}:${b}`),
    ]);
  }
  for (const f of data.families) {
    for (const a of f.admins) await run('insert into family_admins (family_id, person_id) values ($1, $2)', [db.family(f.id), db.person(a)]);
  }
  for (const [a, b] of data.links) {
    await run('insert into family_links (family_a, family_b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid))', [db.family(a), db.family(b)]);
  }
  await run('insert into auth.users (id) values ($1)', [NO_CLAIM_USER]);
  for (const p of data.people) {
    await run('insert into auth.users (id) values ($1)', [db.user(p.id)]);
    await run('insert into person_claims (person_id, user_id) values ($1, $2)', [db.person(p.id), db.user(p.id)]);
  }
  await db.setLevels(data);
  // A tree loaded in bulk gets its sibling order from the dates of birth, once, by the project owner.
  await run('select private.order_siblings_by_birth()');

  return db;
}
