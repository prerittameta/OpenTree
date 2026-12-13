/**
 * Asking before linking. A profile put on hold is released only by the account it waits
 * for. Where a new relative would give someone with an account a close relative, or a
 * marriage between two accounts is to change, the other person is asked, and nothing
 * changes for them until they accept.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { publicRelations, readEverything } from './expected';
import { NO_CLAIM_USER, openDb, type Db, type Query } from './harness';
import { BAD_REQUEST, DENIED, NOBODY, call, makeRefused, unclaim, value } from './helpers';

let db: Db;
let tables: string[];
let refusedCall: ReturnType<typeof makeRefused>;

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
  refusedCall = makeRefused(db);
}, 120_000);

type Mine = { request_id: string; kind: string; state: string; relation: string | null; profile_id: string | null; union_id: string | null; asked_by: string | null; detail: Record<string, unknown> | null };
const requestsOf = (who: string) => db.act(db.user(who), (q) => q<Mine>('select * from my_requests()'));
const sentBy = (who: string) =>
  db.act(db.user(who), (q) => q<{ request_id: string; kind: string; state: string; asked_person: string; profile_id: string | null; union_id: string | null }>('select * from my_sent_requests()'));
const answer = (who: string, requestId: string, accept: boolean) => db.act(db.user(who), (q) => call(q, 'answer_request', { request_id: requestId, accept }));
const sees = async (who: string, profile: string, table = 'people', column = 'id') => (await db.act(db.user(who), (q) => q(`select 1 from ${table} where ${column} = $1`, [profile]))).length === 1;
const everything = (who: string) => db.act(db.user(who), (q) => readEverything(db, q, tables));

/** A new sibling of Om, added by Arjun next to someone Arjun cannot see. Om has an account, so it is put on hold for him. */
async function heldForOm(): Promise<string> {
  const [withSon] = await db.admin<{ id: string }>('insert into people default values returning id');
  await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), withSon.id]);
  await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('v_om'), withSon.id]);
  return db.act(db.user('arjun'), (q) => value(q, 'add_relative', { base_id: withSon.id, kind: 'child', given: 'New' }));
}

describe('a profile on hold', () => {
  it('is released only by the account it waits for, who is asked and sees nothing of it first', async () => {
    await db.sandbox(async () => {
      const held = await heldForOm();
      const before = JSON.stringify(await everything('v_om'));
      expect(before.includes(held)).toBe(false);

      // Om is asked, and told how the profile stands to him, not who it is.
      const asked = await requestsOf('v_om');
      expect(asked).toEqual([expect.objectContaining({ kind: 'hold', state: 'open', relation: 'sibling', profile_id: null, asked_by: null, detail: null })]);
      // Arjun, who added it, sees no sign that anyone was asked.
      expect(await sentBy('arjun')).toEqual([]);
      expect(await requestsOf('arjun')).toEqual([]);

      // Nobody else can answer for him: not the one who added it, an admin, a relative, a stranger, a guest.
      for (const who of ['arjun', 'mahesh', 'prakash', 'aditi', 'k_raj']) {
        await db.act(db.user(who), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: asked[0].request_id, accept: true })).code, who).toBe(DENIED));
      }
      await db.act(NO_CLAIM_USER, async (q) => expect((await refusedCall(q, 'answer_request', { request_id: asked[0].request_id, accept: true })).code).toBe(DENIED));
      await db.act(db.user('v_om'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: asked[0].request_id, accept: true })).code).toBe(DENIED), { is_anonymous: true });
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [held])).toEqual([{ waits_for: [db.person('v_om')] }]);
      expect(JSON.stringify(await everything('v_om'))).toBe(before);

      await answer('v_om', asked[0].request_id, true);
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [held])).toEqual([{ waits_for: [] }]);
      expect(await sees('v_om', held)).toBe(true);
      expect(await sees('v_om', held, 'person_identity', 'person_id')).toBe(true);
      expect((await requestsOf('v_om'))[0]).toMatchObject({ state: 'accepted', profile_id: held });
    });
  });

  it('stays hidden from the account that refuses, and cannot be claimed', async () => {
    await db.sandbox(async () => {
      const held = await heldForOm();
      const [asked] = await requestsOf('v_om');
      await answer('v_om', asked.request_id, false);
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [held])).toEqual([{ waits_for: [db.person('v_om')] }]);
      expect(await sees('v_om', held)).toBe(false);
      expect(JSON.stringify(await everything('v_om')).includes(held)).toBe(false);
      expect((await db.refused(db.admin, 'insert into person_claims (person_id, user_id) values ($1, $2)', [held, NO_CLAIM_USER])).message).toMatch(/cannot be claimed until/);
      // The one who added it is not told, and the profile is still there for them.
      expect(await sentBy('arjun')).toEqual([]);
      expect(await sees('arjun', held)).toBe(true);
      // Refusing cannot be changed afterwards.
      await db.act(db.user('v_om'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: asked.request_id, accept: true })).code).toBe(DENIED));
    });
  });

  it('is no longer lifted by anything a browser can do to the list', async () => {
    await db.sandbox(async () => {
      const held = await heldForOm();
      for (const user of [db.user('v_om'), db.user('arjun'), db.user('mahesh')]) {
        await db.act(user, async (q) => {
          for (const sql of [`update claim_holds set waits_for = '{}'`, `delete from claim_holds`, `update requests set state = 'accepted'`, `delete from requests`]) {
            expect((await db.refused(q, sql)).code, sql).toBe(DENIED);
          }
        });
      }
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [held])).toEqual([{ waits_for: [db.person('v_om')] }]);
    });
  });
});

describe('asking to add a relative', () => {
  const askChild = (q: Query, args: Record<string, unknown>) => value(q, 'ask_to_add_relative', args);

  it('asks the other parent when add_relative would have refused, and changes nothing for them until they accept', async () => {
    await db.sandbox(async () => {
      const megha = db.person('megha');
      const karan = db.person('karan');
      // Both have accounts, so adding a child of the two directly is refused, as before.
      await db.act(db.user('megha'), async (q) => expect((await refusedCall(q, 'add_relative', { base_id: megha, kind: 'child', given: 'Meera', other_parent_id: karan })).code).toBe(DENIED));
      expect(await db.admin(`select 1 from person_identity where given = 'Meera'`)).toEqual([]);

      const karanBefore = JSON.stringify(await everything('karan'));
      const child = await db.act(db.user('megha'), (q) => askChild(q, { base_id: megha, kind: 'child', given: 'Meera', surname: 'Shukla', gender: 'f', other_parent_id: karan, birth_year: 2026 }));
      // She sees her child, and that Karan has been asked.
      expect(await sees('megha', child)).toBe(true);
      expect(await sentBy('megha')).toEqual([expect.objectContaining({ kind: 'relative', state: 'open', asked_person: karan, profile_id: child })]);
      // Nothing has changed for him: not a row more of anything.
      expect(JSON.stringify(await everything('karan'))).toBe(karanBefore);
      expect(await sees('karan', child)).toBe(false);
      expect(await db.act(db.user('karan'), (q) => q('select 1 from parent_links where child_id = $1', [child]))).toEqual([]);
      expect(await db.act(db.user('karan'), (q) => q('select 1 from sibling_order() where child_id = $1', [child]))).toEqual([]);
      const [asked] = await requestsOf('karan');
      expect(asked).toMatchObject({ kind: 'relative', state: 'open', relation: 'child', profile_id: null, asked_by: megha });
      // Not even the claim can be made until he has agreed.
      expect((await db.refused(db.admin, 'insert into person_claims (person_id, user_id) values ($1, $2)', [child, NO_CLAIM_USER])).message).toMatch(/cannot be claimed until/);

      await answer('karan', asked.request_id, true);
      expect(await sees('karan', child)).toBe(true);
      expect(await db.act(db.user('karan'), (q) => q('select parent_id from parent_links where child_id = $1 order by parent_id', [child]))).toHaveLength(2);
      expect(await sentBy('megha')).toEqual([expect.objectContaining({ state: 'accepted', profile_id: child })]);
    });
  });

  it('takes back what it added when the other parent refuses, and the person who asked sees that it was refused', async () => {
    await db.sandbox(async () => {
      const megha = db.person('megha');
      const child = await db.act(db.user('megha'), (q) => askChild(q, { base_id: megha, kind: 'child', given: 'Meera', other_parent_id: db.person('karan') }));
      const [asked] = await requestsOf('karan');
      await answer('karan', asked.request_id, false);
      expect(await db.admin('select 1 from people where id = $1', [child])).toEqual([]);
      expect(await db.admin('select 1 from parent_links where child_id = $1', [child])).toEqual([]);
      expect(await sentBy('megha')).toEqual([expect.objectContaining({ state: 'declined', asked_person: db.person('karan'), profile_id: null })]);
      expect(await sees('karan', child)).toBe(false);
      expect((await requestsOf('karan'))[0]).toMatchObject({ state: 'declined' });
    });
  });

  it('can be taken back by the person who asked, the same way', async () => {
    await db.sandbox(async () => {
      const child = await db.act(db.user('megha'), (q) => askChild(q, { base_id: db.person('megha'), kind: 'child', given: 'Meera', other_parent_id: db.person('karan') }));
      const [sent] = await sentBy('megha');
      // Not the one asked, not anyone else, and not a request that does not exist.
      for (const who of ['karan', 'mahesh', 'aditi']) {
        await db.act(db.user(who), async (q) => expect((await refusedCall(q, 'withdraw_request', { request_id: sent.request_id })).code, who).toBe(DENIED));
      }
      await db.act(db.user('megha'), async (q) => expect((await refusedCall(q, 'withdraw_request', { request_id: NOBODY })).code).toBe(DENIED));
      await db.act(db.user('megha'), (q) => call(q, 'withdraw_request', { request_id: sent.request_id }));
      expect(await db.admin('select 1 from people where id = $1', [child])).toEqual([]);
      expect((await requestsOf('karan'))[0]).toMatchObject({ state: 'withdrawn' });
      await db.act(db.user('karan'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: sent.request_id, accept: true })).code).toBe(DENIED));
      await db.act(db.user('megha'), async (q) => expect((await refusedCall(q, 'withdraw_request', { request_id: sent.request_id })).code).toBe(DENIED));
    });
  });

  it('asks every child who would gain a brother or sister, and the profile reaches each only when that child agrees', async () => {
    await db.sandbox(async () => {
      // Rajesh already has Aarav and Anvi, who have accounts: a third child is a new brother or sister to both.
      const rajesh = db.person('rajesh');
      await db.act(db.user('rajesh'), async (q) => expect((await refusedCall(q, 'add_relative', { base_id: rajesh, kind: 'child', given: 'Third' })).code).toBe(DENIED));
      const child = await db.act(db.user('rajesh'), (q) => askChild(q, { base_id: rajesh, kind: 'child', given: 'Third', birth_year: 2026 }));
      expect((await sentBy('rajesh')).map((r) => r.asked_person).sort()).toEqual([db.person('aarav'), db.person('anvi')].sort());
      expect(await sees('aarav', child)).toBe(false);
      expect(await sees('anvi', child)).toBe(false);
      const [forAarav] = await requestsOf('aarav');
      const [forAnvi] = await requestsOf('anvi');
      expect([forAarav.relation, forAnvi.relation]).toEqual(['sibling', 'sibling']);

      await answer('aarav', forAarav.request_id, true);
      expect(await sees('aarav', child)).toBe(true);
      expect(await sees('anvi', child)).toBe(false);
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [child])).toEqual([{ waits_for: [db.person('anvi')] }]);
      // One refusal takes the whole thing back, whoever has agreed.
      await answer('anvi', forAnvi.request_id, false);
      expect(await db.admin('select 1 from people where id = $1', [child])).toEqual([]);
      expect(await sees('aarav', child)).toBe(false);
    });
  });

  it('keeps what else was added to the new profile, and takes back only the links it made', async () => {
    await db.sandbox(async () => {
      const rajesh = db.person('rajesh');
      const child = await db.act(db.user('rajesh'), (q) => askChild(q, { base_id: rajesh, kind: 'child', given: 'Third', birth_year: 2026 }));
      // Rajesh goes on to give the new child a partner of their own.
      await unclaim(db, ['pooja']);
      const partner = await db.act(db.user('rajesh'), (q) => value(q, 'add_relative', { base_id: child, kind: 'partner', given: 'Friend' }));
      const [forAarav] = await requestsOf('aarav');
      await answer('aarav', forAarav.request_id, false);
      expect(await db.admin('select 1 from parent_links where child_id = $1', [child])).toEqual([]);
      expect((await db.admin('select 1 from people where id = $1', [child])).length).toBe(1);
      expect((await db.admin('select 1 from unions where $1 in (partner_a, partner_b)', [partner])).length).toBe(1);
      expect(await db.act(db.user('aarav'), (q) => q('select 1 from parent_links where child_id = $1', [child]))).toEqual([]);
    });
  });

  it('refuses the same way whether or not someone the caller cannot see needs asking, and when nobody needs asking', async () => {
    await db.sandbox(async () => {
      // Two profiles with no account in the Sharma family. One has a son with an account whom the Sharmas cannot see.
      const [plain] = await db.admin<{ id: string }>('insert into people default values returning id');
      const [withSon] = await db.admin<{ id: string }>('insert into people default values returning id');
      for (const row of [plain, withSon]) await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), row.id]);
      await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('v_om'), withSon.id]);
      await db.act(db.user('arjun'), async (q) => {
        for (const args of [
          { kind: 'child', given: 'X' }, { kind: 'partner', given: 'X' }, { kind: 'parent', given: 'X' }, { kind: 'sibling', given: 'X' },
          { kind: 'child', given: '' }, { kind: 'cousin', given: 'X' }, { kind: 'child', given: 'X', birth_month: 13, birth_year: 2000 },
        ]) {
          const a = await refusedCall(q, 'ask_to_add_relative', { base_id: plain.id, ...args });
          const b = await refusedCall(q, 'ask_to_add_relative', { base_id: withSon.id, ...args });
          expect([b.code, b.message], JSON.stringify(args)).toEqual([a.code, a.message]);
        }
        // And for a profile that does not exist or is not his to act for.
        const nobody = await refusedCall(q, 'ask_to_add_relative', { base_id: NOBODY, kind: 'child', given: 'X' });
        const notMine = await refusedCall(q, 'ask_to_add_relative', { base_id: db.person('v_om'), kind: 'child', given: 'X' });
        expect([nobody.code, nobody.message]).toEqual([notMine.code, notMine.message]);
        expect(nobody.code).toBe(DENIED);
      });
      expect(await db.admin(`select 1 from person_identity where given = 'X'`)).toEqual([]);
    });
  });

  it('is refused for a person the caller cannot act for, as add_relative is, and for a request that could never work', async () => {
    await db.act(db.user('aditi'), async (q) => {
      for (const args of [
        { base_id: db.person('mahesh'), kind: 'child', given: 'X' },
        { base_id: db.person('aditi'), kind: 'child', given: 'X', other_parent_id: db.person('karan') },
        { base_id: db.person('aditi'), kind: 'partner', given: 'X' },
        { base_id: db.person('aditi'), kind: 'cousin', given: 'X' },
        { base_id: db.person('aditi'), kind: 'child', given: '  ' },
      ]) {
        expect((await refusedCall(q, 'ask_to_add_relative', args)).code, JSON.stringify(args)).toMatch(/^(42501|22023)$/);
      }
    });
    // Asking is no way round the other rules: a third parent, or a second parent who is no partner.
    await db.act(db.user('megha'), async (q) => {
      expect((await refusedCall(q, 'ask_to_add_relative', { base_id: db.person('megha'), kind: 'child', given: 'X', other_parent_id: db.person('aditi') })).code).toBe(BAD_REQUEST);
      expect((await refusedCall(q, 'ask_to_add_relative', { base_id: db.person('megha'), kind: 'child', given: 'X', other_parent_id: NOBODY })).code).toBe(BAD_REQUEST);
    });
  });
});

describe('asking to change a marriage between two accounts', () => {
  const ask = (q: Query, a: string, b: string, args: Record<string, unknown>) => value(q, 'ask_to_change_union', { target_union: db.union(a, b), ...args });
  const refusedAsk = (q: Query, a: string, b: string, args: Record<string, unknown>) => refusedCall(q, 'ask_to_change_union', { target_union: db.union(a, b), ...args });
  const details = () => db.admin('select kind, married_on, ended_by, ended_on from union_details where union_id = $1', [db.union('k_raj', 'k_gita')]);
  const phoneOf = (who: string, of: string) => db.act(db.user(who), (q) => q('select phone from person_contact where person_id = $1', [db.person(of)]));

  it('asks the other partner, shows them exactly what is proposed, and changes nothing until they accept', async () => {
    await db.sandbox(async () => {
      // set_union is refused while both have accounts.
      await db.act(db.user('k_raj'), async (q) => expect((await refusedCall(q, 'set_union', { target_union: db.union('k_raj', 'k_gita'), new_kind: 'married', new_ended_by: 'divorce' })).code).toBe(DENIED));
      const before = await details();
      const id = await db.act(db.user('k_raj'), (q) => ask(q, 'k_raj', 'k_gita', { new_kind: 'married', new_married_on: '1997-05', new_ended_by: 'divorce', new_ended_on: '2026' }));
      expect(await details()).toEqual(before);
      expect((await phoneOf('k_raj', 'k_gita')).length).toBe(1);

      expect(await sentBy('k_raj')).toEqual([expect.objectContaining({ request_id: id, kind: 'union', state: 'open', asked_person: db.person('k_gita'), union_id: db.union('k_raj', 'k_gita') })]);
      const [asked] = await requestsOf('k_gita');
      expect(asked).toMatchObject({ request_id: id, kind: 'union', relation: 'partner', asked_by: db.person('k_raj'), union_id: db.union('k_raj', 'k_gita') });
      expect(asked.detail).toMatchObject({ new_kind: 'married', new_ended_by: 'divorce', new_ended_on: '2026', new_married_on: '1997-05' });

      // Nobody else can answer: not the one who asked, not their son, not a stranger.
      for (const who of ['k_raj', 'k_bal', 'k_anu', 'mahesh']) {
        await db.act(db.user(who), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: id, accept: true })).code, who).toBe(DENIED));
      }
      expect(await details()).toEqual(before);

      await answer('k_gita', id, true);
      expect(await details()).toEqual([{ kind: 'married', married_on: '1997-05', ended_by: 'divorce', ended_on: '2026' }]);
      // They are no longer close family: the phone number is no longer his to read.
      expect(await phoneOf('k_raj', 'k_gita')).toEqual([]);
      expect(await phoneOf('k_gita', 'k_raj')).toEqual([]);
      expect(await sentBy('k_raj')).toEqual([expect.objectContaining({ state: 'accepted' })]);
    });
  });

  it('leaves the marriage as it was when the other partner declines', async () => {
    await db.sandbox(async () => {
      const before = await details();
      const id = await db.act(db.user('k_raj'), (q) => ask(q, 'k_raj', 'k_gita', { new_kind: 'married', new_ended_by: 'separation' }));
      await answer('k_gita', id, false);
      expect(await details()).toEqual(before);
      expect((await phoneOf('k_raj', 'k_gita')).length).toBe(1);
      expect(await sentBy('k_raj')).toEqual([expect.objectContaining({ state: 'declined' })]);
      await db.act(db.user('k_gita'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: id, accept: true })).code).toBe(DENIED));
    });
  });

  it('is replaced by a newer request from the same partner, and can be withdrawn', async () => {
    await db.sandbox(async () => {
      const first = await db.act(db.user('k_raj'), (q) => ask(q, 'k_raj', 'k_gita', { new_kind: 'married', new_ended_by: 'divorce' }));
      const second = await db.act(db.user('k_raj'), (q) => ask(q, 'k_raj', 'k_gita', { new_kind: 'married', new_married_on: '1997' }));
      expect((await requestsOf('k_gita')).map((r) => [r.request_id, r.state]).sort()).toEqual([[first, 'withdrawn'], [second, 'open']].sort());
      await db.act(db.user('k_gita'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: first, accept: true })).code).toBe(DENIED));
      await db.act(db.user('k_raj'), (q) => call(q, 'withdraw_request', { request_id: second }));
      expect((await requestsOf('k_gita')).every((r) => r.state === 'withdrawn')).toBe(true);
      expect((await details())[0].ended_by).toBe(null);
    });
  });

  it('is refused to anyone who is not one of the two, and the same way for a couple that does not exist', async () => {
    for (const who of ['k_bal', 'k_anu', 'mahesh', 'k_sita']) {
      await db.act(db.user(who), async (q) => {
        const a = await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married', new_ended_by: 'divorce' });
        const b = await refusedCall(q, 'ask_to_change_union', { target_union: NOBODY, new_kind: 'married', new_ended_by: 'divorce' });
        expect([a.code, a.message], who).toEqual([b.code, b.message]);
        expect(a.code).toBe(DENIED);
      });
    }
    await db.act(NO_CLAIM_USER, async (q) => expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married' })).code).toBe(DENIED));
  });

  it('is refused where nobody needs asking, so set_union does it, and where the change is not allowed', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['k_gita']);
      await db.act(db.user('k_raj'), async (q) => {
        expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married' })).code).toBe(BAD_REQUEST);
        await call(q, 'set_union', { target_union: db.union('k_raj', 'k_gita'), new_kind: 'married', new_married_on: '1998' });
      });
    });
    await db.act(db.user('k_raj'), async (q) => {
      // A death cannot be written for someone who has an account; a divorce is for a marriage; dates must be dates; the orders count from one.
      expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married', new_ended_by: 'death' })).code).toBe(BAD_REQUEST);
      expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'partners', new_ended_by: 'divorce' })).code).toBe(BAD_REQUEST);
      expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married', new_ended_on: '2026' })).code).toBe(BAD_REQUEST);
      expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married', new_married_on: 'long ago' })).code).toMatch(/^(22023|23514)$/);
      expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married', new_partner_a_order: 0 })).code).toBe(BAD_REQUEST);
    });
    // A couple that has parted cannot be brought back together by asking either.
    await db.sandbox(async () => {
      await db.admin(`update union_details set ended_by = 'divorce' where union_id = $1`, [db.union('k_raj', 'k_gita')]);
      await db.act(db.user('k_raj'), async (q) => expect((await refusedAsk(q, 'k_raj', 'k_gita', { new_kind: 'married' })).code).toBe(BAD_REQUEST));
    });
  });

  it('is checked again when it is accepted, so a couple that parted meanwhile cannot be brought back together', async () => {
    await db.sandbox(async () => {
      const id = await db.act(db.user('k_raj'), (q) => ask(q, 'k_raj', 'k_gita', { new_kind: 'married', new_married_on: '1997' }));
      await db.admin(`update union_details set ended_by = 'separation' where union_id = $1`, [db.union('k_raj', 'k_gita')]);
      await db.act(db.user('k_gita'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: id, accept: true })).code).toBe(BAD_REQUEST));
      expect((await details())[0].ended_by).toBe('separation');
    });
  });
});
