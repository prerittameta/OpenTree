/**
 * Removing a person, softly. Whoever added a person, or an admin of one of their
 * families, may remove someone with no account; someone with an account is removed only by
 * themselves. The person is hidden from everyone and nothing is deleted. These tests check
 * that nobody can read the removed person any more, that links stay, and that neither
 * removing nor restoring tells the caller anything about people they cannot see.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { differences, publicRelations, readEverything } from './expected';
import { NO_CLAIM_USER, openDb, type Db, type TestTree } from './harness';
import { BAD_REQUEST, DENIED, NOBODY, call, makeRefused, unclaim, value } from './helpers';

let db: Db;
let tables: string[];
let refusedCall: ReturnType<typeof makeRefused>;

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
  refusedCall = makeRefused(db);
}, 120_000);

const SAME = 'You are not allowed to do this.';
const WATCHERS = ['rohit', 'advik', 'mahesh', 'arjun', 'aditi', 'kamla', 'rajesh', 'v_om', 'k_raj', 'prakash', 'tanvi', 'megha'];

/** The test tree as the app would hold it if these people were not there at all. */
function without(data: TestTree, gone: string[]): TestTree {
  const out = structuredClone(data);
  out.people = out.people.filter((p) => !gone.includes(p.id)).map((p) => ({ ...p, parents: p.parents.filter((x) => !gone.includes(x)) }));
  out.unions = out.unions.filter((u) => !gone.includes(u.a) && !gone.includes(u.b));
  out.steps = out.steps.filter(([c, s]) => !gone.includes(c) && !gone.includes(s));
  out.families = out.families.map((f) => ({ ...f, admins: f.admins.filter((a) => !gone.includes(a)) }));
  return out;
}

const remove = (who: string, person: string) => db.act(db.user(who), (q) => call(q, 'remove_person', { person_id: db.person(person) }));
const restore = (who: string, person: string) => db.act(db.user(who), (q) => call(q, 'restore_person', { person_id: db.person(person) }));
const removedList = (who: string) => db.act(db.user(who), (q) => q<{ profile_id: string; given: string; surname: string }>('select * from my_removed()'));
const isRemoved = async (person: string) => (await db.admin('select 1 from removed_people where person_id = $1', [db.person(person)])).length === 1;

async function seenBy(viewers: string[], needle: string): Promise<string[]> {
  const out: string[] = [];
  for (const v of [...viewers.map((x) => db.user(x)), NO_CLAIM_USER]) {
    const raw = JSON.stringify(await db.act(v, (q) => readEverything(db, q, tables)));
    // Rows show people by their names in the test tree, and new ones by their ids.
    if (raw.includes(`"${needle}"`)) out.push(v);
  }
  return out;
}

describe('removing a person with no account', () => {
  it('hides them from everyone, deletes nothing, and the rest of the tree reads as if they were not there', async () => {
    await db.sandbox(async () => {
      // Sneha is Advik's mother and Rohit's wife. She has no account here.
      await unclaim(db, ['sneha']);
      const counts = async () => (await db.admin<{ n: number }>('select (select count(*) from people)::int + (select count(*) from parent_links)::int + (select count(*) from unions)::int + (select count(*) from person_identity)::int as n'))[0].n;
      const before = await counts();
      expect(await seenBy(WATCHERS, 'sneha')).not.toEqual([]);

      await remove('mahesh', 'sneha');
      expect(await isRemoved('sneha')).toBe(true);
      expect(await counts()).toBe(before);
      expect(await seenBy(WATCHERS, 'sneha')).toEqual([]);
      expect(await seenBy(WATCHERS, 'Sneha')).toEqual([]);

      // Her child keeps the remaining parent, her husband keeps being a husband to no one.
      const links = await db.act(db.user('advik'), (q) => q<{ parent_id: string }>('select parent_id from parent_links where child_id = $1', [db.person('advik')]));
      expect(links.map((r) => db.nameOf(r.parent_id))).toEqual(['rohit']);
      expect(await db.admin('select 1 from parent_links where child_id = $1 and parent_id = $2', [db.person('advik'), db.person('sneha')])).toHaveLength(1);
      expect(await db.act(db.user('rohit'), (q) => q('select 1 from unions where partner_a = $1 or partner_b = $1', [db.person('sneha')]))).toEqual([]);

      // Everything every viewer reads is what the app's rules say about a tree without her.
      const rest = WATCHERS.filter((w) => w !== 'sneha');
      expect(await differences(db, without(db.data, ['sneha']), rest, tables)).toEqual([]);

      // And bringing her back returns everything exactly.
      await restore('mahesh', 'sneha');
      expect(await isRemoved('sneha')).toBe(false);
      expect(await differences(db, db.data, rest, tables)).toEqual([]);
    });
  });

  it('is allowed to whoever added the person, and to an admin of one of their families, and to nobody else', async () => {
    await db.sandbox(async () => {
      // Megha adds a parent to herself: she is no admin, she added them.
      const mum = await db.act(db.user('megha'), (q) => value(q, 'add_relative', { base_id: db.person('megha'), kind: 'parent', given: 'Mum' }));
      const dad = await db.act(db.user('megha'), (q) => value(q, 'add_relative', { base_id: db.person('megha'), kind: 'parent', given: 'Dad' }));
      const nobodyElse = ['karan', 'aditi', 'prakash', 'k_raj'];
      for (const who of nobodyElse) {
        await db.act(db.user(who), async (q) => expect((await refusedCall(q, 'remove_person', { person_id: mum })).code, who).toBe(DENIED));
      }
      await db.act(db.user('megha'), (q) => call(q, 'remove_person', { person_id: mum }));
      // An admin of the family the new person joined may too.
      await db.act(db.user('mahesh'), (q) => call(q, 'remove_person', { person_id: dad }));
      expect((await db.admin('select person_id from removed_people')).map((r) => r.person_id).sort()).toEqual([mum, dad].sort());
      // Gone from everyone, including the ones who added and look after them.
      for (const id of [mum, dad]) expect(await seenBy(['megha', 'mahesh', 'arjun', 'karan'], id)).toEqual([]);
    });
  });

  it('is refused to everyone else the same way: an account that is not theirs, a profile out of sight, one that is not there', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const seen = new Set<string>();
      const tries: [string, string][] = [
        ['aditi', db.person('advik')], // not an admin, not the adder
        ['k_raj', db.person('advik')], // a stranger
        ['prakash', db.person('advik')], // an admin of another family
        ['mahesh', db.person('aditi')], // an admin, but she has an account
        ['mahesh', db.person('arjun')], // another admin, with an account
        ['mahesh', db.person('v_om')], // out of his sight
        ['mahesh', NOBODY], // not there at all
        ['mahesh', db.person('mahesh') === db.person('mahesh') ? db.person('kamla') : ''], // a wife with an account
      ];
      for (const [who, target] of tries) {
        await db.act(db.user(who), async (q) => {
          const e = await refusedCall(q, 'remove_person', { person_id: target });
          expect(e.code, `${who} on ${target}`).toBe(DENIED);
          seen.add(e.message);
        });
      }
      await db.act(NO_CLAIM_USER, async (q) => seen.add((await refusedCall(q, 'remove_person', { person_id: db.person('advik') })).message));
      await db.act(db.user('mahesh'), async (q) => seen.add((await refusedCall(q, 'remove_person', { person_id: db.person('advik') })).message), { is_anonymous: true });
      expect([...seen]).toEqual([SAME]);
      expect(await db.admin('select 1 from removed_people')).toEqual([]);
      // Already removed is just as unseen.
      await remove('mahesh', 'advik');
      await db.act(db.user('mahesh'), async (q) => expect((await refusedCall(q, 'remove_person', { person_id: db.person('advik') })).message).toBe(SAME));
    });
  });

  it('is allowed or refused the same whether or not a hidden relative with an account stands behind the person', async () => {
    await db.sandbox(async () => {
      // Two profiles with no account in the Sharma family. One is the parent of Om, an account the Sharmas cannot see.
      const [plain] = await db.admin<{ id: string }>('insert into people default values returning id');
      const [withSon] = await db.admin<{ id: string }>('insert into people default values returning id');
      for (const row of [plain, withSon]) await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), row.id]);
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('v_om'), withSon.id]);
      // Someone who may not remove either gets the same answer for both.
      await db.act(db.user('aditi'), async (q) => {
        const a = await refusedCall(q, 'remove_person', { person_id: plain.id });
        const b = await refusedCall(q, 'remove_person', { person_id: withSon.id });
        expect([b.code, b.message]).toEqual([a.code, a.message]);
      });
      // An admin may remove both, and nothing in what comes back differs.
      await db.act(db.user('arjun'), async (q) => {
        expect(await call(q, 'remove_person', { person_id: plain.id })).toEqual(await call(q, 'remove_person', { person_id: withSon.id }));
      });
      // Restoring is the same for both, and for someone who may not.
      await db.act(db.user('aditi'), async (q) => {
        const a = await refusedCall(q, 'restore_person', { person_id: plain.id });
        const b = await refusedCall(q, 'restore_person', { person_id: withSon.id });
        const c = await refusedCall(q, 'restore_person', { person_id: NOBODY });
        expect([a.code, a.message]).toEqual([b.code, b.message]);
        expect([a.code, a.message]).toEqual([c.code, c.message]);
      });
      await db.act(db.user('arjun'), async (q) => {
        await call(q, 'restore_person', { person_id: plain.id });
        await call(q, 'restore_person', { person_id: withSon.id });
      });
      expect(await db.admin('select 1 from removed_people')).toEqual([]);
    });
  });

  it('ends a claim that waits for the person, and the invitation cannot be used', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = (await db.act(db.user('rohit'), (q) => call(q, 'create_invitation', { profile_id: db.person('advik') })))[0] as { code: string };
      await db.act(db.user('advik'), (q) => call(q, 'redeem_invitation', { code }));
      expect(await db.act(db.user('advik'), (q) => q('select state from my_claim()'))).toEqual([{ state: 'waiting' }]);
      await remove('mahesh', 'advik');
      expect(await db.act(db.user('advik'), (q) => q('select state from my_claim()'))).toEqual([{ state: 'cancelled' }]);
      // While he is removed, nobody is shown a request about him; once he is back it reads as withdrawn.
      expect(await db.act(db.user('sneha'), (q) => q('select state from my_requests()'))).toEqual([]);
      await restore('mahesh', 'advik');
      expect((await db.act(db.user('sneha'), (q) => q<{ state: string }>('select state from my_requests()'))).map((r) => r.state)).toEqual(['withdrawn']);
      // A used code stays used; a fresh invitation works again after restoring.
      const second = (await db.act(db.user('mahesh'), (q) => call(q, 'create_invitation', { profile_id: db.person('advik') })))[0] as { code: string };
      await remove('mahesh', 'advik');
      await db.act(db.user('advik'), async (q) => {
        expect((await refusedCall(q, 'redeem_invitation', { code: second.code })).message).toBe('This invitation cannot be used.');
        expect((await refusedCall(q, 'preview_invitation', { code: second.code })).message).toBe('This invitation cannot be used.');
      });
    });
  });

  it('cannot take the last admin of a family out of sight, and does not count a removed admin as one', async () => {
    await db.sandbox(async () => {
      // An admin with no account, together with Mahesh, looks after the Sharmas.
      await unclaim(db, ['arjun']);
      await remove('mahesh', 'arjun');
      // Arjun is no longer shown as an admin, and Mahesh is now the last one that can be seen.
      expect((await db.act(db.user('aditi'), (q) => q<{ person_id: string }>('select person_id from family_admins where family_id = $1', [db.family('sharma')]))).map((r) => db.nameOf(r.person_id))).toEqual(['mahesh']);
      await db.act(db.user('mahesh'), async (q) => expect((await refusedCall(q, 'step_down', { family_id: db.family('sharma') })).code).toBe(BAD_REQUEST));
      await db.act(db.user('mahesh'), async (q) => expect((await refusedCall(q, 'remove_person', { person_id: db.person('mahesh') })).code).toBe(BAD_REQUEST));
      expect(await isRemoved('mahesh')).toBe(false);
      // Bringing him back puts him back on the list.
      await restore('mahesh', 'arjun');
      expect((await db.act(db.user('aditi'), (q) => q('select person_id from family_admins where family_id = $1', [db.family('sharma')]))).length).toBe(2);
    });
  });
});

describe('removing yourself', () => {
  it('is allowed to someone with an account; they are gone from everyone and see nothing until they come back', async () => {
    await db.sandbox(async () => {
      const others = ['mahesh', 'arjun', 'rajesh', 'kamla'];
      expect(await seenBy(others, 'aditi')).not.toEqual([]);
      await remove('aditi', 'aditi');
      expect(await seenBy(others, 'aditi')).toEqual([]);

      // She sees nothing, and can do nothing a profile would let her.
      await db.act(db.user('aditi'), async (q) => {
        for (const table of tables.filter((t) => !['person_claims', 'removed_people', 'claim_holds', 'claim_attempts', 'invitations', 'requests', 'sibling_places', 'tree_events'].includes(t))) {
          const sql = ['ended_unions', 'sibling_order'].includes(table) ? `select * from public.${table}()` : `select * from public.${table}`;
          expect(await q(sql), table).toEqual([]);
        }
        expect(await q('select * from my_requests()')).toEqual([]);
        expect((await refusedCall(q, 'add_relative', { base_id: db.person('aditi'), kind: 'child', given: 'X' })).code).toBe(DENIED);
        expect((await refusedCall(q, 'start_family', { family_name: 'Again', given: 'Aditi' })).code).toBe(DENIED);
        expect((await refusedCall(q, 'create_invitation', { profile_id: db.person('aditi') })).code).toBe(DENIED);
        expect((await refusedCall(q, 'remove_person', { person_id: db.person('aditi') })).code).toBe(DENIED);
        expect(await q('select profile_id from my_removed()')).toEqual([{ profile_id: db.person('aditi') }]);
      });

      // Nobody else can bring her back: not an admin, not her parents.
      for (const who of ['mahesh', 'arjun', 'suresh', 'meena']) {
        await db.act(db.user(who), async (q) => expect((await refusedCall(q, 'restore_person', { person_id: db.person('aditi') })).message, who).toBe(SAME));
        expect(await removedList(who)).toEqual([]);
      }
      await restore('aditi', 'aditi');
      expect(await differences(db, db.data, ['aditi', 'mahesh', 'arjun'], tables)).toEqual([]);
    });
  });

  it('is refused for the last admin of a family, who must hand the role on first', async () => {
    await db.sandbox(async () => {
      await db.act(db.user('prakash'), async (q) => expect((await refusedCall(q, 'remove_person', { person_id: db.person('prakash') })).code).toBe(BAD_REQUEST));
      await db.act(db.user('prakash'), (q) => call(q, 'make_admin', { family_id: db.family('mishra'), person_id: db.person('vikram') }));
      await remove('prakash', 'prakash');
      expect(await isRemoved('prakash')).toBe(true);
    });
  });
});

describe('bringing someone back', () => {
  it('is for whoever may remove them, and lists only those', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      await remove('mahesh', 'advik');
      expect(await removedList('mahesh')).toEqual([expect.objectContaining({ profile_id: db.person('advik'), given: 'Advik', surname: 'Sharma' })]);
      expect(await removedList('arjun')).toHaveLength(1);
      for (const who of ['aditi', 'rohit', 'prakash', 'k_raj']) expect(await removedList(who), who).toEqual([]);
      expect(await db.act(NO_CLAIM_USER, (q) => q('select * from my_removed()'))).toEqual([]);
      for (const who of ['aditi', 'rohit', 'prakash', 'k_raj']) {
        await db.act(db.user(who), async (q) => expect((await refusedCall(q, 'restore_person', { person_id: db.person('advik') })).message, who).toBe(SAME));
      }
      // Someone who was never removed is refused like someone who does not exist.
      await db.act(db.user('mahesh'), async (q) => {
        const a = await refusedCall(q, 'restore_person', { person_id: db.person('aditi') });
        const b = await refusedCall(q, 'restore_person', { person_id: NOBODY });
        expect([a.code, a.message]).toEqual([b.code, b.message]);
      });
      await restore('arjun', 'advik');
      expect(await removedList('mahesh')).toEqual([]);
    });
  });

  it('cannot be used to bring back someone with an account, except by themselves', async () => {
    await db.sandbox(async () => {
      await remove('aditi', 'aditi');
      await db.act(db.user('mahesh'), async (q) => expect((await refusedCall(q, 'restore_person', { person_id: db.person('aditi') })).code).toBe(DENIED));
      expect(await isRemoved('aditi')).toBe(true);
    });
  });

  it('is not possible by writing to the table directly', async () => {
    await db.sandbox(async () => {
      for (const user of [db.user('mahesh'), db.user('aditi')]) {
        await db.act(user, async (q) => {
          for (const sql of ['delete from removed_people', 'select * from removed_people', `insert into removed_people (person_id) values ('${db.person('advik')}')`, `update claim_holds set added_by = null`]) {
            expect((await db.refused(q, sql)).code, sql).toBe(DENIED);
          }
        });
      }
    });
  });
});

describe('removal and requests', () => {
  it('never deletes a removed person, even when the request that added them is refused, and shows no request about them', async () => {
    await db.sandbox(async () => {
      const child = await db.act(db.user('megha'), (q) => value(q, 'ask_to_add_relative', { base_id: db.person('megha'), kind: 'child', given: 'Meera', other_parent_id: db.person('karan') }));
      await db.act(db.user('megha'), (q) => call(q, 'remove_person', { person_id: child }));
      expect(await db.act(db.user('karan'), (q) => q('select 1 from my_requests()'))).toEqual([]);
      expect(await db.act(db.user('megha'), (q) => q('select 1 from my_sent_requests()'))).toEqual([]);
      // Karan answers the request all the same: the person is still there, and can be brought back.
      const [row] = await db.admin<{ id: string }>(`select id from requests where about_person = $1`, [child]);
      await db.act(db.user('karan'), (q) => call(q, 'answer_request', { request_id: row.id, accept: false }));
      expect(await db.admin('select 1 from people where id = $1', [child])).toHaveLength(1);
      expect(await db.admin('select 1 from removed_people where person_id = $1', [child])).toHaveLength(1);
    });
  });
});
