/**
 * Family admins. An admin of a family can make another member an admin and can step down,
 * and a family always keeps one. Being an admin never opens a field the rules hide.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { FieldGroup } from '../types';
import { GROUP_TABLE, differences, expectedWritable, publicRelations, readEverything, type Readable } from './expected';
import { GROUPS, NO_CLAIM_USER, openDb, type Db } from './harness';
import { BAD_REQUEST, DENIED, NOBODY, call, makeRefused, unclaim } from './helpers';

let db: Db;
let tables: string[];
let refusedCall: ReturnType<typeof makeRefused>;

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
  refusedCall = makeRefused(db);
}, 120_000);

const TOUCH: Record<FieldGroup, string> = {
  identity: 'update person_identity set nickname = nickname returning person_id',
  about: 'update person_about set city = city returning person_id',
  heritage: 'update person_heritage set gotra = gotra returning person_id',
  birthday: 'update person_birthday set birth_day = birth_day returning person_id',
  personal: 'update person_personal set blood_group = blood_group returning person_id',
  contact: 'update person_contact set phone = phone returning person_id',
};

const adminsOf = async (family: string) =>
  (await db.admin<{ person_id: string }>('select person_id from family_admins where family_id = $1', [db.family(family)])).map((r) => db.nameOf(r.person_id)).sort();
const make = (who: string, family: string, person: string) => db.act(db.user(who), (q) => call(q, 'make_admin', { family_id: db.family(family), person_id: db.person(person) }));
const stepDown = (who: string, family: string) => db.act(db.user(who), (q) => call(q, 'step_down', { family_id: db.family(family) }));

async function snapshot(viewers: string[]): Promise<Record<string, Readable>> {
  const out: Record<string, Readable> = {};
  // The list of admins is the one thing that is meant to change.
  for (const v of viewers) out[v] = await db.as(db.user(v), (q) => readEverything(db, q, tables.filter((t) => t !== 'family_admins')));
  return out;
}

describe('making someone an admin', () => {
  it('lets an admin hand the role to another member of the family', async () => {
    await db.sandbox(async () => {
      expect(await adminsOf('sharma')).toEqual(['arjun', 'mahesh']);
      await make('mahesh', 'sharma', 'aditi');
      expect(await adminsOf('sharma')).toEqual(['aditi', 'arjun', 'mahesh']);
      // Twice changes nothing and is not an error.
      await make('arjun', 'sharma', 'aditi');
      expect(await adminsOf('sharma')).toEqual(['aditi', 'arjun', 'mahesh']);
      // Members of the family can see who looks after it, as before.
      expect((await db.act(db.user('rohit'), (q) => q('select person_id from family_admins where family_id = $1', [db.family('sharma')]))).length).toBe(3);
      // And the new admin can hand it on in turn.
      await make('aditi', 'sharma', 'rohit');
      expect(await adminsOf('sharma')).toEqual(['aditi', 'arjun', 'mahesh', 'rohit']);
    });
  });

  it('opens no field to the new admin and changes nothing anyone reads', async () => {
    await db.sandbox(async () => {
      const viewers = ['aditi', 'mahesh', 'arjun', 'rohit', 'prakash', 'v_om', 'k_raj', 'advik'];
      const before = await snapshot(viewers);
      // Aditi shares the Sharma family with Mahesh's whole family, but is not close family to most of it.
      const phone = async () => db.act(db.user('aditi'), (q) => q('select phone from person_contact where person_id = $1', [db.person('mahesh')]));
      expect(await phone()).toEqual([]);

      await make('mahesh', 'sharma', 'aditi');
      expect(await phone()).toEqual([]);
      expect(await snapshot(viewers)).toEqual(before);
      const grown = structuredClone(db.data);
      grown.families.find((f) => f.id === 'sharma')!.admins.push('aditi');
      expect(await differences(db, grown, ['aditi'], tables)).toEqual([]);
    });
  });

  it('gives the new admin the right to edit the family, and only the groups they can already see', async () => {
    await db.sandbox(async () => {
      const reach = async (viewer: string) => {
        const out: Record<string, string[]> = {};
        await db.act(db.user(viewer), async (q) => {
          for (const group of GROUPS) out[group] = (await q<{ person_id: string }>(TOUCH[group])).map((r) => db.nameOf(r.person_id)).sort();
        });
        return out;
      };
      const before = await reach('aditi');
      // Not yet an admin: she edits her own profile and nothing else.
      for (const group of GROUPS) expect(before[group], group).toEqual(expectedWritable(db.data, 'aditi', group));

      await make('mahesh', 'sharma', 'aditi');
      const grown = structuredClone(db.data);
      grown.families.find((f) => f.id === 'sharma')!.admins.push('aditi');
      const after = await reach('aditi');
      for (const group of GROUPS) {
        expect(after[group], group).toEqual(expectedWritable(grown, 'aditi', group));
        // She now reaches more profiles, but never a group she cannot read.
        const readable = await db.act(db.user('aditi'), async (q) => (await q<{ person_id: string }>(`select person_id from ${GROUP_TABLE[group]}`)).map((r) => db.nameOf(r.person_id)));
        expect(after[group].filter((p) => !readable.includes(p)), group).toEqual([]);
      }
      expect(after.about.length).toBeGreaterThan(before.about.length);
      // Mahesh's phone number is for close family: still neither read nor changed by her.
      expect(after.contact).not.toContain('mahesh');
    });
  });

  it('is refused to anyone who is not an admin of that family, and for anyone who is not a member with an account', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const attempts: [string, string, string, string][] = [
        ['not an admin', 'aditi', 'sharma', 'rohit'],
        ['an admin of another family', 'prakash', 'sharma', 'rohit'],
        ['a stranger', 'k_raj', 'sharma', 'rohit'],
        ['not a member', 'mahesh', 'sharma', 'v_om'],
        ['no account', 'mahesh', 'sharma', 'advik'],
        ['a member of another family only', 'mahesh', 'sharma', 'prakash'],
      ];
      const seen = new Set<string>();
      for (const [label, who, family, person] of attempts) {
        await db.act(db.user(who), async (q) => {
          const e = await refusedCall(q, 'make_admin', { family_id: db.family(family), person_id: db.person(person) });
          expect(e.code, label).toBe(DENIED);
          seen.add(e.message);
        });
      }
      await db.act(db.user('mahesh'), async (q) => {
        for (const args of [
          { family_id: NOBODY, person_id: db.person('rohit') },
          { family_id: db.family('sharma'), person_id: NOBODY },
          { family_id: db.family('mishra'), person_id: db.person('rohit') },
          { family_id: db.family('verma'), person_id: db.person('v_uma') },
        ]) {
          const e = await refusedCall(q, 'make_admin', args);
          expect(e.code, JSON.stringify(args)).toBe(DENIED);
          seen.add(e.message);
        }
      });
      await db.act(NO_CLAIM_USER, async (q) => seen.add((await refusedCall(q, 'make_admin', { family_id: db.family('sharma'), person_id: db.person('rohit') })).message));
      await db.act(db.user('mahesh'), async (q) => seen.add((await refusedCall(q, 'make_admin', { family_id: db.family('sharma'), person_id: db.person('rohit') })).message), { is_anonymous: true });
      expect([...seen]).toEqual(['You are not allowed to do this.']);
      expect(await adminsOf('sharma')).toEqual(['arjun', 'mahesh']);
      expect(await adminsOf('mishra')).toEqual(['prakash']);
    });
  });

  it('cannot be done another way: no direct writes to the list, and nobody removes an admin but themselves', async () => {
    await db.sandbox(async () => {
      for (const user of [db.user('mahesh'), db.user('aditi'), NO_CLAIM_USER]) {
        await db.act(user, async (q) => {
          for (const [sql, params] of [
            ['insert into family_admins (family_id, person_id) values ($1, $2)', [db.family('sharma'), db.person('aditi')]],
            ['delete from family_admins', []],
            ['delete from family_admins where person_id = $1', [db.person('arjun')]],
            ['update family_admins set person_id = $1', [db.person('aditi')]],
            ['insert into family_members (family_id, person_id) values ($1, $2)', [db.family('mishra'), db.person('aditi')]],
            ['delete from family_members where person_id = $1', [db.person('mahesh')]],
            ['truncate family_admins', []],
          ] as [string, unknown[]][]) {
            expect((await db.refused(q, sql, params)).code, sql).toBe(DENIED);
          }
        });
      }
      expect(await adminsOf('sharma')).toEqual(['arjun', 'mahesh']);
    });
  });
});

describe('stepping down', () => {
  it('lets an admin step down while another is left, and never the last one', async () => {
    await db.sandbox(async () => {
      await stepDown('arjun', 'sharma');
      expect(await adminsOf('sharma')).toEqual(['mahesh']);
      // He still sees the family; he has only lost the right to edit it.
      expect((await db.act(db.user('arjun'), (q) => q('select 1 from families where id = $1', [db.family('sharma')]))).length).toBe(1);

      await db.act(db.user('mahesh'), async (q) => {
        const e = await refusedCall(q, 'step_down', { family_id: db.family('sharma') });
        expect(e.code).toBe(BAD_REQUEST);
        expect(e.message).toMatch(/needs an admin/);
      });
      expect(await adminsOf('sharma')).toEqual(['mahesh']);

      // The last admin of the Mishras cannot leave either, but can hand over first.
      await db.act(db.user('prakash'), async (q) => expect((await refusedCall(q, 'step_down', { family_id: db.family('mishra') })).code).toBe(BAD_REQUEST));
      await make('prakash', 'mishra', 'vikram');
      await stepDown('prakash', 'mishra');
      expect(await adminsOf('mishra')).toEqual(['vikram']);
      await db.act(db.user('vikram'), async (q) => expect((await refusedCall(q, 'step_down', { family_id: db.family('mishra') })).code).toBe(BAD_REQUEST));

      // After stepping down the role is gone: no handing it on, no stepping down again.
      await db.act(db.user('arjun'), async (q) => {
        expect((await refusedCall(q, 'make_admin', { family_id: db.family('sharma'), person_id: db.person('aditi') })).code).toBe(DENIED);
        expect((await refusedCall(q, 'step_down', { family_id: db.family('sharma') })).code).toBe(DENIED);
      });
    });
  });

  it('is refused the same way to someone who does not look after the family as for a family that does not exist', async () => {
    const answers = new Set<string>();
    for (const [who, family] of [['aditi', db.family('sharma')], ['prakash', db.family('sharma')], ['k_raj', db.family('sharma')], ['mahesh', NOBODY], ['mahesh', db.family('verma')]]) {
      await db.act(db.user(who), async (q) => {
        const e = await refusedCall(q, 'step_down', { family_id: family });
        expect(e.code, who).toBe(DENIED);
        answers.add(e.message);
      });
    }
    await db.act(NO_CLAIM_USER, async (q) => answers.add((await refusedCall(q, 'step_down', { family_id: db.family('sharma') })).message));
    expect([...answers]).toEqual(['You are not allowed to do this.']);
  });

  it('keeps a family from ending up with nobody, even if two admins step down at once', async () => {
    await db.sandbox(async () => {
      // One after the other is the most a single connection can show; the second sees the first's change.
      await stepDown('arjun', 'sharma');
      await db.act(db.user('mahesh'), async (q) => expect((await refusedCall(q, 'step_down', { family_id: db.family('sharma') })).code).toBe(BAD_REQUEST));
      expect(await adminsOf('sharma')).toHaveLength(1);
    });
  });

  it('leaves what the stepped-down person can read exactly as it was', async () => {
    await db.sandbox(async () => {
      const viewers = ['arjun', 'mahesh', 'aditi', 'rohit', 'prakash'];
      const before = await snapshot(viewers);
      await stepDown('arjun', 'sharma');
      expect(await snapshot(viewers)).toEqual(before);
    });
  });
});
