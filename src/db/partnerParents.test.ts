/**
 * Adding a partner who is also a parent, removed people who stop counting as parents,
 * and the time and place of birth. Each runs against the real migrations, signed in the
 * way the hosted API presents an account.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { asAccount } from '../dev/sqlStore';
import { Refusal } from '../lib/backend';
import { explainAction } from '../lib/family';
import { buildGraph } from '../lib/graph';
import { kinshipFrom, shortLabel } from '../lib/kinship';
import { loadTree, savePerson } from '../lib/remote';
import { graphOf, sees } from './expected';
import { openDb, type Db, type Query } from './harness';
import { BAD_REQUEST, DENIED, NOBODY, call, makeRefused, newUser, value } from './helpers';

let db: Db;
let refusedCall: ReturnType<typeof makeRefused>;

beforeAll(async () => {
  db = await openDb();
  refusedCall = makeRefused(db);
}, 120_000);

const THESE = 'These children cannot be given another parent here.';
const THREE = 'Bringing this person back would give someone three parents by birth.';

/** Nobody but these people has an account. */
const onlyAccounts = (...keep: string[]) => db.admin('delete from person_claims where person_id <> all ($1::uuid[])', [keep.map((k) => db.person(k))]);

const parentsOf = async (q: Query, child: string) => (await q<{ parent_id: string }>(`select parent_id from parent_links where child_id = $1 and kind = 'birth'`, [child])).map((r) => db.nameOf(r.parent_id)).sort();

/** Raj adds Mohan, a son with one parent, and Mohan's son Pota. Returns their ids. */
async function grandfather(q: Query) {
  const raj = db.person('k_raj');
  const mohan = await value(q, 'add_relative', { base_id: raj, kind: 'child', given: 'Mohan', gender: 'm', birth_year: 2019 });
  const pota = await value(q, 'add_relative', { base_id: mohan, kind: 'child', given: 'Pota', gender: 'm', birth_year: 2026 });
  return { raj, mohan, pota };
}

/** What Pota reads on the screen about someone, once Pota has an account. */
async function labelFor(pota: string, other: string, n: number) {
  const user = await newUser(db, n);
  await db.admin('insert into person_claims (person_id, user_id) values ($1, $2)', [pota, user]);
  const tree = (await asAccount(db.pg, user, loadTree))!;
  const k = kinshipFrom(buildGraph(tree), pota).get(other);
  return { hi: shortLabel(k, 'hi'), en: shortLabel(k, 'en') };
}

describe('adding a partner who is also a parent', () => {
  it('makes her the birth parent of the child that is ticked, and the grandchild reads her as दादी', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_raj');
      let pota = '';
      let mohan = '';
      let wife = '';
      await db.act(db.user('k_raj'), async (q) => {
        ({ mohan, pota } = await grandfather(q));
        wife = await value(q, 'add_relative', { base_id: db.person('k_raj'), kind: 'partner', given: 'Rukmini', gender: 'f', parent_of: [mohan] });
        expect(await parentsOf(q, mohan)).toEqual(['k_raj', wife].sort());
        expect((await q('select 1 from unions where $1 in (partner_a, partner_b) and $2 in (partner_a, partner_b)', [wife, db.person('k_raj')])).length).toBe(1);
      });
      expect(await labelFor(pota, wife, 1)).toEqual({ hi: 'दादी / Grandmother', en: 'Dadi / Grandmother' });
    });
  });

  it('records only the marriage when the child is left unticked, and she still reads as दादी', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_raj');
      let pota = '';
      let mohan = '';
      let wife = '';
      await db.act(db.user('k_raj'), async (q) => {
        ({ mohan, pota } = await grandfather(q));
        wife = await value(q, 'add_relative', { base_id: db.person('k_raj'), kind: 'partner', given: 'Rukmini', gender: 'f', parent_of: [] });
        expect(await parentsOf(q, mohan)).toEqual(['k_raj']);
        expect((await q('select 1 from unions where $1 in (partner_a, partner_b)', [wife])).length).toBe(1);
        // Leaving the argument out is the same as an empty list.
        const other = await value(q, 'add_relative', { base_id: db.person('k_raj'), kind: 'partner', given: 'Other', gender: 'f' });
        expect(await parentsOf(q, mohan)).toEqual(['k_raj']);
        expect(other).not.toBe(wife);
      });
      expect(await labelFor(pota, wife, 2)).toEqual({ hi: 'दादी / Grandmother', en: 'Dadi / Grandmother' });
    });
  });

  it('refuses the whole call, in one plain message, when any child cannot be given another parent', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_raj');
      const raj = db.person('k_raj');
      const messages = new Set<string>();
      let mohan = '';
      const count = async () => (await db.admin<{ n: number }>('select count(*)::int as n from people'))[0].n;
      const people = await count();
      await db.act(db.user('k_raj'), async (q) => {
        mohan = await value(q, 'add_relative', { base_id: raj, kind: 'child', given: 'Mohan', gender: 'm', birth_year: 2019 });
        const bad: Record<string, unknown[]> = {
          'a child with two parents': [db.person('k_anu')],
          'a child of someone else': [db.person('k_nia')],
          'someone who is not a child of his': [db.person('k_sita')],
          'himself': [raj],
          'nobody': [NOBODY],
          'a good child and a bad one': [mohan, db.person('k_anu')],
          'a gap in the list': [mohan, null],
        };
        for (const [why, list] of Object.entries(bad)) {
          const error = await refusedCall(q, 'add_relative', { base_id: raj, kind: 'partner', given: 'Wife', gender: 'f', parent_of: list });
          expect(error.code, why).toBe(BAD_REQUEST);
          messages.add(error.message);
        }
        const asked = await refusedCall(q, 'ask_to_add_relative', { base_id: raj, kind: 'partner', given: 'Wife', gender: 'f', parent_of: [db.person('k_anu')] });
        messages.add(asked.message);
        // Nothing but a partner has children named.
        expect((await refusedCall(q, 'add_relative', { base_id: raj, kind: 'child', given: 'X', parent_of: [mohan] })).code).toBe(BAD_REQUEST);
        expect((await refusedCall(q, 'add_relative', { base_id: raj, kind: 'sibling', given: 'X', parent_of: [mohan] })).message).toBe('Children can only be named when adding a partner.');
      });
      expect(await count()).toBe(people + 1);
      expect([...messages]).toEqual([THESE]);
    });
  });

  it('does not let someone else put a parent on a child that is not in their reach', async () => {
    await db.sandbox(async () => {
      // Sam is nobody's relative in the Kapoor family, and cannot act for Raj's household or see Nia.
      await db.act(db.user('k_sam'), async (q) => {
        for (const base of ['k_raj', 'k_dev']) {
          const error = await refusedCall(q, 'add_relative', { base_id: db.person(base), kind: 'partner', given: 'Wife', gender: 'f', parent_of: [db.person('k_nia')] });
          expect(error.code).toBe(DENIED);
        }
      });
      expect((await db.admin('select 1 from parent_links where child_id = $1', [db.person('k_nia')])).length).toBe(1);
    });
  });

  it('puts a child who has an account through the ask path, and takes the links back if they decline', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_dev', 'k_nia');
      const dev = db.person('k_dev');
      const nia = db.person('k_nia');
      const args = { base_id: dev, kind: 'partner', given: 'Rani', gender: 'f', parent_of: [nia] };
      let wife = '';
      await db.act(db.user('k_dev'), async (q) => {
        expect((await refusedCall(q, 'add_relative', args)).code).toBe(DENIED);
        wife = await value(q, 'ask_to_add_relative', args);
        // The links are there at once, but nobody gives Nia a parent behind her back.
        expect(await parentsOf(q, nia)).toEqual(['k_dev', wife].sort());
        expect((await q<{ n: number }>('select count(*)::int as n from my_sent_requests()'))[0].n).toBe(1);
      });
      await db.act(db.user('k_nia'), async (q) => {
        expect(await q('select 1 from people where id = $1', [wife])).toEqual([]);
        expect(await parentsOf(q, nia)).toEqual(['k_dev']);
        const [request] = await q<{ request_id: string; kind: string; state: string; relation: string; profile_id: string | null }>('select * from my_requests()');
        expect(request).toMatchObject({ kind: 'relative', state: 'open', relation: 'parent', profile_id: null });
        await call(q, 'answer_request', { request_id: request.request_id, accept: true });
        expect(await parentsOf(q, nia)).toEqual(['k_dev', wife].sort());
      });
    });

    await db.sandbox(async () => {
      await onlyAccounts('k_dev', 'k_nia');
      const nia = db.person('k_nia');
      let wife = '';
      await db.act(db.user('k_dev'), async (q) => {
        wife = await value(q, 'ask_to_add_relative', { base_id: db.person('k_dev'), kind: 'partner', given: 'Rani', gender: 'f', parent_of: [nia] });
      });
      await db.act(db.user('k_nia'), async (q) => {
        const [request] = await q<{ request_id: string }>('select * from my_requests()');
        await call(q, 'answer_request', { request_id: request.request_id, accept: false });
      });
      expect(await db.admin('select 1 from people where id = $1', [wife])).toEqual([]);
      expect(await db.admin(`select 1 from parent_links where child_id = $1 and parent_id = $2`, [nia, wife])).toEqual([]);
      expect(await db.admin('select 1 from unions where $1 in (partner_a, partner_b)', [wife])).toEqual([]);
      expect((await db.admin('select 1 from parent_links where child_id = $1', [nia])).length).toBe(1);
    });
  });

  it('adds a partner alone to a parent whose child has an account, without asking anyone', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_dev', 'k_nia');
      await db.act(db.user('k_dev'), async (q) => {
        const wife = await value(q, 'add_relative', { base_id: db.person('k_dev'), kind: 'partner', given: 'Rani', gender: 'f', parent_of: [] });
        expect(await parentsOf(q, db.person('k_nia'))).toEqual(['k_dev']);
        expect(wife).toBeTruthy();
      });
    });
  });
});

describe('removed people stop counting as parents', () => {
  const removeAsOwner = (person: string) => db.admin('insert into removed_people (person_id) values ($1)', [db.person(person)]);

  it('lets a new parent be added once one of two has been removed, and not before', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_raj');
      await db.act(db.user('k_raj'), async (q) => {
        // Dev has Raj and Lila. Raj looks after the Kapoor family, so he may add a parent to Dev.
        const dev = db.person('k_dev');
        expect((await refusedCall(q, 'add_relative', { base_id: dev, kind: 'parent', given: 'Third' })).message).toBe('A person can have at most two parents by birth.');
      });
      await removeAsOwner('k_lila');
      await db.act(db.user('k_raj'), async (q) => {
        const dev = db.person('k_dev');
        const third = await value(q, 'add_relative', { base_id: dev, kind: 'parent', given: 'Third', gender: 'f' });
        expect(await parentsOf(q, dev)).toEqual(['k_raj', third].sort());
        // Two live parents again: a fourth is refused.
        expect((await refusedCall(q, 'add_relative', { base_id: dev, kind: 'parent', given: 'Fourth' })).code).toBe(BAD_REQUEST);
      });
      expect((await db.admin('select 1 from parent_links where child_id = $1 and kind = $2', [db.person('k_dev'), 'birth'])).length).toBe(3);
    });
  });

  it('applies to the rule on the table itself, for the owner as well', async () => {
    await db.sandbox(async () => {
      const ria = db.person('k_ria');
      // Ria has Hari and Gita. With Hari removed, a third link is allowed; with nobody removed it is not.
      await removeAsOwner('k_hari');
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [ria, db.person('k_zoe')]);
      await expect(db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [ria, db.person('k_sam')])).rejects.toThrow(/at most two parents by birth/);
    });
  });

  it('lets a new partner be a parent of a child whose other parent was removed', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_raj');
      await removeAsOwner('k_lila');
      await db.act(db.user('k_raj'), async (q) => {
        const wife = await value(q, 'add_relative', { base_id: db.person('k_raj'), kind: 'partner', given: 'Rani', gender: 'f', parent_of: [db.person('k_dev')] });
        expect(await parentsOf(q, db.person('k_dev'))).toEqual(['k_raj', wife].sort());
      });
    });
  });

  it('refuses to bring someone back who would be a third parent, and brings them back once there is room', async () => {
    await db.sandbox(async () => {
      await onlyAccounts('k_raj', 'k_lila');
      await removeAsOwner('k_lila');
      let third = '';
      await db.act(db.user('k_raj'), async (q) => {
        third = await value(q, 'add_relative', { base_id: db.person('k_dev'), kind: 'parent', given: 'Third', gender: 'f' });
      });
      // Lila is removed, so only her own account may restore her. Dev now has Raj and Third.
      await db.act(db.user('k_lila'), async (q) => {
        const error = await refusedCall(q, 'restore_person', { person_id: db.person('k_lila') });
        expect(error).toEqual({ code: BAD_REQUEST, message: THREE });
        expect(explainAction(new Refusal(error.code, error.message), 'restore')).toMatch(/already has two other parents/);
      });
      expect((await db.admin('select 1 from removed_people where person_id = $1', [db.person('k_lila')])).length).toBe(1);
      await db.admin('insert into removed_people (person_id) values ($1)', [third]);
      await db.act(db.user('k_lila'), (q) => call(q, 'restore_person', { person_id: db.person('k_lila') }));
      expect((await db.admin('select 1 from removed_people where person_id = $1', [db.person('k_lila')])).length).toBe(0);
    });
  });

  it('says the same "no" to someone who may not restore, whatever the parents', async () => {
    await db.sandbox(async () => {
      await removeAsOwner('k_lila');
      await db.act(db.user('k_bal'), async (q) => {
        expect((await refusedCall(q, 'restore_person', { person_id: db.person('k_lila') })).message).toBe('You are not allowed to do this.');
      });
    });
  });
});

describe('time and place of birth', () => {
  const setBirth = () => db.admin(`update person_birthday set birth_time = '05:30', birth_place = 'Indore' where person_id = $1`, [db.person('mahesh')]);
  const read = (q: Query, who: string) => q<{ birth_time: string | null; birth_place: string | null; birth_day: number | null }>('select birth_time, birth_place, birth_day from person_birthday where person_id = $1', [db.person(who)]);

  it('is read by those who read the day and month, and by nobody who does not, at every level', async () => {
    await db.sandbox(async () => {
      await setBirth();
      const viewers = ['mahesh', 'rajesh', 'rohit', 'advik', 'arjun', 'prakash', 'v_om', 'g_ravi', 'k_raj'];
      for (const level of ['me', 'close', 'family', 'linked'] as const) {
        await db.admin(`delete from person_visibility where person_id = $1 and field_group = 'birthday'`, [db.person('mahesh')]);
        await db.admin(`insert into person_visibility (person_id, field_group, level) values ($1, 'birthday', $2)`, [db.person('mahesh'), level]);
        for (const viewer of viewers) {
          await db.as(db.user(viewer), async (q) => {
            const rows = await read(q, 'mahesh');
            // The row comes with the day and month, so exactly those who may read the birthday read these.
            const mahesh = { ...db.data.people.find((p) => p.id === 'mahesh')!, visibility: { birthday: level } };
            const may = sees(db.data, graphOf(db.data), viewer, mahesh, 'birthday');
            expect(rows.length, `${viewer} at ${level}`).toBe(may ? 1 : 0);
            if (rows.length) expect(rows[0], `${viewer} at ${level}`).toMatchObject({ birth_time: '05:30:00', birth_place: 'Indore' });
            // Neither is reachable some other way.
            const other = await q(`select birth_time, birth_place from person_birthday where person_id = $1`, [db.person('mahesh')]);
            expect(other.length).toBe(rows.length);
          });
        }
      }
    });
  });

  it('is hidden from the family when the person keeps the birthday to close family, but not from close family', async () => {
    await db.sandbox(async () => {
      await setBirth();
      await db.admin(`insert into person_visibility (person_id, field_group, level) values ($1, 'birthday', 'close')`, [db.person('mahesh')]);
      await db.as(db.user('arjun'), async (q) => expect(await read(q, 'mahesh')).toEqual([]));
      await db.as(db.user('rajesh'), async (q) => expect(await read(q, 'mahesh')).toEqual([expect.objectContaining({ birth_time: '05:30:00', birth_place: 'Indore' })]));
    });
  });

  it('is changed by the person, refused when it is not a time or too long, and by nobody who cannot see it', async () => {
    await db.sandbox(async () => {
      await db.act(db.user('mahesh'), async (q) => {
        expect(await q(`update person_birthday set birth_time = '06:45', birth_place = 'Ujjain' where person_id = $1 returning 1`, [db.person('mahesh')])).toHaveLength(1);
        expect((await db.refused(q, `update person_birthday set birth_time = '25:61' where person_id = $1`, [db.person('mahesh')])).code).toMatch(/^22/);
        expect((await db.refused(q, `update person_birthday set birth_place = $2 where person_id = $1`, [db.person('mahesh'), 'x'.repeat(201)])).code).toBe('23514');
      });
      await db.admin(`insert into person_visibility (person_id, field_group, level) values ($1, 'birthday', 'me')`, [db.person('mahesh')]);
      await db.as(db.user('arjun'), async (q) => {
        expect(await q(`update person_birthday set birth_place = 'Mumbai' where person_id = $1 returning 1`, [db.person('mahesh')])).toEqual([]);
      });
      expect((await db.admin<{ birth_place: string }>('select birth_place from person_birthday where person_id = $1', [db.person('mahesh')]))[0].birth_place).toBe('Ujjain');
    });
  });

  it('is saved and shown by the app, and goes nowhere else', async () => {
    await db.sandbox(async () => {
      await asAccount(db.pg, db.user('mahesh'), async (store) => {
        const before = (await loadTree(store))!.people.find((p) => p.id === db.person('mahesh'))!;
        const problems = await savePerson(store, before, { ...before, birthTime: '5:30', birthPlace: 'Indore' });
        expect(problems).toEqual([]);
        const after = (await loadTree(store))!.people.find((p) => p.id === db.person('mahesh'))!;
        expect(after).toMatchObject({ birthTime: '05:30', birthPlace: 'Indore' });
        expect(await savePerson(store, after, { ...after, birthTime: undefined, birthPlace: undefined })).toEqual([]);
        const cleared = (await loadTree(store))!.people.find((p) => p.id === db.person('mahesh'))!;
        expect(cleared.birthTime).toBeUndefined();
        expect(cleared.birthPlace).toBeUndefined();
      });
    });
  });
});

describe('birth time', () => {
  it('is a time of the day, not 24:00', async () => {
    await db.sandbox(async () => {
      await expect(db.admin(`update person_birthday set birth_time = '24:00' where person_id = $1`, [db.person('mahesh')])).rejects.toThrow();
    });
  });
});
