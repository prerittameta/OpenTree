/**
 * Writing. A person edits their own profile, parents edit a child's, and family
 * admins edit their family's, and only the groups they can see. Beyond that these
 * tests are attacks: every way a signed-in account might try to see more by
 * changing something, each of which must be refused.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { FieldGroup } from '../types';
import { GROUP_TABLE, expectedWritable, publicRelations, readSql } from './expected';
import { CLOSED_TABLES, GROUPS, NO_CLAIM_USER, openDb, type Db, type Query, type Row } from './harness';

let db: Db;
let tables: string[];

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
}, 120_000);

const DENIED = '42501';
const BAD_REQUEST = '22023';
const NOBODY = '99999999-9999-4999-8999-999999999999';

/** Calls one of the functions the browser may call, with named arguments as the Supabase client sends them. */
function call(q: Query, fn: string, args: Record<string, unknown>) {
  const names = Object.keys(args);
  return q(`select public.${fn}(${names.map((name, i) => `${name} => $${i + 1}`).join(', ')}) as result`, names.map((name) => args[name]));
}
const callSql = (fn: string, args: Record<string, unknown>) => `select public.${fn}(${Object.keys(args).map((name, i) => `${name} => $${i + 1}`).join(', ')})`;
const refusedCall = (q: Query, fn: string, args: Record<string, unknown>) => db.refused(q, callSql(fn, args), Object.values(args));

/** One harmless change per details table: set a column to itself and say which rows it reached. */
const TOUCH: Record<FieldGroup, string> = {
  identity: 'update person_identity set nickname = nickname returning person_id',
  about: 'update person_about set city = city returning person_id',
  heritage: 'update person_heritage set gotra = gotra returning person_id',
  birthday: 'update person_birthday set birth_day = birth_day, birth_time = birth_time, birth_place = birth_place returning person_id',
  personal: 'update person_personal set blood_group = blood_group returning person_id',
  contact: 'update person_contact set phone = phone returning person_id',
};

const reads = async (q: Query, group: FieldGroup, person: string) => (await q(`select 1 from ${GROUP_TABLE[group]} where person_id = $1`, [db.person(person)])).length === 1;

describe('editing details', () => {
  it('reaches exactly the profiles and groups the app lets each viewer edit', async () => {
    const wrong: string[] = [];
    for (const viewer of db.data.people.map((p) => p.id)) {
      await db.as(db.user(viewer), async (q) => {
        for (const group of GROUPS) {
          const got = (await q<{ person_id: string }>(TOUCH[group])).map((r) => db.nameOf(r.person_id)).sort();
          const want = expectedWritable(db.data, viewer, group);
          if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${viewer} editing ${group}: reached ${got.join(' ')}, expected ${want.join(' ')}`);
        }
      });
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('lets a person change their own profile', async () => {
    await db.as(db.user('aditi'), async (q) => {
      expect(await q('update person_contact set phone = $1 where person_id = $2 returning phone', ['+91 99999 00000', db.person('aditi')])).toEqual([{ phone: '+91 99999 00000' }]);
      expect(await q('update person_identity set nickname = $1 where person_id = $2 returning nickname', ['Guddi', db.person('aditi')])).toEqual([{ nickname: 'Guddi' }]);
    });
  });

  it('lets a parent change a young child and an admin change their family, but only the groups they can see', async () => {
    await db.as(db.user('rajesh'), async (q) => {
      expect((await q('update person_about set city = $1 where person_id = $2 returning city', ['Gurugram', db.person('aarav')])).length).toBe(1);
      // His father is an adult: not his to edit.
      expect((await q('update person_about set city = $1 where person_id = $2 returning city', ['Gurugram', db.person('mahesh')])).length).toBe(0);
    });
    await db.as(db.user('arjun'), async (q) => {
      expect((await q('update person_about set city = $1 where person_id = $2 returning city', ['Meerut', db.person('mahesh')])).length).toBe(1);
      // Mahesh's phone number is for his close family, so the admin can neither read nor change it.
      expect((await q('update person_contact set phone = $1 where person_id = $2 returning phone', ['0', db.person('mahesh')])).length).toBe(0);
      // And nothing in the other family.
      expect((await q('update person_about set city = $1 where person_id = $2 returning city', ['Meerut', db.person('v_om')])).length).toBe(0);
    });
    expect((await db.admin('select phone from person_contact where person_id = $1', [db.person('mahesh')]))[0].phone).not.toBe('0');
  });

  it('lets gender be changed by exactly those who may change the name, and nothing else on the card', async () => {
    const wrong: string[] = [];
    for (const viewer of db.data.people.map((p) => p.id)) {
      await db.as(db.user(viewer), async (q) => {
        const got = (await q<{ id: string }>('update people set gender = gender returning id')).map((r) => db.nameOf(r.id)).sort();
        const want = expectedWritable(db.data, viewer, 'identity');
        if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${viewer} changing gender: reached ${got.join(' ')}, expected ${want.join(' ')}`);
      });
    }
    expect(wrong).toEqual([]);
    await db.as(db.user('aditi'), async (q) => {
      expect(await q('update people set gender = $1 where id = $2 returning gender', ['o', db.person('aditi')])).toEqual([{ gender: 'o' }]);
      // Her uncle's card is in her tree, so she can read his gender, but it is not hers to change.
      expect(await q('select gender from people where id = $1', [db.person('mahesh')])).toEqual([{ gender: 'm' }]);
      expect(await q('update people set gender = $1 where id = $2 returning gender', ['o', db.person('mahesh')])).toEqual([]);
      expect((await db.refused(q, 'update people set id = gen_random_uuid() where id = $1', [db.person('aditi')])).code).toBe(DENIED);
    });
  }, 120_000);

  it('never lets a row of details be moved to another person', async () => {
    await db.as(db.user('arjun'), async (q) => {
      for (const group of GROUPS) {
        const error = await db.refused(q, `update ${GROUP_TABLE[group]} set person_id = $1 where person_id = $2`, [db.person('kabir'), db.person('arjun')]);
        expect(error.code, group).toBe(DENIED);
      }
    });
  });
});

describe('widening your own view by writing', () => {
  const attackers = ['aditi', 'arjun', 'mahesh', 'v_om', 'k_sita'];

  it('is refused on every table: claims, admins, families, links, parents, couples and levels', async () => {
    for (const attacker of [...attackers.map((a) => db.user(a)), NO_CLAIM_USER]) {
      await db.as(attacker, async (q) => {
        const me = attacker;
        const prakash = db.person('prakash');
        const attempts: [string, unknown[]][] = [
          // Claim someone else's profile.
          ['insert into person_claims (person_id, user_id) values ($1, $2)', [db.person('shreya'), me]],
          ['update person_claims set person_id = $1 where user_id = $2', [prakash, me]],
          ['update person_claims set user_id = $2 where person_id = $1', [prakash, me]],
          ['delete from person_claims where person_id = $1', [prakash]],
          // Become an admin, or join a family.
          ['insert into family_admins (family_id, person_id) select $1, person_id from person_claims', [db.family('mishra')]],
          ['insert into family_admins (family_id, person_id) values ($1, $2)', [db.family('sharma'), db.person('aditi')]],
          ['insert into family_members (family_id, person_id) values ($1, $2)', [db.family('mishra'), db.person('aditi')]],
          ['delete from family_admins where family_id = $1', [db.family('sharma')]],
          // Link two families.
          ['insert into family_links (family_a, family_b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid))', [db.family('sharma'), db.family('verma')]],
          ['delete from family_links', []],
          ['update families set name = $1', ['Mine']],
          ['insert into families (name) values ($1)', ['Mine']],
          // Become someone's parent, child or partner, which would make the two close family.
          ['insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('aditi'), prakash]],
          ['update parent_links set parent_id = $1', [prakash]],
          ['delete from parent_links', []],
          ['insert into unions (partner_a, partner_b) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid))', [db.person('aditi'), db.person('isha')]],
          ['update unions set partner_a = $1', [prakash]],
          ['delete from unions', []],
          ['update union_details set ended_by = null', []],
          ['insert into union_details (union_id) values ($1)', [db.union('k_raj', 'k_sita')]],
          // Change who can see a group.
          ['insert into person_visibility (person_id, field_group, level) values ($1, $2, $3)', [prakash, 'contact', 'linked']],
          ['update person_visibility set level = $1', ['linked']],
          ['delete from person_visibility', []],
          // Add or remove people and their details outside the functions.
          ['insert into people default values', []],
          ['update people set id = $1', [prakash]],
          ['delete from people', []],
          ['insert into person_contact (person_id) values ($1)', [prakash]],
          ['delete from person_contact', []],
          ['truncate person_visibility', []],
          // Read or set the stored order of siblings directly.
          ['select * from sibling_places', []],
          ['insert into sibling_places (child_id, parent_id, place) values ($1, $2, 1)', [db.person('aditi'), db.person('suresh')]],
          ['update sibling_places set place = 1', []],
          ['delete from sibling_places', []],
          // Read or lift the holds on profiles that may not be claimed yet.
          ['select * from claim_holds', []],
          ['delete from claim_holds', []],
          ['insert into claim_holds (person_id) values ($1)', [prakash]],
          ['update claim_holds set waits_for = $1', ['{}']],
        ];
        for (const [sql, params] of attempts) expect((await db.refused(q, sql, params)).code, sql).toBe(DENIED);
      });
    }
  });

  it('cannot reach the helper functions directly', async () => {
    await db.as(db.user('aditi'), async (q) => {
      for (const sql of [
        `select private.closeness('${db.person('aditi')}', '${db.person('prakash')}')`,
        `select * from private.tree_of('${db.person('prakash')}')`,
        `select private.level('${db.person('prakash')}', 'contact')`,
        `select private.viewer()`,
        `select private.can_see('${db.person('prakash')}', 'contact')`,
        `select private.can_edit('${db.person('prakash')}')`,
        `select private.acts_for('${db.person('prakash')}')`,
        `select private.is_deceased('${db.person('prakash')}')`,
        `select private.is_minor('${db.person('prakash')}')`,
        `select private.apart('${db.person('k_raj')}', '${db.person('k_sita')}')`,
        `select private.new_person('X', 'Y', 'o', false, null, null, null, array['${db.family('sharma')}'::uuid])`,
        `select private.order_siblings_by_birth()`,
        `select private.keep_no_statistics()`,
        `select private.real_user()`,
        `select private.is_removed('${db.person('prakash')}')`,
        `select private.code_hash('0123456789abcdef0123456789abcdef')`,
        `select * from private.tree_of_core('${db.person('prakash')}', false)`,
        `select private.relation_of('${db.person('aditi')}', '${db.person('prakash')}')`,
        `select private.settle_claim('${NOBODY}')`,
        `select private.undo_relative('${db.person('prakash')}', null)`,
        `select private.add_relative_core(true, '${db.person('aditi')}', 'child', 'X', '', 'o', null, false, null, null, null, true, null)`,
      ]) {
        expect((await db.refused(q, sql)).code, sql).toBe(DENIED);
      }
    });
  });

  it('lets whoever may edit a name also record that the person has passed away, and the date', async () => {
    // Mahesh looks after the Sharmas. Rohit is his nephew: Mahesh may edit his name but cannot see his age and blood group.
    await db.as(db.user('mahesh'), async (q) => {
      expect(await reads(q, 'identity', 'rohit')).toBe(true);
      expect(await reads(q, 'personal', 'rohit')).toBe(false);
      expect((await q('update person_identity set deceased = true where person_id = $1 returning 1', [db.person('rohit')])).length).toBe(1);
      expect((await q('update person_identity set death_date = $2 where person_id = $1 returning 1', [db.person('rohit'), '2026'])).length).toBe(1);
      // A level nobody chose follows the default for someone who has passed away: the family.
      expect(await reads(q, 'personal', 'rohit')).toBe(true);
      // Anita had already passed away: correcting her record still works.
      expect((await q('update person_identity set death_date = $2 where person_id = $1 returning 1', [db.person('anita'), '1997-08-23'])).length).toBe(1);
    });
    await db.as(db.user('mahesh'), async (q) => {
      expect(await reads(q, 'personal', 'rajesh')).toBe(true);
      expect((await q('update person_identity set deceased = true where person_id = $1 returning 1', [db.person('rajesh')])).length).toBe(1);
    });
  });

  it('still refuses recording a passing to someone who may not edit the name', async () => {
    // Aditi is not an admin of the Sharmas and is not a parent of Rohit: the update reaches no row.
    await db.as(db.user('aditi'), async (q) => {
      expect((await q('update person_identity set deceased = true where person_id = $1 returning 1', [db.person('rohit')])).length).toBe(0);
    });
  });

  it('is refused when an admin moves a birthday to make a 17-year-old count as an adult', async () => {
    // Diya is under 18, so linked families see a locked card. Prakash looks after her family but cannot see her year of birth.
    await db.as(db.user('prakash'), async (q) => {
      expect(await reads(q, 'birthday', 'diya')).toBe(true);
      expect(await reads(q, 'personal', 'diya')).toBe(false);
      expect((await q('update person_birthday set birth_month = 1, birth_day = 1 where person_id = $1 returning 1', [db.person('diya')])).length).toBe(0);
    });
    // Her father can see the year, so the date is his to correct.
    await db.as(db.user('manoj'), async (q) =>
      expect((await q('update person_birthday set birth_day = 29 where person_id = $1 returning 1', [db.person('diya')])).length).toBe(1),
    );
  });

  it('never shows the writer a row they could not read before, whatever they try', async () => {
    const victim = db.person('prakash');
    const known = new Set(
      (await db.admin<{ id: string }>('select id from people union all select id from unions union all select id from families')).map((r) => r.id),
    );
    // A row is known by its table and what it is about, so a change the writer makes to a row is not a new row.
    const keyOf = (table: string, row: Row) => {
      if (table === 'person_visibility') return `${table} ${row.person_id} ${row.field_group}`;
      if (table === 'union_details' || table === 'ended_unions') return `${table} ${row.union_id}`;
      if (table === 'sibling_order') return `${table} ${row.parent_id} ${row.child_id}`;
      if (table === 'people') return `${table} ${row.id}`;
      if (table.startsWith('person_')) return `${table} ${row.person_id}`;
      return `${table} ${JSON.stringify(row)}`;
    };
    const visible = async (q: Query) => {
      const out = new Map<string, Row>();
      for (const table of tables.filter((t) => !CLOSED_TABLES.includes(t))) for (const row of await q(readSql(table))) out.set(keyOf(table, row), row);
      return out;
    };
    let went = 0;
    for (const attacker of [...attackers, 'k_raj', 'v_neel', 'suresh']) {
      const me = db.person(attacker);
      const attempts: [string, unknown[]][] = [
        ...GROUPS.map((group): [string, unknown[]] => [callSql('set_visibility', { target_person: 1, target_group: 2, new_level: 3 }), [me, group, 'linked']]),
        ...GROUPS.map((group): [string, unknown[]] => [callSql('set_visibility', { target_person: 1, target_group: 2, new_level: 3 }), [victim, group, 'linked']]),
        ...GROUPS.map((group): [string, unknown[]] => [callSql('set_visibility', { target_person: 1, target_group: 2, new_level: 3 }), [db.person('rohit'), group, 'family']]),
        ...['parent', 'partner', 'sibling', 'child'].flatMap((kind): [string, unknown[]][] => [
          [callSql('add_relative', { base_id: 1, kind: 2, given: 3 }), [me, kind, 'New']],
          [callSql('add_relative', { base_id: 1, kind: 2, given: 3 }), [victim, kind, 'New']],
          [callSql('add_relative', { base_id: 1, kind: 2, given: 3 }), [db.person('rohit'), kind, 'New']],
        ]),
        [callSql('add_relative', { base_id: 1, kind: 2, given: 3, other_parent_id: 4 }), [me, 'child', 'New', victim]],
        [callSql('add_step_parent', { child_id: 1, step_parent_id: 2 }), [victim, me]],
        [callSql('add_step_parent', { child_id: 1, step_parent_id: 2 }), [me, victim]],
        [callSql('add_step_parent', { child_id: 1, step_parent_id: 2 }), [db.person('advik'), me]],
        [callSql('set_union', { target_union: 1, new_kind: 2 }), [db.union('k_raj', 'k_sita'), 'married']],
        [callSql('set_union', { target_union: 1, new_kind: 2, new_ended_by: 3 }), [db.union('k_raj', 'k_sita'), 'married', 'death']],
        [callSql('set_union', { target_union: 1, new_kind: 2 }), [db.union('prakash', 'sunita'), 'partners']],
        [callSql('start_family', { family_name: 1, given: 2 }), ['Mine', 'Me']],
        [callSql('set_sibling_order', { parent_id: 1, children: 2 }), [me, []]],
        [callSql('set_sibling_order', { parent_id: 1, children: 2 }), [db.person('suresh'), [db.person('aditi'), db.person('arjun')]]],
        [callSql('set_sibling_order', { parent_id: 1, children: 2 }), [victim, [db.person('shreya'), db.person('vikram')]]],
        ['update person_identity set deceased = true', []],
        ['update person_identity set deceased = false, death_date = null', []],
        ['update person_personal set birth_year = 2020', []],
        ['update person_personal set birth_year = 1950', []],
        ['update person_birthday set birth_month = null, birth_day = null', []],
      ];
      await db.as(db.user(attacker), async (q) => {
        const before = await visible(q);
        for (const [sql, params] of attempts) {
          await db.sandbox(async () => {
            try {
              await q(sql, params);
            } catch {
              return;
            }
            went++;
            const after = await visible(q);
            for (const [key, row] of after) {
              if (before.has(key)) continue;
              // The only news allowed: rows about someone they just added, their own choice of level,
              // and a step-parent link they just recorded for themselves.
              const added = Object.values(row).some((v) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v) && !known.has(v));
              const ownLevel = key.startsWith('person_visibility ') && row.person_id === me;
              const ownStep = key.startsWith('parent_links ') && row.kind === 'step' && row.parent_id === me;
              // That a couple ended is no news to someone who could already read all about that couple.
              const ownEnding = key.startsWith('ended_unions ') && before.has(`union_details ${row.union_id}`);
              // Recording a death opens two things to the family. The owner chose this (20 Dec): anyone who may
              // edit the name may record a passing. The personal group then defaults to family, and the union
              // details of the person who passed away become readable. See migration 20261214070000.
              const recordedPassing = sql === 'update person_identity set deceased = true' && (key.startsWith('person_personal ') || key.startsWith('union_details '));
              expect(added || ownLevel || ownStep || ownEnding || recordedPassing, `${attacker} ran ${sql} and can now read ${key}`).toBe(true);
            }
          });
        }
      });
    }
    // Enough of the attempts are allowed that the check above is not empty.
    expect(went).toBeGreaterThan(40);
  }, 120_000);
});

describe('choosing who can see a group', () => {
  const set = (q: Query, person: string, group: FieldGroup, level: string | null) =>
    call(q, 'set_visibility', { target_person: db.person(person), target_group: group, new_level: level });
  const refusedSet = (q: Query, person: string, group: FieldGroup, level: string | null) =>
    refusedCall(q, 'set_visibility', { target_person: db.person(person), target_group: group, new_level: level });

  it('lets a person open and close their own groups', async () => {
    await db.sandbox(async () => {
      expect(await db.as(db.user('prakash'), (q) => reads(q, 'contact', 'mahesh'))).toBe(false);
      await db.as(db.user('mahesh'), async (q) => {
        await set(q, 'mahesh', 'contact', 'linked');
        // Prakash is in a linked family, so now he can; then Mahesh closes it again.
        expect(await db.as(db.user('prakash'), (q2) => reads(q2, 'contact', 'mahesh'))).toBe(true);
        await set(q, 'mahesh', 'contact', 'me');
        expect(await db.as(db.user('rajesh'), (q2) => reads(q2, 'contact', 'mahesh'))).toBe(false);
        await set(q, 'mahesh', 'contact', null);
        expect(await db.as(db.user('rajesh'), (q2) => reads(q2, 'contact', 'mahesh'))).toBe(true);
        expect((await refusedSet(q, 'mahesh', 'identity', 'me')).code).toBe(BAD_REQUEST);
      });
    });
  });

  it('lets nobody else change the levels of a profile that has an account', async () => {
    for (const attacker of ['arjun', 'mahesh', 'aditi', 'suresh', 'v_om']) {
      await db.as(db.user(attacker), async (q) => {
        for (const group of GROUPS) {
          for (const target of ['rohit', 'aditi', 'kabir', 'prakash']) {
            if (target === attacker) continue;
            expect((await refusedSet(q, target, group, 'linked')).code, `${attacker} on ${target} ${group}`).toBe(DENIED);
            expect((await refusedSet(q, target, group, null)).code, `${attacker} on ${target} ${group}`).toBe(DENIED);
          }
        }
      });
    }
    await db.as(NO_CLAIM_USER, async (q) => expect((await refusedSet(q, 'rohit', 'about', 'linked')).code).toBe(DENIED));
    await db.as(db.user('arjun'), async (q) =>
      expect((await refusedCall(q, 'set_visibility', { target_person: NOBODY, target_group: 'about', new_level: 'linked' })).code).toBe(DENIED),
    );
  });

  it('lets whoever edits a profile without an account set only the groups they can see, and never shut themselves out or in', async () => {
    await db.sandbox(async () => {
      // Advik is a baby with no account. Mahesh, an admin, is family to him; Rohit is his father; Aditi is neither.
      await db.admin('delete from person_claims where person_id = $1', [db.person('advik')]);
      await db.as(db.user('mahesh'), async (q) => {
        expect((await refusedSet(q, 'advik', 'contact', 'family')).code).toBe(DENIED);
        expect((await refusedSet(q, 'advik', 'personal', 'linked')).code).toBe(DENIED);
        expect(await reads(q, 'contact', 'advik')).toBe(false);
        expect((await refusedSet(q, 'advik', 'about', 'close')).code).toBe(BAD_REQUEST);
        await set(q, 'advik', 'about', 'linked');
      });
      await db.as(db.user('rohit'), async (q) => {
        await set(q, 'advik', 'contact', 'family');
        expect((await refusedSet(q, 'advik', 'contact', 'me')).code).toBe(BAD_REQUEST);
      });
      await db.as(db.user('aditi'), async (q) => expect((await refusedSet(q, 'advik', 'about', 'linked')).code).toBe(DENIED));
    });
  });
});

describe('adding relatives', () => {
  const add = async (q: Query, args: Record<string, unknown>) => String((await call(q, 'add_relative', args))[0].result);
  /** Runs `fn` with these people's accounts taken away, as profiles nobody has claimed yet. */
  const unclaimed = (people: string[], fn: () => Promise<void>) =>
    db.sandbox(async () => {
      for (const p of people) await db.admin('delete from person_claims where person_id = $1', [db.person(p)]);
      await fn();
    });

  it('lets a person add their own child, with one known parent, and go on editing a young child', async () => {
    await db.as(db.user('aditi'), async (q) => {
      const me = db.person('aditi');
      const child = await add(q, { base_id: me, kind: 'child', given: ' Meera ', surname: 'Sharma', gender: 'f', birth_year: 2026, birth_month: 3, birth_day: 9 });
      expect(await q('select parent_id, kind from parent_links where child_id = $1', [child])).toEqual([{ parent_id: me, kind: 'birth' }]);
      expect((await q('select family_id from family_members where person_id = $1', [child])).map((r) => db.nameOf(String(r.family_id))).sort()).toEqual(['mishra', 'sharma']);
      expect(await q('select given, surname, deceased from person_identity where person_id = $1', [child])).toEqual([{ given: 'Meera', surname: 'Sharma', deceased: false }]);
      expect(await q('select gender from people where id = $1', [child])).toEqual([{ gender: 'f' }]);
      expect(await q('select birth_year from person_personal where person_id = $1', [child])).toEqual([{ birth_year: 2026 }]);
      expect(await q('select birth_month, birth_day from person_birthday where person_id = $1', [child])).toEqual([{ birth_month: 3, birth_day: 9 }]);
      expect((await q('update person_about set city = $2 where person_id = $1 returning 1', [child, 'Jaipur'])).length).toBe(1);
      expect((await refusedCall(q, 'add_relative', { base_id: me, kind: 'cousin', given: 'Extra' })).code).toBe(BAD_REQUEST);
      expect((await refusedCall(q, 'add_relative', { base_id: me, kind: 'child', given: '  ' })).code).toBe(BAD_REQUEST);
    });
  });

  it('lets a member who is not an admin build out their own corner: parents, a sibling, children with their partner', async () => {
    // Megha married into the Sharmas and looks after nothing. Her husband has no account here.
    await unclaimed(['karan'], () =>
      db.as(db.user('megha'), async (q) => {
        const me = db.person('megha');
        const mum = await add(q, { base_id: me, kind: 'parent', given: 'Mum', gender: 'f', deceased: true });
        const dad = await add(q, { base_id: me, kind: 'parent', given: 'Dad', gender: 'm' });
        const sis = await add(q, { base_id: me, kind: 'sibling', given: 'Sis', gender: 'f' });
        const kid1 = await add(q, { base_id: me, kind: 'child', given: 'First', other_parent_id: db.person('karan') });
        const kid2 = await add(q, { base_id: me, kind: 'child', given: 'Second', other_parent_id: db.person('karan') });
        expect((await q('select parent_id from parent_links where child_id = any ($1::uuid[])', [[me, sis]])).map((r) => r.parent_id).sort()).toEqual([mum, dad, mum, dad].sort());
        expect((await q('select parent_id from parent_links where child_id = any ($1::uuid[])', [[kid1, kid2]])).map((r) => db.nameOf(String(r.parent_id))).sort()).toEqual(['karan', 'karan', 'megha', 'megha']);
        expect((await q('select person_id from family_members where person_id = any ($1::uuid[])', [[mum, dad, sis, kid1, kid2]])).length).toBe(5);
        // She may add relatives of herself, not of the profiles she added: those are for an admin, as in the prototype.
        expect((await refusedCall(q, 'add_relative', { base_id: mum, kind: 'parent', given: 'Granny' })).code).toBe(DENIED);
      }),
    );
  });

  it('refuses a new relative who would end up in no family the caller belongs to', async () => {
    // Neel Verma is the father of Zoya, a child in the Sharma family, where he has no part.
    await unclaimed(['n_zoya'], () =>
      db.as(db.user('v_neel'), async (q) => {
        expect((await q('update person_about set city = city where person_id = $1 returning 1', [db.person('n_zoya')])).length).toBe(1);
        for (const kind of ['child', 'partner', 'parent']) {
          expect((await refusedCall(q, 'add_relative', { base_id: db.person('n_zoya'), kind, given: 'New' })).code, kind).toBe(DENIED);
        }
      }),
    );
    // Sam belongs to no family at all, so his relatives start with none either, and he can still see them.
    await db.as(db.user('k_sam'), async (q) => {
      const child = await add(q, { base_id: db.person('k_sam'), kind: 'child', given: 'New', birth_year: 2026 });
      expect(await q('select id from people where id = $1', [child])).toEqual([{ id: child }]);
      expect((await q('update person_about set city = $2 where person_id = $1 returning 1', [child, 'Kolkata'])).length).toBe(1);
    });
  });

  it('adds a child of two parents to both their families', async () => {
    // Ishita and their two small children have no accounts here; Arjun, her husband, is an admin of a family they are in.
    await unclaimed(['ishita', 'kabir', 'myra'], () =>
      db.as(db.user('arjun'), async (q) => {
        const child = await add(q, { base_id: db.person('arjun'), kind: 'child', given: 'Meera', other_parent_id: db.person('ishita') });
        expect((await q('select parent_id from parent_links where child_id = $1', [child])).map((r) => db.nameOf(String(r.parent_id))).sort()).toEqual(['arjun', 'ishita']);
        expect((await q('select family_id from family_members where person_id = $1', [child])).map((r) => db.nameOf(String(r.family_id))).sort()).toEqual(['mishra', 'sharma']);
      }),
    );
  });

  it('adds a sibling, and up to two parents without recording a marriage, where nobody involved has an account', async () => {
    await unclaimed(['suresh', 'meena', 'aditi'], () =>
      db.as(db.user('arjun'), async (q) => {
        const sibling = await add(q, { base_id: db.person('arjun'), kind: 'sibling', given: 'Third' });
        expect((await q('select parent_id from parent_links where child_id = $1', [sibling])).map((r) => db.nameOf(String(r.parent_id))).sort()).toEqual(['meena', 'suresh']);
        expect((await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'parent', given: 'Extra' })).code).toBe(BAD_REQUEST);
      }),
    );
    await unclaimed(['k_nia', 'k_dev'], () =>
      db.as(db.user('k_raj'), async (q) => {
        const before = (await q('select 1 from unions')).length;
        const mother = await add(q, { base_id: db.person('k_nia'), kind: 'parent', given: 'Mother', gender: 'f' });
        expect((await q('select parent_id from parent_links where child_id = $1', [db.person('k_nia')])).map((r) => db.nameOf(String(r.parent_id))).sort()).toEqual(['k_dev', mother].sort());
        expect((await q('select 1 from unions')).length).toBe(before);
        expect((await refusedCall(q, 'add_relative', { base_id: db.person('k_zoe'), kind: 'sibling', given: 'New' })).code).toBe(DENIED);
      }),
    );
    await unclaimed(['k_zoe'], () =>
      db.as(db.user('k_raj'), async (q) => expect((await refusedCall(q, 'add_relative', { base_id: db.person('k_zoe'), kind: 'sibling', given: 'New' })).code).toBe(BAD_REQUEST)),
    );
  });

  it('adds a husband or wife in order, or a partner without a marriage', async () => {
    await db.as(db.user('aditi'), async (q) => {
      const husband = await add(q, { base_id: db.person('aditi'), kind: 'partner', given: 'Kunal', gender: 'm' });
      const details = await q('select d.kind, d.partner_a_order, d.partner_b_order, d.ended_by from unions u join union_details d on d.union_id = u.id where $1 in (u.partner_a, u.partner_b)', [husband]);
      expect(details).toEqual([{ kind: 'married', partner_a_order: 1, partner_b_order: 1, ended_by: null }]);
    });
    await db.as(db.user('k_raj'), async (q) => {
      const me = db.person('k_raj');
      const third = await add(q, { base_id: me, kind: 'partner', given: 'Third', gender: 'f', married: false });
      const [row] = await q('select u.partner_a, d.kind, d.partner_a_order, d.partner_b_order from unions u join union_details d on d.union_id = u.id where $1 in (u.partner_a, u.partner_b)', [third]);
      expect(row.kind).toBe('partners');
      // She is his third; he is her first.
      expect(row.partner_a === me ? [row.partner_a_order, row.partner_b_order] : [row.partner_b_order, row.partner_a_order]).toEqual([3, 1]);
    });
  });

  it('does not give away how many couples someone has had when the caller cannot see them all', async () => {
    // Bal has parted from Mira, which his father cannot see, and lives with Zoe, which he can.
    await unclaimed(['k_bal'], () =>
      db.as(db.user('k_raj'), async (q) => {
        expect((await q('select 1 from unions where $1 in (partner_a, partner_b)', [db.person('k_bal')])).length).toBe(1);
        // Recorded as someone who has passed away, so that Raj may read the new couple's details and so its order.
        const next = await add(q, { base_id: db.person('k_bal'), kind: 'partner', given: 'Next', deceased: true });
        const [row] = await q('select u.partner_a, d.partner_a_order, d.partner_b_order from unions u join union_details d on d.union_id = u.id where $1 in (u.partner_a, u.partner_b)', [next]);
        expect(row.partner_a === next ? row.partner_b_order : row.partner_a_order).toBe(2);
      }),
    );
  });

  it('refuses to add relatives to a profile the caller may not edit, with the same answer for one that does not exist', async () => {
    const answers = new Set<string>();
    for (const [attacker, target] of [['aditi', 'mahesh'], ['aditi', 'kabir'], ['mahesh', 'prakash'], ['v_om', 'arjun'], ['k_sita', 'k_raj']] as const) {
      await db.as(db.user(attacker), async (q) => {
        for (const kind of ['parent', 'partner', 'sibling', 'child']) {
          const error = await refusedCall(q, 'add_relative', { base_id: db.person(target), kind, given: 'New' });
          expect(error.code, `${attacker} adding a ${kind} of ${target}`).toBe(DENIED);
          answers.add(error.message);
        }
        answers.add((await refusedCall(q, 'add_relative', { base_id: NOBODY, kind: 'child', given: 'New' })).message);
      });
    }
    await db.as(NO_CLAIM_USER, async (q) => answers.add((await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'child', given: 'New' })).message));
    expect([...answers]).toEqual(['You are not allowed to do this.']);
  });

  it('gives nobody with an account a relative behind their back, even from an admin, a husband or a former wife', async () => {
    await db.as(db.user('arjun'), async (q) => {
      // Arjun is an admin and may edit Mahesh's profile, but Mahesh has his own account. A made-up
      // child, sibling or parent of Mahesh would be close family to him for whoever claimed it later.
      for (const kind of ['parent', 'partner', 'sibling', 'child']) {
        expect((await refusedCall(q, 'add_relative', { base_id: db.person('mahesh'), kind, given: 'Puppet' })).code, kind).toBe(DENIED);
      }
      // His own wife has an account too, so she must add their child herself or agree to it.
      expect((await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'child', given: 'New', other_parent_id: db.person('ishita') })).code).toBe(DENIED);
      // His own sibling would be a child of his parents, who have accounts.
      expect((await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'sibling', given: 'New' })).code).toBe(DENIED);
    });
    // A former wife can still see her ended marriage, but cannot use it to tie a new child to her former husband.
    await db.as(db.user('k_sita'), async (q) =>
      expect((await refusedCall(q, 'add_relative', { base_id: db.person('k_sita'), kind: 'child', given: 'Puppet', other_parent_id: db.person('k_raj') })).code).toBe(DENIED),
    );
  });

  it('gives nobody with an account a brother or sister behind their back either', async () => {
    // Savitri has no account here, but her children do. A made-up child of hers would be their
    // sibling, and so close family to them for whoever claimed it later.
    await unclaimed(['savitri'], () =>
      db.as(db.user('arjun'), async (q) => expect((await refusedCall(q, 'add_relative', { base_id: db.person('savitri'), kind: 'child', given: 'Puppet' })).code).toBe(DENIED)),
    );
    // The same through a sibling: Rohit has no account here, his father and half-sister do.
    await unclaimed(['rohit', 'anita'], () =>
      db.as(db.user('arjun'), async (q) => expect((await refusedCall(q, 'add_relative', { base_id: db.person('rohit'), kind: 'sibling', given: 'Puppet' })).code).toBe(DENIED)),
    );
    // And for a father with no account whose daughter has one.
    await unclaimed(['suresh'], () =>
      db.as(db.user('arjun'), async (q) => expect((await refusedCall(q, 'add_relative', { base_id: db.person('suresh'), kind: 'child', given: 'Puppet' })).code).toBe(DENIED)),
    );
  });

  it('places a new relative only in the families the caller belongs to', async () => {
    // Ishita is in both families; Mahesh looks after the Sharmas and has no part in the Mishras.
    await unclaimed(['ishita', 'kabir', 'myra'], () =>
      db.as(db.user('mahesh'), async (q) => {
        const child = await add(q, { base_id: db.person('ishita'), kind: 'child', given: 'New' });
        expect((await q('select family_id from family_members where person_id = $1', [child])).map((r) => db.nameOf(String(r.family_id)))).toEqual(['sharma']);
        // Prakash looks after the Mishras: the new profile is not in his family, though Ishita is.
        const seenByPrakash = await db.as(db.user('prakash'), (q2) => q2('select family_id from family_members where person_id = any ($1::uuid[])', [[child, db.person('ishita')]]));
        expect(seenByPrakash.map((r) => db.nameOf(String(r.family_id))).sort()).toEqual(['mishra', 'sharma', 'sharma']);
      }),
    );
  });

  it('does not give away a parent outside the caller\'s tree', async () => {
    await db.sandbox(async () => {
      // Two profiles with no account in the Sharma family: one with no parents, one whose only parent is a stranger to Arjun.
      const [plain] = await db.admin<{ id: string }>('insert into people default values returning id');
      const [hidden] = await db.admin<{ id: string }>('insert into people default values returning id');
      for (const row of [plain, hidden]) await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), row.id]);
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [hidden.id, db.person('v_om')]);
      await db.as(db.user('arjun'), async (q) => {
        expect(await q('select 1 from parent_links where child_id = $1', [hidden.id])).toEqual([]);
        const a = await refusedCall(q, 'add_relative', { base_id: plain.id, kind: 'sibling', given: 'New' });
        const b = await refusedCall(q, 'add_relative', { base_id: hidden.id, kind: 'sibling', given: 'New' });
        expect([a.code, a.message]).toEqual([b.code, b.message]);
        expect(a.code).toBe(BAD_REQUEST);
      });
    });
  });

  it('takes only a real partner as the other parent, and says the same for a stranger and for nobody', async () => {
    await unclaimed(['aditi', 'v_om'], () =>
      db.as(db.user('arjun'), async (q) => {
        const notPartner = await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'child', given: 'New', other_parent_id: db.person('aditi') });
        const nobody = await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'child', given: 'New', other_parent_id: NOBODY });
        const stranger = await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'child', given: 'New', other_parent_id: db.person('v_om') });
        const himself = await refusedCall(q, 'add_relative', { base_id: db.person('arjun'), kind: 'child', given: 'New', other_parent_id: db.person('arjun') });
        expect([notPartner.code, nobody.code, stranger.code, himself.code]).toEqual([BAD_REQUEST, BAD_REQUEST, BAD_REQUEST, BAD_REQUEST]);
        // Naming someone whose profile he may edit, such as his sister, would otherwise make the two a couple, and so close family.
        expect(new Set([notPartner.message, nobody.message, stranger.message, himself.message]).size).toBe(1);
      }),
    );
    await unclaimed(['savitri'], () =>
      // Savitri has no account here, so the admin of her family may record a partner for her.
      db.as(db.user('arjun'), async (q) => expect(await add(q, { base_id: db.person('savitri'), kind: 'partner', given: 'New' })).toMatch(/^[0-9a-f-]{36}$/)),
    );
  });
});

describe('which sibling is the elder', () => {
  const order = async (q: Query, parent: string) =>
    (await q<{ child_id: string; birth_order: number | null }>('select child_id, birth_order from sibling_order() where parent_id = $1 order by birth_order nulls last, child_id', [db.person(parent)])).map(
      (r) => `${db.nameOf(r.child_id)}:${r.birth_order}`,
    );
  const setOrder = (q: Query, parent: string, children: string[]) => call(q, 'set_sibling_order', { parent_id: db.person(parent), children: children.map((c) => db.person(c)) });
  const refusedOrder = (q: Query, parent: string, children: string[]) => refusedCall(q, 'set_sibling_order', { parent_id: db.person(parent), children });

  it('cannot be used to find a hidden date of birth by moving another date about', async () => {
    const tree = structuredClone(db.data);
    tree.people.find((p) => p.id === 'aditi')!.visibility = { contact: 'me', personal: 'me', birthday: 'me' };
    await db.sandbox(async () => {
      await db.setLevels(tree);
      // Arjun cannot see his sister's year or birthday. He is the elder: born 1995, she 1999.
      await db.as(db.user('arjun'), async (q) => {
        expect(await reads(q, 'personal', 'aditi')).toBe(false);
        expect(await reads(q, 'birthday', 'aditi')).toBe(false);
        const before = await order(q, 'suresh');
        expect(before).toEqual(['arjun:1', 'aditi:2']);
        // Before, he could set his own year to 1997, 1998, 1999, 2000 and watch for the moment the order flips.
        for (const year of [1900, 1997, 1998, 1999, 2000, 2026]) {
          expect((await q('update person_personal set birth_year = $2 where person_id = $1 returning 1', [db.person('arjun'), year])).length).toBe(1);
          for (const [month, day] of [[1, 1], [12, 20], [12, 31]]) {
            await q('update person_birthday set birth_month = $2, birth_day = $3 where person_id = $1', [db.person('arjun'), month, day]);
            expect(await order(q, 'suresh'), `${year}-${month}-${day}`).toEqual(before);
            expect(await order(q, 'meena')).toEqual(before);
          }
        }
      });
      // An admin could add a made-up child with a chosen year and move that instead. The new child has no place at all.
      await db.admin('delete from person_claims where person_id = any ($1::uuid[])', [[db.person('suresh'), db.person('arjun')]]);
      await db.as(db.user('mahesh'), async (q) => {
        expect(await reads(q, 'personal', 'aditi')).toBe(false);
        expect((await refusedCall(q, 'add_relative', { base_id: db.person('suresh'), kind: 'child', given: 'Probe', deceased: true, birth_year: 1998 })).code).toBe(DENIED);
      });
      await db.admin('delete from person_claims where person_id = $1', [db.person('aditi')]);
      await db.as(db.user('mahesh'), async (q) => {
        const probe = String((await call(q, 'add_relative', { base_id: db.person('suresh'), kind: 'child', given: 'Probe', deceased: true, birth_year: 1998 }))[0].result);
        const withProbe = await q<{ child_id: string; birth_order: number | null }>('select child_id, birth_order from sibling_order() where parent_id = $1', [db.person('suresh')]);
        expect(withProbe.find((r) => r.child_id === probe)?.birth_order).toBe(null);
        for (const year of [1990, 1996, 1999, 2005]) {
          expect((await q('update person_personal set birth_year = $2 where person_id = $1 returning 1', [probe, year])).length).toBe(1);
          const now = await q<{ child_id: string; birth_order: number | null }>('select child_id, birth_order from sibling_order() where parent_id = $1', [db.person('suresh')]);
          expect(now.find((r) => r.child_id === probe)?.birth_order).toBe(null);
          expect(now.filter((r) => r.child_id !== probe).map((r) => `${db.nameOf(r.child_id)}:${r.birth_order}`).sort()).toEqual(['aditi:2', 'arjun:1']);
        }
      });
    });
  });

  it('is set by the parent or by one of the children, and then shows to everyone who can see the cards', async () => {
    await db.as(db.user('suresh'), async (q) => {
      expect(await order(q, 'suresh')).toEqual(['arjun:1', 'aditi:2']);
      await setOrder(q, 'suresh', ['aditi', 'arjun']);
      expect(await order(q, 'suresh')).toEqual(['aditi:1', 'arjun:2']);
      // Their mother's list is hers to set; the father's change does not touch it.
      expect(await order(q, 'meena')).toEqual(['arjun:1', 'aditi:2']);
      // The linked family and the rest of his own see the same.
      expect(await db.as(db.user('prakash'), (q2) => order(q2, 'suresh'))).toEqual(['aditi:1', 'arjun:2']);
      expect(await db.as(db.user('rohit'), (q2) => order(q2, 'suresh'))).toEqual(['aditi:1', 'arjun:2']);
    });
    // Ramprasad has passed away; any of his five children can say in which order they were born.
    await db.as(db.user('rekha'), async (q) => {
      expect(await order(q, 'ramprasad')).toEqual(['mahesh:1', 'sudha:2', 'rekha:3', 'suresh:4', 'dinesh:5']);
      await setOrder(q, 'ramprasad', ['sudha', 'mahesh', 'rekha', 'suresh', 'dinesh']);
      expect(await order(q, 'ramprasad')).toEqual(['sudha:1', 'mahesh:2', 'rekha:3', 'suresh:4', 'dinesh:5']);
    });
  });

  it('reads the list first to last whatever shape it is sent in, and never answers with a stored row', async () => {
    await db.as(db.user('suresh'), async (q) => {
      const [arjun, aditi] = [db.person('arjun'), db.person('aditi')];
      // An array that starts counting at -1 instead of 1 once made the function trip over an empty slot
      // and print the stored places in the error.
      await q(`select public.set_sibling_order(parent_id => $1, children => $2::uuid[])`, [db.person('suresh'), `[-1:0]={${aditi},${arjun}}`]);
      expect(await order(q, 'suresh')).toEqual(['aditi:1', 'arjun:2']);
      await q(`select public.set_sibling_order(parent_id => $1, children => $2::uuid[])`, [db.person('suresh'), `[5:6]={${arjun},${aditi}}`]);
      expect(await order(q, 'suresh')).toEqual(['arjun:1', 'aditi:2']);
      // A table of two rows is read row by row.
      await q(`select public.set_sibling_order(parent_id => $1, children => $2::uuid[])`, [db.person('suresh'), `{{${aditi}},{${arjun}}}`]);
      expect(await order(q, 'suresh')).toEqual(['aditi:1', 'arjun:2']);
      for (const list of [`[-1:0]={${aditi},${aditi}}`, `[0:2]={${aditi},${arjun},${arjun}}`, `{{${aditi},${arjun}},{${arjun},${aditi}}}`, `[-3:-3]={${aditi}}`]) {
        const error = await db.refused(q, `select public.set_sibling_order(parent_id => $1, children => $2::uuid[])`, [db.person('suresh'), list]);
        expect(error.code, list).toBe(BAD_REQUEST);
        expect(error.message, list).toBe("List each of this person's children once, eldest first.");
      }
    });
  });

  it('gives a newly added child a place only once someone sets one', async () => {
    await db.as(db.user('megha'), async (q) => {
      const me = db.person('megha');
      const first = String((await call(q, 'add_relative', { base_id: me, kind: 'child', given: 'First', birth_year: 2025 }))[0].result);
      const second = String((await call(q, 'add_relative', { base_id: me, kind: 'child', given: 'Second', birth_year: 2020 }))[0].result);
      const read = async () => (await q<{ child_id: string; birth_order: number | null }>('select child_id, birth_order from sibling_order() where parent_id = $1', [me])).map((r) => `${r.child_id === first ? 'first' : 'second'}:${r.birth_order}`).sort();
      expect(await read()).toEqual(['first:null', 'second:null']);
      await call(q, 'set_sibling_order', { parent_id: me, children: [second, first] });
      expect(await read()).toEqual(['first:2', 'second:1']);
      await call(q, 'set_sibling_order', { parent_id: me, children: [first, second] });
      expect(await read()).toEqual(['first:1', 'second:2']);
    });
  });

  it('is refused to everyone but the parent and the children, admins included, and needs each child exactly once', async () => {
    const answers = new Set<string>();
    // Mahesh and Arjun look after the family, Ishita married into it, Prakash looks after another.
    for (const [attacker, parent, children] of [
      ['mahesh', 'suresh', ['aditi', 'arjun']],
      ['arjun', 'dinesh', ['priya', 'rohit']],
      ['ishita', 'suresh', ['aditi', 'arjun']],
      ['prakash', 'suresh', ['aditi', 'arjun']],
      ['v_om', 'suresh', ['aditi', 'arjun']],
    ] as const) {
      await db.as(db.user(attacker), async (q) => {
        const error = await refusedOrder(q, parent, children.map((c) => db.person(c)));
        expect(error.code, attacker).toBe(DENIED);
        answers.add(error.message);
        answers.add((await refusedCall(q, 'set_sibling_order', { parent_id: NOBODY, children: [] })).message);
        answers.add((await refusedCall(q, 'set_sibling_order', { parent_id: db.person(parent), children: null })).message);
      });
    }
    await db.as(NO_CLAIM_USER, async (q) => answers.add((await refusedOrder(q, 'suresh', [db.person('aditi'), db.person('arjun')])).message));
    expect([...answers]).toEqual(['You are not allowed to do this.']);

    await db.as(db.user('suresh'), async (q) => {
      const bad = [
        [db.person('arjun')],
        [db.person('arjun'), db.person('arjun')],
        [db.person('arjun'), db.person('aditi'), db.person('kabir')],
        [db.person('arjun'), db.person('v_om')],
        [db.person('arjun'), NOBODY],
        [db.person('arjun'), null],
        null,
      ];
      const messages = new Set<string>();
      for (const children of bad) {
        const error = await refusedCall(q, 'set_sibling_order', { parent_id: db.person('suresh'), children });
        expect(error.code, JSON.stringify(children)).toBe(BAD_REQUEST);
        messages.add(error.message);
      }
      expect(messages.size).toBe(1);
      expect(await order(q, 'suresh')).toEqual(['arjun:1', 'aditi:2']);
    });
  });

  it('turns away a list longer than any family before it does anything else', async () => {
    await db.as(db.user('suresh'), async (q) => {
      const many = Array.from({ length: 1001 }, () => db.person('arjun'));
      const error = await refusedCall(q, 'set_sibling_order', { parent_id: db.person('suresh'), children: many });
      expect([error.code, error.message]).toEqual([BAD_REQUEST, "List each of this person's children once, eldest first."]);
    });
  });

  it('never gives two children the same number, even if the stored places are equal', async () => {
    await db.sandbox(async () => {
      await db.admin('update sibling_places set place = 1 where parent_id = $1', [db.person('ramprasad')]);
      const got = await db.as(db.user('priya'), (q) => q<{ birth_order: number }>('select birth_order from sibling_order() where parent_id = $1 order by 1', [db.person('ramprasad')]));
      expect(got.map((r) => r.birth_order)).toEqual([1, 2, 3, 4, 5]);
    });
  });

  it('lets someone a held profile is waiting for set the order of the siblings they can see', async () => {
    await db.sandbox(async () => {
      // A new child of Suresh is on hold for Aditi: she is not shown it, and it keeps the place it has.
      const [held] = await db.admin<{ id: string }>('insert into people default values returning id');
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [held.id, db.person('suresh')]);
      await db.admin('insert into sibling_places (child_id, parent_id, place) values ($1, $2, 9)', [held.id, db.person('suresh')]);
      await db.admin('insert into claim_holds (person_id, waits_for) values ($1, $2)', [held.id, [db.person('aditi')]]);
      await db.as(db.user('aditi'), async (q) => {
        expect(await q('select 1 from people where id = $1', [held.id])).toEqual([]);
        expect(await order(q, 'suresh')).toEqual(['arjun:1', 'aditi:2']);
        await setOrder(q, 'suresh', ['aditi', 'arjun']);
        expect(await order(q, 'suresh')).toEqual(['aditi:1', 'arjun:2']);
        // Naming the held profile is answered like naming someone who does not exist.
        const withHeld = await refusedCall(q, 'set_sibling_order', { parent_id: db.person('suresh'), children: [db.person('aditi'), db.person('arjun'), held.id] });
        const withNobody = await refusedCall(q, 'set_sibling_order', { parent_id: db.person('suresh'), children: [db.person('aditi'), db.person('arjun'), NOBODY] });
        expect([withHeld.code, withHeld.message]).toEqual([withNobody.code, withNobody.message]);
      });
      expect((await db.admin('select place from sibling_places where child_id = $1', [held.id]))[0].place).toBe(9);
      // With the held child in between, her change keeps every place different.
      await db.admin('update sibling_places set place = 2 where child_id = $1', [held.id]);
      await db.admin('update sibling_places set place = 3 where child_id = $1 and parent_id = $2', [db.person('arjun'), db.person('suresh')]);
      await db.admin('update sibling_places set place = 1 where child_id = $1 and parent_id = $2', [db.person('aditi'), db.person('suresh')]);
      await db.as(db.user('aditi'), (q) => setOrder(q, 'suresh', ['arjun', 'aditi']));
      const places = await db.admin<{ place: number }>('select place from sibling_places where parent_id = $1 order by place', [db.person('suresh')]);
      expect(places.map((r) => r.place)).toEqual([1, 2, 3]);
      expect((await db.admin('select place from sibling_places where child_id = $1', [held.id]))[0].place).toBe(2);
      // Her brother is not waited for: he sees all three and must name all three.
      await db.as(db.user('arjun'), async (q) => {
        expect((await q('select 1 from people where id = $1', [held.id])).length).toBe(1);
        expect((await refusedOrder(q, 'suresh', [db.person('arjun'), db.person('aditi')])).code).toBe(BAD_REQUEST);
      });
    });
  });

  it('answers an admin the same whether or not the parent has a child the admin cannot see', async () => {
    await db.sandbox(async () => {
      // A child of Mahesh who is in no family space: his father sees them, the admin of his family does not.
      const [hidden] = await db.admin<{ id: string }>('insert into people default values returning id');
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [hidden.id, db.person('mahesh')]);
      await db.admin('insert into sibling_places (child_id, parent_id, place) values ($1, $2, 7)', [hidden.id, db.person('mahesh')]);
      await db.as(db.user('arjun'), async (q) => {
        expect(await order(q, 'mahesh')).toEqual(['rajesh:1', 'neha:2']);
        const withHidden = await refusedOrder(q, 'mahesh', [db.person('neha'), db.person('rajesh')]);
        const without = await refusedOrder(q, 'dinesh', [db.person('priya'), db.person('rohit')]);
        expect([withHidden.code, withHidden.message]).toEqual([without.code, without.message]);
        expect(withHidden.code).toBe(DENIED);
      });
      // The father sees all three and sets the order of all three.
      await db.as(db.user('mahesh'), async (q) => {
        expect((await refusedOrder(q, 'mahesh', [db.person('neha'), db.person('rajesh')])).code).toBe(BAD_REQUEST);
        await call(q, 'set_sibling_order', { parent_id: db.person('mahesh'), children: [db.person('neha'), hidden.id, db.person('rajesh')] });
        expect(await q('select birth_order from sibling_order() where child_id = $1', [hidden.id])).toEqual([{ birth_order: 2 }]);
      });
    });
  });
});

describe('a relative the caller cannot see', () => {
  it('is not given away when someone adds a child next to them; the new profile is put on hold instead', async () => {
    await db.sandbox(async () => {
      // Two profiles with no account in the Sharma family. One has a son with an account whom the Sharmas cannot see.
      const [plain] = await db.admin<{ id: string }>('insert into people default values returning id');
      const [withSon] = await db.admin<{ id: string }>('insert into people default values returning id');
      for (const row of [plain, withSon]) await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), row.id]);
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('v_om'), withSon.id]);

      await db.as(db.user('arjun'), async (q) => {
        expect(await q('select 1 from parent_links where parent_id = $1', [withSon.id])).toEqual([]);
        // Nothing he can try tells the two apart: not a request that cannot succeed, and not one that does.
        for (const args of [{ kind: 'child', given: '' }, { kind: 'child', given: 'X', birth_month: 13, birth_year: 2000 }, { kind: 'sibling', given: 'X' }, { kind: 'cousin', given: 'X' }]) {
          const a = await refusedCall(q, 'add_relative', { base_id: plain.id, ...args });
          const b = await refusedCall(q, 'add_relative', { base_id: withSon.id, ...args });
          expect([b.code, b.message], JSON.stringify(args)).toEqual([a.code, a.message]);
        }
        for (const kind of ['child', 'partner', 'parent']) {
          const a = await call(q, 'add_relative', { base_id: plain.id, kind, given: 'New' });
          const b = await call(q, 'add_relative', { base_id: withSon.id, kind, given: 'New' });
          expect(String(a[0].result)).toMatch(/^[0-9a-f-]{36}$/);
          expect(String(b[0].result)).toMatch(/^[0-9a-f-]{36}$/);
        }
      });
    });
  });

  it('is not given away through a sibling the caller can see either', async () => {
    await db.sandbox(async () => {
      // Two profiles with no account in the Sharma family, each with one parent Arjun can see and one he cannot.
      // The hidden parent of the first is also the parent of Megha, who has an account and whom Arjun can see.
      const make = async () => (await db.admin<{ id: string }>('insert into people default values returning id'))[0].id;
      const [first, second, seenParent1, seenParent2, hiddenParent1, hiddenParent2] = [await make(), await make(), await make(), await make(), await make(), await make()];
      for (const id of [first, second, seenParent1, seenParent2]) await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), id]);
      for (const [child, parent] of [[first, seenParent1], [first, hiddenParent1], [second, seenParent2], [second, hiddenParent2], [db.person('megha'), hiddenParent1]]) {
        await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [child, parent]);
      }
      await db.as(db.user('arjun'), async (q) => {
        expect((await q('select 1 from parent_links where child_id = any ($1::uuid[])', [[first, second, db.person('megha')]])).length).toBe(2);
        // A request that cannot succeed is answered the same for both, and so is one that can.
        for (const args of [{ given: 'N', birth_year: 0 }, { given: 'N', birth_year: 2000, birth_month: 13 }, { given: 'N', surname: 'a'.repeat(201) }, { given: '' }]) {
          const a = await refusedCall(q, 'add_relative', { base_id: first, kind: 'sibling', ...args });
          const b = await refusedCall(q, 'add_relative', { base_id: second, kind: 'sibling', ...args });
          expect([a.code, a.message], JSON.stringify(args).slice(0, 60)).toEqual([b.code, b.message]);
          expect(a.code).toBe(BAD_REQUEST);
        }
        expect(String((await call(q, 'add_relative', { base_id: second, kind: 'sibling', given: 'N' }))[0].result)).toMatch(/^[0-9a-f-]{36}$/);
        const added = String((await call(q, 'add_relative', { base_id: first, kind: 'sibling', given: 'N' }))[0].result);
        expect(added).toMatch(/^[0-9a-f-]{36}$/);
        // Megha was not asked, so the new profile is on hold for her and she is not shown it.
        expect(await db.as(db.user('megha'), (q2) => q2('select 1 from people where id = $1', [added]))).toEqual([]);
        expect((await q('select 1 from people where id = $1', [added])).length).toBe(1);
      });
    });
  });

  it('cannot be acted for by the people it is waiting for', async () => {
    await db.sandbox(async () => {
      // A small child of Suresh with no account, on hold for Suresh himself.
      const [held] = await db.admin<{ id: string }>('insert into people default values returning id');
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [held.id, db.person('suresh')]);
      await db.admin('update person_personal set birth_year = 2025 where person_id = $1', [held.id]);
      await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), held.id]);
      await db.admin('insert into claim_holds (person_id, waits_for) values ($1, $2)', [held.id, [db.person('suresh')]]);
      await db.as(db.user('suresh'), async (q) => {
        for (const kind of ['parent', 'partner', 'child', 'sibling']) {
          const a = await refusedCall(q, 'add_relative', { base_id: held.id, kind, given: 'X' });
          const b = await refusedCall(q, 'add_relative', { base_id: NOBODY, kind, given: 'X' });
          expect([a.code, a.message], kind).toEqual([b.code, b.message]);
        }
        expect(await q('update person_about set city = $2 where person_id = $1 returning 1', [held.id, 'X'])).toEqual([]);
      });
    });
  });

  it('checks everything the caller typed before looking at anyone else', async () => {
    await db.as(db.user('megha'), async (q) => {
      const me = db.person('megha');
      for (const args of [
        { birth_year: 0 }, { birth_year: 99999 }, { birth_year: 2000, birth_month: 13 }, { birth_year: 2000, birth_month: 2, birth_day: 32 },
        { birth_year: 2000, birth_day: 5 }, { birth_month: 5 }, { surname: 'a'.repeat(201) }, { given: 'a'.repeat(201) },
      ]) {
        for (const kind of ['parent', 'child', 'partner']) {
          const error = await refusedCall(q, 'add_relative', { base_id: me, kind, given: 'X', ...args });
          expect(error.code, `${kind} ${JSON.stringify(args).slice(0, 40)}`).toBe(BAD_REQUEST);
        }
      }
      // Her husband has an account, so naming him as the other parent is refused, but only once the rest is in order.
      expect((await refusedCall(q, 'add_relative', { base_id: me, kind: 'child', given: 'X', other_parent_id: db.person('karan'), birth_year: 0 })).code).toBe(BAD_REQUEST);
      expect((await refusedCall(q, 'add_relative', { base_id: me, kind: 'child', given: 'X', other_parent_id: db.person('karan') })).code).toBe(DENIED);
    });
  });

  it('keeps a profile on hold from being claimed until the hold is lifted', async () => {
    await db.sandbox(async () => {
      const [withSon] = await db.admin<{ id: string }>('insert into people default values returning id');
      await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), withSon.id]);
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('v_om'), withSon.id]);
      await db.admin('insert into auth.users (id) values ($1)', [NOBODY]);
      // Committed inside this sandbox so the owner can look at what the admin's call left behind.
      await db.pg.exec('set local role authenticated');
      await db.pg.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: db.user('arjun'), role: 'authenticated' })]);
      const [{ result: sibling }] = await db.admin<{ result: string }>(`select public.add_relative(base_id => $1, kind => 'child', given => 'New') as result`, [withSon.id]);
      await db.pg.exec('reset role');
      await db.pg.query(`select set_config('request.jwt.claims', '', true)`);

      // The new profile would be a brother or sister of Om, who has an account and was not asked.
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [sibling])).toEqual([{ waits_for: [db.person('v_om')] }]);
      await db.sandbox(async () => {
        await expect(db.admin('insert into person_claims (person_id, user_id) values ($1, $2)', [sibling, NOBODY])).rejects.toThrow(/cannot be claimed until/);
      });

      // Until Om agrees, the new profile is not in his tree: nobody can put a made-up sibling, or their own words, in front of him.
      await db.admin('update person_identity set given = $2 where person_id = $1', [sibling, 'WORDS OF THE ADMIN']);
      const om = await db.as(db.user('v_om'), async (q) => {
        const rows: Row[] = [];
        for (const table of tables.filter((t) => !CLOSED_TABLES.includes(t))) rows.push(...(await q(readSql(table))));
        return JSON.stringify(rows);
      });
      expect(om.includes(sibling)).toBe(false);
      expect(om.includes('WORDS OF THE ADMIN')).toBe(false);
      // The admin who added it sees it as usual.
      expect((await db.as(db.user('arjun'), (q) => q('select given from person_identity where person_id = $1', [sibling]))).length).toBe(1);

      // Once the project owner lifts the hold, Om sees his new sibling and the profile can be claimed.
      await db.admin(`update claim_holds set waits_for = '{}' where person_id = $1`, [sibling]);
      expect((await db.as(db.user('v_om'), (q) => q('select 1 from people where id = $1', [sibling]))).length).toBe(1);
      await db.admin('insert into person_claims (person_id, user_id) values ($1, $2)', [sibling, NOBODY]);
      expect((await db.admin('select 1 from person_claims where person_id = $1', [sibling])).length).toBe(1);
    });
  });

  it('still means a refusal when the caller can see them, as before', async () => {
    await db.sandbox(async () => {
      await db.admin('delete from person_claims where person_id = $1', [db.person('savitri')]);
      await db.as(db.user('arjun'), async (q) => expect((await refusedCall(q, 'add_relative', { base_id: db.person('savitri'), kind: 'child', given: 'Puppet' })).code).toBe(DENIED));
      expect(await db.admin('select 1 from claim_holds')).toEqual([]);
    });
  });

  it('writes the same whether or not a hold is needed: one row for every relative added', async () => {
    await db.sandbox(async () => {
      const [plain] = await db.admin<{ id: string }>('insert into people default values returning id');
      await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), plain.id]);
      await db.pg.exec('set local role authenticated');
      await db.pg.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: db.user('arjun'), role: 'authenticated' })]);
      const [{ result: added }] = await db.admin<{ result: string }>(`select public.add_relative(base_id => $1, kind => 'child', given => 'New') as result`, [plain.id]);
      await db.pg.exec('reset role');
      await db.pg.query(`select set_config('request.jwt.claims', '', true)`);
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [added])).toEqual([{ waits_for: [] }]);
      await db.admin('insert into auth.users (id) values ($1)', [NOBODY]);
      await db.admin('insert into person_claims (person_id, user_id) values ($1, $2)', [added, NOBODY]);
    });
  });

  it('does not give away a family the caller cannot see either', async () => {
    await db.sandbox(async () => {
      // Neel is the father of two small children with no account. One is in a family he has no part in; one is in no family at all.
      await db.admin('delete from person_claims where person_id = $1', [db.person('n_zoya')]);
      const [inNone] = await db.admin<{ id: string }>('insert into people default values returning id');
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [inNone.id, db.person('v_neel')]);
      await db.admin('update person_personal set birth_year = 2024 where person_id = $1', [inNone.id]);
      await db.as(db.user('v_neel'), async (q) => {
        expect(await q('select 1 from family_members where person_id = any ($1::uuid[])', [[inNone.id, db.person('n_zoya')]])).toEqual([]);
        for (const args of [{ kind: 'partner', given: 'X' }, { kind: 'child', given: 'X' }, { kind: 'partner', given: 'X', birth_year: 2000, birth_month: 13 }, { kind: 'child', given: '' }]) {
          const a = await refusedCall(q, 'add_relative', { base_id: inNone.id, ...args });
          const b = await refusedCall(q, 'add_relative', { base_id: db.person('n_zoya'), ...args });
          expect([b.code, b.message], JSON.stringify(args)).toEqual([a.code, a.message]);
        }
      });
    });
  });
});

describe('step-parents', () => {
  it('can be recorded by someone who may act for both the child and the step-parent, and open nothing', async () => {
    await db.sandbox(async () => {
      // Advik is a baby with no account. Arjun, an admin, records himself as his step-father.
      await db.admin('delete from person_claims where person_id = $1', [db.person('advik')]);
      await db.as(db.user('arjun'), async (q) => {
        expect(await reads(q, 'contact', 'advik')).toBe(false);
        await call(q, 'add_step_parent', { child_id: db.person('advik'), step_parent_id: db.person('arjun') });
        expect(await q('select kind from parent_links where child_id = $1 and parent_id = $2', [db.person('advik'), db.person('arjun')])).toEqual([{ kind: 'step' }]);
        expect(await reads(q, 'contact', 'advik')).toBe(false);
        expect(await reads(q, 'personal', 'advik')).toBe(false);
        // Not twice, not the other way round, and not a step-parent who has their own account.
        expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('advik'), step_parent_id: db.person('arjun') })).code).toBe(DENIED);
        expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('arjun'), step_parent_id: db.person('advik') })).code).toBe(DENIED);
        expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('advik'), step_parent_id: db.person('mahesh') })).code).toBe(DENIED);
        expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('advik'), step_parent_id: NOBODY })).code).toBe(DENIED);
      });
    });
  });

  it('cannot be recorded in a circle', async () => {
    await db.sandbox(async () => {
      for (const p of ['advik', 'kabir', 'myra']) await db.admin('delete from person_claims where person_id = $1', [db.person(p)]);
      await db.as(db.user('arjun'), async (q) => {
        await call(q, 'add_step_parent', { child_id: db.person('advik'), step_parent_id: db.person('kabir') });
        await call(q, 'add_step_parent', { child_id: db.person('kabir'), step_parent_id: db.person('myra') });
        expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('myra'), step_parent_id: db.person('advik') })).code).toBe(DENIED);
        // Nor may a grandchild be made the step-parent of a grandparent.
        expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('arjun'), step_parent_id: db.person('advik') })).code).toBe(DENIED);
      });
    });
  });

  it('cannot be given to someone with an account by anyone else', async () => {
    await db.as(db.user('arjun'), async (q) => {
      // Arjun may edit Rohit's profile, but Rohit has an account: nobody makes themselves his step-father.
      expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('rohit'), step_parent_id: db.person('arjun') })).code).toBe(DENIED);
    });
    await db.as(db.user('aditi'), async (q) => {
      expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('advik'), step_parent_id: db.person('aditi') })).code).toBe(DENIED);
      expect((await refusedCall(q, 'add_step_parent', { child_id: db.person('aditi'), step_parent_id: db.person('prakash') })).code).toBe(DENIED);
    });
  });

  it('are refused or allowed the same whether or not someone the caller cannot see stands between the two', async () => {
    await db.sandbox(async () => {
      // Two pairs of profiles with no account in the Sharma family. In the first pair, someone
      // outside every family is the child of one and the parent of the other.
      const make = async () => (await db.admin<{ id: string }>('insert into people default values returning id'))[0].id;
      const [a1, d1, between, a2, d2] = [await make(), await make(), await make(), await make(), await make()];
      for (const id of [a1, d1, a2, d2]) await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), id]);
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2), ($3, $1)', [between, a1, d1]);
      await db.as(db.user('arjun'), async (q) => {
        expect(await q('select 1 from parent_links where child_id = any ($1::uuid[]) or parent_id = any ($1::uuid[])', [[a1, d1, a2, d2]])).toEqual([]);
        await call(q, 'add_step_parent', { child_id: a2, step_parent_id: d2 });
        await call(q, 'add_step_parent', { child_id: a1, step_parent_id: d1 });
        // A circle among people he can see is still refused.
        expect((await refusedCall(q, 'add_step_parent', { child_id: d2, step_parent_id: a2 })).code).toBe(DENIED);
      });
    });
  });

  it('do not count towards the two parents by birth', async () => {
    const count = await db.admin<{ birth: number; step: number }>(
      `select count(*) filter (where kind = 'birth')::int as birth, count(*) filter (where kind = 'step')::int as step from parent_links where child_id = $1`,
      [db.person('k_ria')],
    );
    expect(count).toEqual([{ birth: 2, step: 1 }]);
    await db.sandbox(async () => {
      await expect(db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('k_ria'), db.person('k_zoe')])).rejects.toThrow(/at most two parents by birth/);
    });
  });
});

describe('changing a marriage or partnership', () => {
  const setUnion = (q: Query, a: string, b: string, args: Record<string, unknown>) => call(q, 'set_union', { target_union: db.union(a, b), ...args });
  const refusedSetUnion = (q: Query, a: string, b: string, args: Record<string, unknown>) => refusedCall(q, 'set_union', { target_union: db.union(a, b), ...args });

  it('is refused to everyone while both partners have accounts, and to everyone outside the couple', async () => {
    for (const [attacker, a, b] of [['k_raj', 'k_raj', 'k_gita'], ['k_gita', 'k_raj', 'k_gita'], ['k_anu', 'k_raj', 'k_gita'], ['k_bal', 'k_raj', 'k_sita'], ['arjun', 'mahesh', 'kamla'], ['mahesh', 'prakash', 'sunita'], ['k_raj', 'arjun', 'ishita']] as const) {
      await db.as(db.user(attacker), async (q) => {
        expect((await refusedSetUnion(q, a, b, { new_kind: 'married', new_ended_by: 'divorce' })).code, `${attacker} on ${a} and ${b}`).toBe(DENIED);
        expect((await refusedSetUnion(q, a, b, { new_kind: 'partners' })).code, `${attacker} on ${a} and ${b}`).toBe(DENIED);
      });
    }
    await db.as(db.user('k_raj'), async (q) => expect((await refusedCall(q, 'set_union', { target_union: NOBODY, new_kind: 'married' })).code).toBe(DENIED));
    await db.as(NO_CLAIM_USER, async (q) => expect((await refusedSetUnion(q, 'k_raj', 'k_gita', { new_kind: 'married' })).code).toBe(DENIED));
  });

  it('lets a partner record the end of a marriage to someone without an account, after which the two are no longer close', async () => {
    await db.sandbox(async () => {
      await db.admin('delete from person_claims where person_id = $1', [db.person('k_gita')]);
      await db.as(db.user('k_raj'), async (q) => {
        expect(await reads(q, 'contact', 'k_gita')).toBe(true);
        await setUnion(q, 'k_raj', 'k_gita', { new_kind: 'married', new_married_on: '1997-05', new_ended_by: 'divorce', new_ended_on: '2026' });
        expect(await q('select kind, married_on, ended_by, ended_on from union_details where union_id = $1', [db.union('k_raj', 'k_gita')])).toEqual([
          { kind: 'married', married_on: '1997-05', ended_by: 'divorce', ended_on: '2026' },
        ]);
        expect(await reads(q, 'contact', 'k_gita')).toBe(false);
        // Their son is close to both, so he still reads all of it. His half-sister shares the family space
        // with both: she sees the couple and that it ended, and reads none of its details.
        expect((await db.as(db.user('k_bal'), (q2) => q2('select ended_by from union_details where union_id = $1', [db.union('k_raj', 'k_gita')])))).toEqual([{ ended_by: 'divorce' }]);
        await db.as(db.user('k_anu'), async (q2) => {
          expect((await q2('select 1 from unions where id = $1', [db.union('k_raj', 'k_gita')])).length).toBe(1);
          expect(await q2('select by_death from ended_unions() where union_id = $1', [db.union('k_raj', 'k_gita')])).toEqual([{ by_death: false }]);
          expect(await q2('select 1 from union_details where union_id = $1', [db.union('k_raj', 'k_gita')])).toEqual([]);
        });
        // The linked family no longer sees a couple here at all.
        expect((await db.as(db.user('v_om'), (q2) => q2('select 1 from unions where id = $1', [db.union('k_raj', 'k_gita')]))).length).toBe(0);
        // It cannot be undone from the browser, which would make the two close again.
        expect((await refusedSetUnion(q, 'k_raj', 'k_gita', { new_kind: 'married' })).code).toBe(BAD_REQUEST);
        expect((await refusedSetUnion(q, 'k_raj', 'k_gita', { new_kind: 'married', new_ended_by: 'death' })).code).toBe(BAD_REQUEST);
        expect(await reads(q, 'contact', 'k_gita')).toBe(false);
      });
    });
  });

  it('refuses to bring a parted couple back together, so a former husband cannot reopen his way to private details', async () => {
    await db.sandbox(async () => {
      await db.admin('delete from person_claims where person_id = $1', [db.person('k_sita')]);
      await db.as(db.user('k_raj'), async (q) => {
        expect(await reads(q, 'contact', 'k_sita')).toBe(false);
        expect((await refusedSetUnion(q, 'k_raj', 'k_sita', { new_kind: 'married' })).code).toBe(BAD_REQUEST);
        expect((await refusedSetUnion(q, 'k_raj', 'k_sita', { new_kind: 'married', new_ended_by: 'death' })).code).toBe(BAD_REQUEST);
        // The order and the dates of the ended marriage can still be corrected.
        await setUnion(q, 'k_raj', 'k_sita', { new_kind: 'married', new_married_on: '1989', new_ended_by: 'divorce', new_ended_on: '1996' });
        expect(await reads(q, 'contact', 'k_sita')).toBe(false);
      });
    });
  });

  it('keeps the rule that divorce is for a marriage', async () => {
    await db.sandbox(async () => {
      await db.admin('delete from person_claims where person_id = $1', [db.person('k_sam')]);
      await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('kapoor'), db.person('k_sam')]);
      await db.admin('insert into family_admins (family_id, person_id) values ($1, $2)', [db.family('kapoor'), db.person('k_anu')]);
      await db.as(db.user('k_anu'), async (q) => {
        expect((await refusedSetUnion(q, 'k_anu', 'k_sam', { new_kind: 'partners', new_ended_by: 'divorce' })).code).toBe('23514');
        await setUnion(q, 'k_anu', 'k_sam', { new_kind: 'partners', new_ended_by: 'separation' });
      });
    });
  });
});

describe('starting a family', () => {
  it('gives a new account its own tree and nothing of anyone else', async () => {
    await db.as(NO_CLAIM_USER, async (q) => {
      const me = String((await call(q, 'start_family', { family_name: 'Iyer', given: 'Lakshmi', surname: 'Iyer', gender: 'f' }))[0].result);
      expect(await q('select id from people')).toEqual([{ id: me }]);
      expect(await q('select name, color from families')).toEqual([{ name: 'Iyer', color: 'marigold' }]);
      expect(await q('select person_id from family_admins')).toEqual([{ person_id: me }]);
      expect(await q('select person_id, user_id from person_claims')).toEqual([{ person_id: me, user_id: NO_CLAIM_USER }]);
      expect(await q('select given, surname from person_identity')).toEqual([{ given: 'Lakshmi', surname: 'Iyer' }]);
      expect(await q('select id, gender from people')).toEqual([{ id: me, gender: 'f' }]);
      // Once only.
      expect((await refusedCall(q, 'start_family', { family_name: 'Again', given: 'Lakshmi' })).code).toBe(DENIED);
    });
  });

  it('is refused to an account that already has a profile, and to a guest sign-in', async () => {
    await db.as(db.user('aditi'), async (q) => expect((await refusedCall(q, 'start_family', { family_name: 'Mine', given: 'Aditi' })).code).toBe(DENIED));
    await db.as(NO_CLAIM_USER, async (q) => expect((await refusedCall(q, 'start_family', { family_name: 'Mine', given: 'Guest' })).code).toBe(DENIED), { is_anonymous: true });
  });
});
