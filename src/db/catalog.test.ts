/**
 * The shape of the access rules themselves, read from the database's own catalogue:
 * which role may do what to which table and function. These tests fail when a new
 * table, view or function arrives without rules, so nothing slips in unprotected.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { GROUP_TABLE, publicTables } from './expected';
import { CLOSED_TABLES, openDb, type Db } from './harness';

let db: Db;
beforeAll(async () => {
  db = await openDb();
}, 120_000);

/** The functions a browser may call. Everything else is refused. */
const CALLABLE = [
  'add_relative', 'add_step_parent', 'answer_request', 'ask_to_add_relative', 'ask_to_change_union', 'cancel_claim', 'create_invitation', 'ended_unions',
  'make_admin', 'my_activity', 'my_claim', 'my_invitations', 'my_removed', 'my_requests', 'my_sent_requests', 'preview_invitation', 'redeem_invitation', 'remove_family_block', 'remove_person',
  'rename_family_block', 'restore_person', 'set_sibling_order', 'set_union', 'set_visibility', 'sibling_order', 'start_family', 'step_down', 'withdraw_request',
];

/** Tables no browser may touch at all: they are read only through a function. */
const CLOSED = CLOSED_TABLES;

/** The helpers the table rules call on the viewer's behalf. Each answers only about the caller. */
const RULE_HELPERS = ['can_write_identity', 'my_families', 'my_tree', 'visible_families', 'visible_people', 'visible_union_details', 'visible_unions', 'writable_people'];

/** The columns a signed-in account may change directly; everything else goes through a function. */
const UPDATABLE: Record<string, string[]> = {
  people: ['gender'],
  person_identity: ['death_date', 'deceased', 'given', 'maiden_name', 'native_name', 'nickname', 'photo', 'surname'],
  person_about: ['bio', 'city', 'occupation'],
  person_heritage: ['gotra', 'kuldevta', 'nakshatra', 'native_village', 'rashi'],
  person_birthday: ['birth_day', 'birth_month', 'birth_place', 'birth_time'],
  person_personal: ['birth_year', 'blood_group'],
  person_contact: ['email', 'facebook', 'instagram', 'linkedin', 'phone', 'whatsapp'],
};

describe('the access rules as the database records them', () => {
  it('has row-level security on every table, and no views', async () => {
    const rows = await db.admin<{ relname: string; relkind: string; relrowsecurity: boolean }>(
      `select c.relname, c.relkind, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')`,
    );
    expect(rows.length).toBe(24);
    expect(rows.filter((r) => r.relkind !== 'r' || !r.relrowsecurity)).toEqual([]);
    expect(Object.values(GROUP_TABLE).every((t) => rows.some((r) => r.relname === t))).toBe(true);
  });

  it('gives a browser that is not signed in nothing at all', async () => {
    const tables = await db.admin<{ relname: string; privs: string }>(
      `select c.relname, string_agg(p, ',') as privs
         from pg_class c join pg_namespace n on n.oid = c.relnamespace,
              unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
        where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm')
          and (has_table_privilege('anon', c.oid, p) or has_any_column_privilege('anon', c.oid, case when p in ('select', 'insert', 'update', 'references') then p else 'select' end))
        group by 1`,
    );
    expect(tables).toEqual([]);
    const functions = await db.admin(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')`,
    );
    expect(functions).toEqual([]);
    expect(await db.admin(`select has_schema_privilege('anon', 'private', 'usage') as usage, has_schema_privilege('anon', 'private', 'create') as make, has_schema_privilege('anon', 'public', 'create') as make_public`)).toEqual([
      { usage: false, make: false, make_public: false },
    ]);
    // And in practice: every function refuses it.
    await db.asAnon(async (q) => {
      for (const sql of [
        `select public.start_family(family_name => 'X', given => 'Y')`,
        `select public.add_relative(base_id => '${db.person('arjun')}', kind => 'child', given => 'Y')`,
        `select public.add_step_parent(child_id => '${db.person('arjun')}', step_parent_id => '${db.person('aditi')}')`,
        `select public.set_union(target_union => '${db.union('arjun', 'ishita')}', new_kind => 'married')`,
        `select public.set_visibility(target_person => '${db.person('arjun')}', target_group => 'contact', new_level => 'linked')`,
        `select * from public.sibling_order()`,
        `select * from public.ended_unions()`,
        `select public.set_sibling_order(parent_id => '${db.person('suresh')}', children => array['${db.person('arjun')}', '${db.person('aditi')}']::uuid[])`,
        `select * from public.sibling_places`,
        `select * from public.claim_holds`,
        `select * from public.invitations`,
        `select * from public.claim_attempts`,
        `select * from public.requests`,
        `select * from public.removed_people`,
        `select * from public.tree_events`,
        `select * from public.my_activity()`,
        `select public.remove_person(person_id => '${db.person('advik')}')`,
        `select public.restore_person(person_id => '${db.person('advik')}')`,
        `select * from public.my_removed()`,
        `select public.create_invitation(profile_id => '${db.person('advik')}')`,
        `select * from public.my_invitations()`,
        `select * from public.preview_invitation(code => 'x')`,
        `select * from public.redeem_invitation(code => 'x')`,
        `select * from public.my_claim()`,
        `select public.cancel_claim()`,
        `select * from public.my_requests()`,
        `select * from public.my_sent_requests()`,
        `select public.answer_request(request_id => '${db.person('advik')}', accept => true)`,
        `select public.withdraw_request(request_id => '${db.person('advik')}')`,
        `select public.ask_to_add_relative(base_id => '${db.person('arjun')}', kind => 'child', given => 'Y')`,
        `select public.ask_to_change_union(target_union => '${db.union('arjun', 'ishita')}', new_kind => 'married')`,
        `select public.make_admin(family_id => '${db.family('sharma')}', person_id => '${db.person('aditi')}')`,
        `select public.step_down(family_id => '${db.family('sharma')}')`,
        `select public.rename_family_block(family_id => '${db.family('sharma')}', person_id => '${db.person('mahesh')}', partner_id => '${db.person('kamla')}', title => 'X')`,
        `select public.remove_family_block(block_id => '${db.family('sharma')}')`,
        `select * from public.family_blocks`,
        `select private.my_tree()`,
        `select private.visible_people('identity')`,
      ]) {
        expect((await db.refused(q, sql)).code, sql).toBe('42501');
      }
    });
  });

  it('lets a signed-in account read through the rules, change only details columns, and nothing more', async () => {
    const tables = await publicTables(db);
    const rows = await db.admin<{ relname: string; privilege: string }>(
      `select c.relname, p as privilege
         from pg_class c join pg_namespace n on n.oid = c.relnamespace,
              unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
        where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, p)
        order by 1, 2`,
    );
    // No privilege on a table as a whole, not even reading: that would include Postgres's own
    // bookkeeping columns, which show what other people's changes touched.
    expect(rows).toEqual([]);
    expect(tables).toEqual(expect.arrayContaining(CLOSED));

    const columns = await db.admin<{ relname: string; attname: string; privilege: string }>(
      `select c.relname, a.attname, p as privilege
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and not a.attisdropped,
              unnest(array['select', 'insert', 'update', 'references']) p
        where n.nspname = 'public' and c.relkind = 'r' and has_column_privilege('authenticated', c.oid, a.attnum, p)
        order by 1, 2`,
    );
    // Changing: only the details columns.
    const updatable: Record<string, string[]> = {};
    for (const c of columns.filter((x) => x.privilege !== 'select')) {
      expect(c.privilege, `${c.relname}.${c.attname}`).toBe('update');
      (updatable[c.relname] ??= []).push(c.attname);
    }
    expect(updatable).toEqual(UPDATABLE);

    // Reading: every ordinary column of every open table, by name, and no system column.
    const readable = columns.filter((x) => x.privilege === 'select');
    const ordinary = await db.admin<{ relname: string; attname: string }>(
      `select c.relname, a.attname from pg_class c join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname = 'public' and c.relkind = 'r' and not (c.relname = any ($1)) order by 1, 2`,
      [CLOSED],
    );
    expect(readable.map((x) => `${x.relname}.${x.attname}`)).toEqual(ordinary.map((x) => `${x.relname}.${x.attname}`));
  });

  it('refuses the bookkeeping columns that show which rows a change locked and how many rows there are', async () => {
    await db.as(db.user('mahesh'), async (q) => {
      for (const table of (await publicTables(db)).filter((t) => !CLOSED.includes(t))) {
        for (const sql of [
          `select xmax from public.${table}`,
          `select xmin from public.${table}`,
          `select ctid from public.${table}`,
          `select tableoid from public.${table}`,
          `select cmax from public.${table}`,
          `select 1 from public.${table} where xmax <> 0`,
          `select 1 from public.${table} order by ctid`,
          `select t.xmax from public.${table} t`,
          `select t from public.${table} t where t.ctid is not null`,
        ]) {
          expect((await db.refused(q, sql)).code, sql).toBe('42501');
        }
        // Ordinary reading, counting and row-as-a-whole still work.
        await q(`select * from public.${table}`);
        await q(`select count(*) from public.${table}`);
        await q(`select t from public.${table} t`);
      }
    });
  });

  it('lets a signed-in account call only the twenty-eight functions and the helpers the rules need', async () => {
    const rows = await db.admin<{ schema: string; proname: string }>(
      `select n.nspname as schema, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and has_function_privilege('authenticated', p.oid, 'execute') order by 1, 2`,
    );
    expect(rows.filter((r) => r.schema === 'public').map((r) => r.proname)).toEqual(CALLABLE);
    expect(rows.filter((r) => r.schema === 'private').map((r) => r.proname)).toEqual(RULE_HELPERS);
    // No helper takes a viewer: each works from the signed-in account alone.
    const takesViewer = await db.admin(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute') and 'p_viewer' = any (coalesce(p.proargnames, '{}'))`,
    );
    expect(takesViewer).toEqual([]);
  });

  it('pins the search path of every function, so none can be tricked into using another table', async () => {
    const rows = await db.admin<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and not coalesce(p.proconfig, '{}') @> array['search_path=""']`,
    );
    expect(rows).toEqual([]);
  });

  it('keeps no summary of any column, so a planned row count says nothing about rows the asker may not read', async () => {
    const kept = await db.admin<{ relname: string; attname: string }>(
      `select c.relname, a.attname from pg_class c join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
        where n.nspname = 'public' and c.relkind = 'r' and a.attstattarget is distinct from 0`,
    );
    expect(kept).toEqual([]);
    await db.sandbox(async () => {
      await db.admin('analyze');
      expect(await db.admin(`select tablename, attname from pg_stats where schemaname = 'public'`)).toEqual([]);
      // What PostgREST's "count=planned" reports: the planner's guess for a filter. A number
      // that many people share and one that nobody has must get the same guess.
      const shared = '+91 90000 11370';
      expect((await db.admin('select count(*)::int as n from person_contact where phone = $1 or whatsapp = $1', [shared]))[0].n).toBeGreaterThan(0);
      await db.as(db.user('v_om'), async (q) => {
        const guess = async (sql: string) => {
          const [row] = await q<{ 'QUERY PLAN': { Plan: { 'Plan Rows': number } }[] }>(`explain (format json) ${sql}`);
          return row['QUERY PLAN'][0].Plan['Plan Rows'];
        };
        expect(await guess(`select * from person_contact where phone = '${shared}'`)).toBe(await guess(`select * from person_contact where phone = 'nobody has this'`));
        expect(await guess(`select * from person_identity where surname = 'Sharma'`)).toBe(await guess(`select * from person_identity where surname = 'Nobodyson'`));
        expect(await guess(`select * from person_personal where birth_year = 1990`)).toBe(await guess(`select * from person_personal where birth_year = 1800`));
        expect(await guess(`select * from people where id <= '${db.person('arjun')}'`)).toBe(await guess(`select * from people where id <= '${db.person('aditi')}'`));
      });
    });
  });

  it('starts later tables and functions closed as well', async () => {
    await db.sandbox(async () => {
      await db.admin('create table public.later (id int primary key, secret text)');
      await db.admin('create sequence public.later_seq');
      await db.admin(`create function public.later_fn() returns int language sql set search_path = '' as $$ select 1 $$`);
      const [row] = await db.admin<Record<string, boolean>>(
        `select has_table_privilege('anon', 'public.later', 'select') as anon_table, has_table_privilege('authenticated', 'public.later', 'select') as user_table,
                has_sequence_privilege('anon', 'public.later_seq', 'usage') as anon_seq, has_sequence_privilege('authenticated', 'public.later_seq', 'usage') as user_seq`,
      );
      expect(row).toEqual({ anon_table: false, user_table: false, anon_seq: false, user_seq: false });
    });
  });

  it('has a rule for every table a signed-in account can read', async () => {
    const rows = await db.admin<{ relname: string; policies: number }>(
      `select c.relname, (select count(*)::int from pg_policy pol where pol.polrelid = c.oid) as policies
         from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`,
    );
    expect(rows.filter((r) => r.policies === 0).map((r) => r.relname).sort()).toEqual(CLOSED);
    // Every rule is for signed-in accounts only; none names anon or everyone.
    const roles = await db.admin<{ polname: string; roles: string[] }>(
      `select pol.polname, array(select rolname::text from pg_roles where oid = any (pol.polroles)) as roles from pg_policy pol`,
    );
    expect(roles.filter((r) => JSON.stringify(r.roles) !== '["authenticated"]')).toEqual([]);
  });
});
