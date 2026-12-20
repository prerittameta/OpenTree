/**
 * Invitations and claiming a profile. An invitation is a code that works once; whoever
 * redeems it claims the profile, once every close relative who already has an account
 * has agreed. These tests try every way of using one that should not work, and check
 * that nobody gains sight of anything they should not along the way.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { differences, publicRelations, readEverything, type Readable } from './expected';
import { CLOSED_TABLES, NO_CLAIM_USER, openDb, type Db } from './harness';
import { DENIED, NOBODY, call, makeRefused, newUser, unclaim, value } from './helpers';

let db: Db;
let tables: string[];
let refusedCall: ReturnType<typeof makeRefused>;

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
  refusedCall = makeRefused(db);
}, 120_000);

const CODE = /^[0-9a-f]{8}(-[0-9a-f]{8}){3}$/;
const SAME_REFUSAL = 'This invitation cannot be used.';

/** The account of someone in the test tree, to be used by whoever redeems an invitation for them. */
const invite = async (as: string, profile: string) => {
  const rows = await db.act(db.user(as), (q) => call(q, 'create_invitation', { profile_id: db.person(profile) }));
  return rows[0] as { invitation_id: string; code: string; expires_at: string };
};
const redeem = (user: string, code: string) => db.act(user, (q) => call(q, 'redeem_invitation', { code }));
const myClaim = (user: string) => db.act(user, (q) => q('select state, profile_id from my_claim()'));
const requestsOf = (who: string) => db.act(db.user(who), (q) => q<{ request_id: string; kind: string; state: string; relation: string; profile_id: string | null; asked_by: string | null }>('select * from my_requests()'));
const answer = (who: string, requestId: string, accept: boolean) => db.act(db.user(who), (q) => call(q, 'answer_request', { request_id: requestId, accept }));
const claimed = async (profile: string) => (await db.admin('select user_id from person_claims where person_id = $1', [db.person(profile)])).map((r) => r.user_id);

async function snapshot(viewers: string[]): Promise<Record<string, Readable>> {
  const out: Record<string, Readable> = {};
  for (const v of viewers) out[v] = await db.as(db.user(v), (q) => readEverything(db, q, tables));
  return out;
}

describe('making an invitation', () => {
  it('lets whoever may act for a profile with no account make one, shows the code once, and keeps only a hash', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const made = await invite('mahesh', 'advik');
      expect(made.code).toMatch(CODE);
      const [{ days }] = await db.admin<{ days: number }>('select extract(epoch from (expires_at - now())) / 86400 as days from invitations');
      expect(Number(days)).toBeGreaterThan(6.99);
      expect(Number(days)).toBeLessThan(7.01);

      // The table holds a hash, never the code, whichever way it is written.
      const hex = made.code.replace(/-/g, '');
      const [row] = await db.admin<{ hash: string; size: number }>(`select encode(code_hash, 'hex') as hash, length(code_hash) as size from invitations`);
      expect(row.size).toBe(32);
      expect(row.hash.includes(hex)).toBe(false);
      expect(JSON.stringify(await db.admin('select * from invitations')).includes(hex)).toBe(false);

      // The list shows state, and no code.
      const mine = await db.act(db.user('mahesh'), (q) => q('select * from my_invitations()'));
      expect(mine).toHaveLength(1);
      expect(Object.keys(mine[0]).sort()).toEqual(['created_at', 'expires_at', 'invitation_id', 'profile_id', 'state']);
      expect(mine[0]).toMatchObject({ invitation_id: made.invitation_id, profile_id: db.person('advik'), state: 'open' });
      // The other admin of the family may act for the profile too; someone unrelated sees nothing.
      expect(await db.act(db.user('arjun'), (q) => q('select 1 from my_invitations()'))).toHaveLength(1);
      expect(await db.act(db.user('aditi'), (q) => q('select 1 from my_invitations()'))).toEqual([]);
      expect(await db.act(db.user('k_raj'), (q) => q('select 1 from my_invitations()'))).toEqual([]);
      expect(await db.act(NO_CLAIM_USER, (q) => q('select 1 from my_invitations()'))).toEqual([]);
    });
  });

  it('is ended by a newer one for the same profile', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const first = await invite('mahesh', 'advik');
      const second = await invite('arjun', 'advik');
      expect(first.code).not.toBe(second.code);
      const states = await db.act(db.user('mahesh'), (q) => q('select invitation_id, state from my_invitations() order by state'));
      expect(states).toEqual([
        { invitation_id: first.invitation_id, state: 'replaced' },
        { invitation_id: second.invitation_id, state: 'open' },
      ].sort((a, b) => a.state.localeCompare(b.state)));
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'redeem_invitation', { code: first.code })).message).toBe(SAME_REFUSAL));
      expect((await redeem(db.user('advik'), second.code))[0]).toMatchObject({ status: 'claimed' });
    });
  });

  it('is refused the same way for a profile that is not theirs, has an account, is out of sight or does not exist', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const seen: string[] = [];
      const attempt = async (user: string, profile: string, label: string, claims?: Record<string, unknown>) =>
        db.act(
          user,
          async (q) => {
            const e = await refusedCall(q, 'create_invitation', { profile_id: profile });
            seen.push(`${label}: ${e.code} ${e.message}`);
            expect(e.code, label).toBe(DENIED);
            return e.message;
          },
          claims,
        );
      const messages = [
        // An admin, for a profile that has an account, for themselves, for someone in another family, for nobody.
        await attempt(db.user('mahesh'), db.person('aditi'), 'has an account'),
        await attempt(db.user('mahesh'), db.person('mahesh'), 'themselves'),
        await attempt(db.user('mahesh'), db.person('v_om'), 'out of sight'),
        await attempt(db.user('mahesh'), NOBODY, 'does not exist'),
        // Someone who may not edit the profile, even though it has no account.
        await attempt(db.user('aditi'), db.person('advik'), 'not theirs to edit'),
        await attempt(db.user('k_raj'), db.person('advik'), 'a stranger'),
        // An account with no profile.
        await attempt(NO_CLAIM_USER, db.person('advik'), 'no profile'),
        // The guest sign-in of someone who has a profile cannot do it either.
        await attempt(db.user('mahesh'), db.person('advik'), 'guest', { is_anonymous: true }),
      ];
      expect(new Set(messages).size, seen.join('\n')).toBe(1);
      expect(await db.admin('select 1 from invitations')).toEqual([]);
    });
  });

  it('is made whether or not the profile is on hold, so the caller learns nothing about who waits', async () => {
    await db.sandbox(async () => {
      const [plain] = await db.admin<{ id: string }>('insert into people default values returning id');
      const [held] = await db.admin<{ id: string }>('insert into people default values returning id');
      for (const row of [plain, held]) await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), row.id]);
      await db.admin('insert into claim_holds (person_id, waits_for) values ($1, $2)', [held.id, [db.person('v_om')]]);
      await db.act(db.user('arjun'), async (q) => {
        for (const id of [plain.id, held.id]) expect(Object.keys((await call(q, 'create_invitation', { profile_id: id }))[0])).toEqual(['invitation_id', 'code', 'expires_at']);
      });
    });
  });
});

describe('using an invitation', () => {
  it('claims the profile at once when nobody has to be asked, and the new account reads exactly what the app lets that person read', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const others = ['mahesh', 'arjun', 'aditi', 'v_om', 'k_raj'];
      const before = await snapshot(others);
      const { code } = await invite('mahesh', 'advik');

      // Until it is used, the account sees nothing at all.
      expect(await db.act(db.user('advik'), (q) => q('select 1 from people'))).toEqual([]);
      const preview = await db.act(db.user('advik'), (q) => call(q, 'preview_invitation', { code }));
      expect(preview).toEqual([expect.objectContaining({ profile_given: 'Advik', profile_surname: 'Sharma', invited_by_given: 'Mahesh' })]);

      expect(await redeem(db.user('advik'), code)).toEqual([{ status: 'claimed', profile_id: db.person('advik') }]);
      expect(await claimed('advik')).toEqual([db.user('advik')]);
      expect(await myClaim(db.user('advik'))).toEqual([{ state: 'claimed', profile_id: db.person('advik') }]);

      expect(await differences(db, db.data, ['advik'], tables)).toEqual([]);
      // Nobody else reads one row more or less for it.
      expect(await snapshot(others)).toEqual(before);
      // The profile is theirs now: nobody else makes invitations for it.
      await db.act(db.user('mahesh'), async (q) => expect((await refusedCall(q, 'create_invitation', { profile_id: db.person('advik') })).code).toBe(DENIED));
    });
  });

  it('works once: a second use of the same code is refused, by the same account and by another', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const { code } = await invite('mahesh', 'advik');
      const other = await newUser(db, 1);
      expect((await redeem(db.user('advik'), code))[0].status).toBe('claimed');
      for (const user of [db.user('advik'), other, NO_CLAIM_USER]) {
        await db.act(user, async (q) => expect((await refusedCall(q, 'redeem_invitation', { code })).message, user).toBe(SAME_REFUSAL));
      }
      expect(await claimed('advik')).toEqual([db.user('advik')]);
    });
  });

  it('is refused when it has run out, and the refusal is the same as for a wrong code', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const { code, invitation_id } = await invite('mahesh', 'advik');
      await db.admin(`update invitations set expires_at = now() - interval '1 minute' where id = $1`, [invitation_id]);
      expect(await db.act(db.user('mahesh'), (q) => q('select state from my_invitations()'))).toEqual([{ state: 'expired' }]);
      const refusals: string[] = [];
      await db.act(db.user('advik'), async (q) => {
        for (const bad of [code, 'abcd', '', 'not a code at all', '0'.repeat(32), '00000000-00000000-00000000-00000000', code.slice(0, -1) + (code.endsWith('0') ? '1' : '0')]) {
          const e = await refusedCall(q, 'redeem_invitation', { code: bad });
          expect(e.code, bad).toBe(DENIED);
          refusals.push(e.message);
          const p = await refusedCall(q, 'preview_invitation', { code: bad });
          expect([p.code, p.message], bad).toEqual([DENIED, SAME_REFUSAL]);
        }
      });
      expect(new Set(refusals)).toEqual(new Set([SAME_REFUSAL]));
      expect(await claimed('advik')).toEqual([]);
      // A fresh one works.
      const fresh = await invite('mahesh', 'advik');
      expect((await redeem(db.user('advik'), fresh.code))[0].status).toBe('claimed');
    });
  });

  it('is refused to the wrong account: one that has a profile, a guest, the one who made it, one already waiting', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('rohit', 'advik');
      const attempts: [string, string, Record<string, unknown>?][] = [
        ['aditi has a profile', db.user('aditi')],
        ['rohit made it', db.user('rohit')],
        ['mahesh, an admin', db.user('mahesh')],
        ['a guest', NO_CLAIM_USER, { is_anonymous: true }],
      ];
      for (const [label, user, claims] of attempts) {
        await db.act(user, async (q) => expect(await refusedCall(q, 'redeem_invitation', { code }), label).toMatchObject({ code: DENIED, message: SAME_REFUSAL }), claims);
        await db.act(user, async (q) => expect(await refusedCall(q, 'preview_invitation', { code }), label).toMatchObject({ code: DENIED, message: SAME_REFUSAL }), claims);
      }
      expect(await db.admin('select 1 from claim_attempts')).toEqual([]);
      expect(await claimed('advik')).toEqual([]);

      // An account that is already waiting for one profile cannot use a second code.
      await unclaim(db, ['sneha']);
      const first = await invite('mahesh', 'advik');
      const second = await invite('mahesh', 'sneha');
      expect((await redeem(NO_CLAIM_USER, first.code))[0].status).toBe('waiting');
      await db.act(NO_CLAIM_USER, async (q) => expect((await refusedCall(q, 'redeem_invitation', { code: second.code })).message).toBe(SAME_REFUSAL));
      expect(await db.admin('select 1 from claim_attempts')).toHaveLength(1);
    });
  });

  it('is refused when the profile got an account some other way', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const { code } = await invite('mahesh', 'advik');
      await db.admin('insert into person_claims (person_id, user_id) values ($1, $2)', [db.person('advik'), NO_CLAIM_USER]);
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'redeem_invitation', { code })).message).toBe(SAME_REFUSAL));
    });
  });
});

describe('a claim needs every close relative who has an account', () => {
  it('waits for the relatives except the one who made the invitation, and the claimant sees nothing meanwhile', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      // Advik's parents both have accounts. His father makes the invitation.
      const { code } = await invite('rohit', 'advik');
      expect(await redeem(db.user('advik'), code)).toEqual([{ status: 'waiting', profile_id: db.person('advik') }]);
      expect(await myClaim(db.user('advik'))).toEqual([{ state: 'waiting', profile_id: db.person('advik') }]);
      expect(await claimed('advik')).toEqual([]);
      expect(await db.act(db.user('advik'), (q) => q('select 1 from people'))).toEqual([]);

      // Only his mother is asked: the one who made the invitation has agreed by making it.
      expect(await requestsOf('rohit')).toEqual([]);
      const asked = await requestsOf('sneha');
      expect(asked).toEqual([
        expect.objectContaining({ kind: 'claim', state: 'open', relation: 'child', profile_id: db.person('advik'), asked_by: db.person('rohit') }),
      ]);
      // Nobody else is asked, and nobody else can answer for her.
      for (const who of ['mahesh', 'arjun', 'rohit', 'aditi', 'k_raj']) {
        expect(await requestsOf(who)).toEqual([]);
        await db.act(db.user(who), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: asked[0].request_id, accept: true })).code, who).toBe(DENIED));
      }
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: asked[0].request_id, accept: true })).code).toBe(DENIED));

      await answer('sneha', asked[0].request_id, true);
      expect(await claimed('advik')).toEqual([db.user('advik')]);
      expect(await myClaim(db.user('advik'))).toEqual([{ state: 'claimed', profile_id: db.person('advik') }]);
      expect(await differences(db, db.data, ['advik'], tables)).toEqual([]);
      // Answered once only.
      await db.act(db.user('sneha'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: asked[0].request_id, accept: false })).code).toBe(DENIED));
      expect((await requestsOf('sneha'))[0]).toMatchObject({ state: 'accepted' });
    });
  });

  it('needs all of them: one agreeing is not enough, and the account is shut out until the last has agreed', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      // An admin makes the invitation, so both parents are asked.
      const { code } = await invite('mahesh', 'advik');
      expect((await redeem(db.user('advik'), code))[0].status).toBe('waiting');
      const [forRohit] = await requestsOf('rohit');
      const [forSneha] = await requestsOf('sneha');
      expect([forRohit.kind, forSneha.kind]).toEqual(['claim', 'claim']);

      await answer('rohit', forRohit.request_id, true);
      expect(await claimed('advik')).toEqual([]);
      expect((await myClaim(db.user('advik')))[0].state).toBe('waiting');
      // Rohit's phone number is for close family: the account cannot read it, nor anything else.
      expect(await db.act(db.user('advik'), (q) => q('select 1 from people union all select 1 from person_contact'))).toEqual([]);

      await answer('sneha', forSneha.request_id, true);
      expect(await claimed('advik')).toEqual([db.user('advik')]);
    });
  });

  it('ends at the first refusal, for good: the code is used up and nobody else is asked any more', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), code);
      const [forRohit] = await requestsOf('rohit');
      const [forSneha] = await requestsOf('sneha');
      await answer('sneha', forSneha.request_id, false);
      expect(await myClaim(db.user('advik'))).toEqual([{ state: 'declined', profile_id: db.person('advik') }]);
      expect((await requestsOf('rohit'))[0]).toMatchObject({ request_id: forRohit.request_id, state: 'withdrawn' });
      // Rohit can no longer answer, and agreeing would not have helped.
      await db.act(db.user('rohit'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: forRohit.request_id, accept: true })).code).toBe(DENIED));
      expect(await claimed('advik')).toEqual([]);
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'redeem_invitation', { code })).message).toBe(SAME_REFUSAL));
      expect(await db.act(db.user('advik'), (q) => q('select 1 from people'))).toEqual([]);
      // The family can try again with a new code, and the same people are asked again.
      const again = await invite('mahesh', 'advik');
      expect((await redeem(db.user('advik'), again.code))[0].status).toBe('waiting');
      expect((await requestsOf('sneha')).filter((r) => r.state === 'open')).toHaveLength(1);
    });
  });

  it('asks a relative who gets an account while it waits, before the claim goes through', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'sneha']);
      const { code } = await invite('mahesh', 'advik');
      expect((await redeem(db.user('advik'), code))[0].status).toBe('waiting');
      const [forRohit] = await requestsOf('rohit');
      // Sneha, his mother, signs up and claims her profile while the claim waits.
      await db.admin('insert into person_claims (person_id, user_id) values ($1, $2)', [db.person('sneha'), db.user('sneha')]);
      await answer('rohit', forRohit.request_id, true);
      expect(await claimed('advik')).toEqual([]);
      const [forSneha] = await requestsOf('sneha');
      expect(forSneha).toMatchObject({ kind: 'claim', state: 'open' });
      await answer('sneha', forSneha.request_id, true);
      expect(await claimed('advik')).toEqual([db.user('advik')]);
    });
  });

  it('counts brothers and sisters, partners and children as close relatives too', async () => {
    await db.sandbox(async () => {
      // Aarav and Anvi are brother and sister, and children of Rajesh and Pooja.
      await unclaim(db, ['anvi']);
      const { code } = await invite('mahesh', 'anvi');
      expect((await redeem(db.user('anvi'), code))[0].status).toBe('waiting');
      const asked: (readonly [string, Awaited<ReturnType<typeof requestsOf>>])[] = [];
      for (const who of ['rajesh', 'pooja', 'aarav']) asked.push([who, await requestsOf(who)]);
      expect(asked.map(([who, rows]) => [who, rows.map((r) => r.relation)])).toEqual([['rajesh', ['child']], ['pooja', ['child']], ['aarav', ['sibling']]]);
      // Her aunt is only family, not close: not asked.
      expect(await requestsOf('neha')).toEqual([]);
      for (const [who, rows] of asked) await answer(who, rows[0].request_id, true);
      expect(await claimed('anvi')).toEqual([db.user('anvi')]);
    });
    await db.sandbox(async () => {
      // A husband is close family to his wife, a wife to her husband.
      await unclaim(db, ['pooja']);
      const { code } = await invite('mahesh', 'pooja');
      expect((await redeem(db.user('pooja'), code))[0].status).toBe('waiting');
      expect((await requestsOf('rajesh')).map((r) => r.relation)).toEqual(['partner']);
      // Her children are asked too.
      expect((await requestsOf('aarav')).map((r) => r.relation)).toEqual(['parent']);
    });
  });

  it('can be given up by the account that is waiting', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), code);
      const [forSneha] = await requestsOf('sneha');
      await db.act(db.user('advik'), (q) => call(q, 'cancel_claim'));
      expect(await myClaim(db.user('advik'))).toEqual([{ state: 'cancelled', profile_id: db.person('advik') }]);
      expect((await requestsOf('sneha'))[0]).toMatchObject({ state: 'withdrawn' });
      await db.act(db.user('sneha'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: forSneha.request_id, accept: true })).code).toBe(DENIED));
      expect(await claimed('advik')).toEqual([]);
      // Nothing to give up the second time, and nobody else can give up someone's claim.
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'cancel_claim')).code).toBe(DENIED));
      await db.act(db.user('mahesh'), async (q) => expect((await refusedCall(q, 'cancel_claim')).code).toBe(DENIED));
    });
  });

  it('does not let a profile that gets another account in the meantime be claimed twice', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), code);
      const [forSneha] = await requestsOf('sneha');
      // The project owner gives the profile to another account while the first waits.
      await db.admin('insert into person_claims (person_id, user_id) values ($1, $2)', [db.person('advik'), NO_CLAIM_USER]);
      await answer('sneha', forSneha.request_id, true);
      expect(await claimed('advik')).toEqual([NO_CLAIM_USER]);
      expect((await myClaim(db.user('advik')))[0].state).toBe('cancelled');
    });
  });
});

describe('a claim that nobody finishes answering runs out after 28 days', () => {
  /** Makes every waiting claim start this long ago, as the project owner could. */
  const startedAgo = (interval: string) => db.admin(`update claim_attempts set started_at = now() - interval '${interval}' where state = 'waiting'`);
  const attempts = () => db.admin<{ state: string }>('select state from claim_attempts order by started_at');

  it('is still waiting a minute before, and the relatives can still answer', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), code);
      await startedAgo('27 days 23 hours 59 minutes');
      expect(await myClaim(db.user('advik'))).toEqual([{ state: 'waiting', profile_id: db.person('advik') }]);
      const [forSneha] = await requestsOf('sneha');
      expect(forSneha).toMatchObject({ kind: 'claim', state: 'open' });
      await answer('sneha', forSneha.request_id, true);
      const [forRohit] = await requestsOf('rohit');
      await answer('rohit', forRohit.request_id, true);
      expect(await claimed('advik')).toEqual([db.user('advik')]);
    });
  });

  it('says so to everyone who reads, before anything has written it down', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), code);
      await startedAgo('28 days');
      // Nothing that writes has run yet: the table still says waiting.
      expect(await attempts()).toEqual([{ state: 'waiting' }]);
      const [mine] = await db.act(db.user('advik'), (q) => q<{ state: string; started_at: Date; ended_at: Date }>('select * from my_claim()'));
      expect(mine.state).toBe('expired');
      expect(mine.ended_at.getTime() - mine.started_at.getTime()).toBe(28 * 24 * 3600 * 1000);
      // The question put to the relatives is gone from their lists, and so are their lists' open questions.
      expect(await requestsOf('sneha')).toEqual([]);
      expect(await requestsOf('rohit')).toEqual([]);
      expect(await claimed('advik')).toEqual([]);
    });
  });

  it('can no longer be answered, and the profile is not claimed by a late yes', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), code);
      const [forSneha] = await requestsOf('sneha');
      const [forRohit] = await requestsOf('rohit');
      await answer('rohit', forRohit.request_id, true);
      await startedAgo('28 days');
      for (const accept of [true, false]) {
        await db.act(db.user('sneha'), async (q) => expect((await refusedCall(q, 'answer_request', { request_id: forSneha.request_id, accept })).code).toBe(DENIED));
      }
      expect(await claimed('advik')).toEqual([]);
      // A refused call undoes what it wrote, so the table may still say waiting; everything that reads says expired.
      expect(await myClaim(db.user('advik'))).toEqual([{ state: 'expired', profile_id: db.person('advik') }]);
      // The old code was used up when the claim started, so it does not start another.
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'redeem_invitation', { code })).message).toBe(SAME_REFUSAL));
      // Nothing to give up any more.
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'cancel_claim')).code).toBe(DENIED));
    });
  });

  it('frees the account and the profile, so the family can send it again and the same people are asked again', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const first = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), first.code);
      await startedAgo('29 days');
      // A new invitation is made while the old claim is still on the books; it works.
      const again = await invite('mahesh', 'advik');
      expect(again.code).not.toBe(first.code);
      await db.act(db.user('advik'), async (q) => {
        const [shown] = await call(q, 'preview_invitation', { code: again.code });
        expect(shown).toMatchObject({ profile_given: expect.any(String) });
      });
      expect(await redeem(db.user('advik'), again.code)).toEqual([{ status: 'waiting', profile_id: db.person('advik') }]);
      expect((await attempts()).map((a) => a.state)).toEqual(['expired', 'waiting']);
      const asked = await requestsOf('sneha');
      expect(asked.filter((r) => r.state === 'open')).toHaveLength(1);
      expect(asked.filter((r) => r.state === 'withdrawn')).toHaveLength(1);
      await answer('sneha', asked.find((r) => r.state === 'open')!.request_id, true);
      await answer('rohit', (await requestsOf('rohit')).find((r) => r.state === 'open')!.request_id, true);
      expect(await claimed('advik')).toEqual([db.user('advik')]);
    });
  });

  it('frees an account that had run out to claim a different profile', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'anvi']);
      const first = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), first.code);
      await startedAgo('28 days');
      const other = await invite('mahesh', 'anvi');
      expect((await redeem(db.user('advik'), other.code))[0]).toMatchObject({ status: 'waiting', profile_id: db.person('anvi') });
    });
  });

  it('gives away nothing the database withheld: the expired state and the lists read the same to people with no part in it', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('mahesh', 'advik');
      await redeem(db.user('advik'), code);
      await startedAgo('28 days');
      const before = await snapshot(['mahesh', 'arjun', 'aditi', 'k_raj']);
      // Writing the ending down changes nothing anybody else reads.
      await db.act(db.user('advik'), (q) => q('select * from my_claim()'));
      await db.act(NO_CLAIM_USER, (q) => q('select * from my_claim()'));
      const another = await invite('mahesh', 'advik');
      await db.act(NO_CLAIM_USER, (q) => call(q, 'preview_invitation', { code: another.code }));
      expect(await attempts()).toEqual([{ state: 'expired' }]);
      expect(await snapshot(['mahesh', 'arjun', 'aditi', 'k_raj'])).toEqual(before);
      expect(await db.act(db.user('advik'), (q) => q('select 1 from people'))).toEqual([]);
    });
  });
});

describe('what the review found', () => {
  it('still asks a close relative who has removed themselves, and waits until they are back to answer', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      await db.act(db.user('sneha'), (q) => call(q, 'remove_person', { person_id: db.person('sneha') }));
      const { code } = await invite('mahesh', 'advik');
      expect((await redeem(db.user('advik'), code))[0].status).toBe('waiting');
      const [forRohit] = await requestsOf('rohit');
      await answer('rohit', forRohit.request_id, true);
      // His mother is out of sight, and the claim has not gone through behind her back.
      expect(await claimed('advik')).toEqual([]);
      expect(await requestsOf('sneha')).toEqual([]);
      await db.act(db.user('sneha'), (q) => call(q, 'restore_person', { person_id: db.person('sneha') }));
      const [forSneha] = await requestsOf('sneha');
      expect(forSneha).toMatchObject({ kind: 'claim', state: 'open' });
      await answer('sneha', forSneha.request_id, true);
      expect(await claimed('advik')).toEqual([db.user('advik')]);
    });
  });

  it('asks a relative who got an account first, so two relatives cannot each be claimed without the other agreeing', async () => {
    await db.sandbox(async () => {
      // Rohit's parents, half-sister, wife and son have no accounts, so nobody has to agree to his claim.
      await unclaim(db, ['advik', 'rohit', 'sneha', 'dinesh', 'anita', 'priya']);
      const first = await invite('mahesh', 'rohit');
      expect((await redeem(db.user('rohit'), first.code))[0].status).toBe('claimed');
      // His son is now close to someone who has an account, who must agree.
      const second = await invite('mahesh', 'advik');
      expect((await redeem(db.user('advik'), second.code))[0].status).toBe('waiting');
      expect((await requestsOf('rohit')).map((r) => r.kind)).toEqual(['claim']);
    });
  });

  it('does not hand on the role of admin with a profile', async () => {
    await db.sandbox(async () => {
      // Arjun's account is gone but he is still listed as an admin of the Sharmas. Whoever claims him is not.
      await unclaim(db, ['arjun']);
      const { code } = await invite('mahesh', 'arjun');
      await redeem(db.user('arjun'), code);
      for (const who of ['suresh', 'meena', 'aditi', 'ishita', 'kabir', 'myra']) {
        const rows = await requestsOf(who);
        for (const r of rows.filter((x) => x.state === 'open')) await answer(who, r.request_id, true);
      }
      expect(await claimed('arjun')).toEqual([db.user('arjun')]);
      expect((await db.admin<{ person_id: string }>('select person_id from family_admins where family_id = $1', [db.family('sharma')])).map((r) => db.nameOf(r.person_id))).toEqual(['mahesh']);
    });
  });

  it('is refused when the one who made the invitation has been removed, or the account was removed itself', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const { code } = await invite('mahesh', 'advik');
      await unclaim(db, ['mahesh']);
      await db.act(db.user('arjun'), (q) => call(q, 'remove_person', { person_id: db.person('mahesh') }));
      await db.act(db.user('advik'), async (q) => expect((await refusedCall(q, 'redeem_invitation', { code })).message).toBe(SAME_REFUSAL));
    });
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const { code } = await invite('mahesh', 'advik');
      // Aditi removed herself: her account is not a new one.
      await db.act(db.user('aditi'), (q) => call(q, 'remove_person', { person_id: db.person('aditi') }));
      await db.act(db.user('aditi'), async (q) => expect((await refusedCall(q, 'redeem_invitation', { code })).message).toBe(SAME_REFUSAL));
      expect(await db.admin('select 1 from claim_attempts')).toEqual([]);
    });
  });
});

describe('a claim on a profile that is on hold', () => {
  /** A new sibling of Om, added by Arjun next to someone Arjun cannot see. Om has an account and is waited for. */
  async function heldProfile(): Promise<string> {
    const [withSon] = await db.admin<{ id: string }>('insert into people default values returning id');
    await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), withSon.id]);
    await db.admin('insert into parent_links (child_id, parent_id) values ($1, $2)', [db.person('v_om'), withSon.id]);
    return db.act(db.user('arjun'), (q) => value(q, 'add_relative', { base_id: withSon.id, kind: 'child', given: 'New' }));
  }

  it('waits for the hold to be released, then for the relatives, and not before', async () => {
    await db.sandbox(async () => {
      const held = await heldProfile();
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [held])).toEqual([{ waits_for: [db.person('v_om')] }]);
      const code = (await db.act(db.user('arjun'), (q) => call(q, 'create_invitation', { profile_id: held })))[0].code as string;

      // The account is told only that it must wait, as for any other claim.
      const claimant = await newUser(db, 2);
      expect(await redeem(claimant, code)).toEqual([{ status: 'waiting', profile_id: held }]);

      // Om is asked about the hold first, and is not yet asked about the claim.
      const first = await db.act(db.user('v_om'), (q) => q<{ request_id: string; kind: string; relation: string; profile_id: string | null; asked_by: string | null }>('select * from my_requests()'));
      expect(first).toEqual([expect.objectContaining({ kind: 'hold', state: 'open', relation: 'sibling', profile_id: null, asked_by: null })]);
      await db.act(db.user('v_om'), (q) => call(q, 'answer_request', { request_id: first[0].request_id, accept: true }));
      expect(await db.admin('select 1 from person_claims where person_id = $1', [held])).toEqual([]);

      // Now Om sees the new profile, and is asked whether this account may claim it.
      const second = (await db.act(db.user('v_om'), (q) => q<{ request_id: string; kind: string; state: string; profile_id: string | null }>(`select * from my_requests() where state = 'open'`)));
      expect(second).toEqual([expect.objectContaining({ kind: 'claim', profile_id: held })]);
      await db.act(db.user('v_om'), (q) => call(q, 'answer_request', { request_id: second[0].request_id, accept: true }));
      expect(await db.admin('select user_id from person_claims where person_id = $1', [held])).toEqual([{ user_id: claimant }]);
    });
  });

  it('ends if the hold is refused, because the profile can then never be claimed', async () => {
    await db.sandbox(async () => {
      const held = await heldProfile();
      const code = (await db.act(db.user('arjun'), (q) => call(q, 'create_invitation', { profile_id: held })))[0].code as string;
      const claimant = await newUser(db, 3);
      await redeem(claimant, code);
      const [hold] = await requestsOf('v_om');
      await answer('v_om', hold.request_id, false);
      expect(await myClaim(claimant)).toEqual([{ state: 'declined', profile_id: held }]);
      expect(await db.admin('select waits_for from claim_holds where person_id = $1', [held])).toEqual([{ waits_for: [db.person('v_om')] }]);
      // Still hidden from Om, and a second attempt ends the same way.
      expect(await db.act(db.user('v_om'), (q) => q('select 1 from people where id = $1', [held]))).toEqual([]);
      await db.admin(`update invitations set replaced_at = now()`);
      const fresh = (await db.act(db.user('arjun'), (q) => call(q, 'create_invitation', { profile_id: held })))[0].code as string;
      expect((await redeem(await newUser(db, 4), fresh))[0].status).toBe('declined');
    });
  });
});

describe('an account that started a tree of its own', () => {
  const start = (user: string, family = 'Nayar') => db.act(user, (q) => value(q, 'start_family', { family_name: family, given: 'Nina' }));
  const people = (user: string) => db.act(user, (q) => q('select 1 from people'));

  it('may use a code, keeps the tree it started, and then has the invited profile only', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const solo = await start(NO_CLAIM_USER);
      expect(await claimed('advik')).toEqual([]);
      const { code } = await invite('mahesh', 'advik');

      expect(await db.act(NO_CLAIM_USER, (q) => call(q, 'preview_invitation', { code }))).toEqual([expect.objectContaining({ profile_given: 'Advik', invited_by_given: 'Mahesh' })]);
      expect(await redeem(NO_CLAIM_USER, code)).toEqual([{ status: 'claimed', profile_id: db.person('advik') }]);
      expect(await claimed('advik')).toEqual([NO_CLAIM_USER]);
      expect(await myClaim(NO_CLAIM_USER)).toEqual([{ state: 'claimed', profile_id: db.person('advik') }]);

      // One account, one person: the one it started is let go, not removed.
      expect(await db.admin('select 1 from person_claims where user_id = $1', [NO_CLAIM_USER])).toHaveLength(1);
      expect(await db.admin('select 1 from person_claims where person_id = $1', [solo])).toEqual([]);
      expect(await db.admin('select 1 from people where id = $1', [solo])).toHaveLength(1);
      expect(await db.admin('select 1 from removed_people where person_id = $1', [solo])).toEqual([]);
      expect(await db.admin(`select 1 from families f join family_members m on m.family_id = f.id where f.name = 'Nayar' and m.person_id = $1`, [solo])).toHaveLength(1);

      // The account reads the invited person's tree and nothing of the one it left.
      expect((await db.act(NO_CLAIM_USER, (q) => q<{ id: string }>('select id from people'))).map((r) => r.id)).not.toContain(solo);
      expect(await people(NO_CLAIM_USER)).not.toEqual([]);
    });
  });

  it('waits for the relatives like any other account, and is only let go of the tree it started when they agree', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const solo = await start(NO_CLAIM_USER);
      const { code } = await invite('rohit', 'advik');
      expect(await redeem(NO_CLAIM_USER, code)).toEqual([{ status: 'waiting', profile_id: db.person('advik') }]);
      // Meanwhile it is still the one who started the tree, and reads it.
      expect(await db.admin('select 1 from person_claims where person_id = $1', [solo])).toHaveLength(1);
      expect(await people(NO_CLAIM_USER)).toHaveLength(1);

      const asked = await requestsOf('sneha');
      await answer('sneha', asked[0].request_id, true);
      expect(await claimed('advik')).toEqual([NO_CLAIM_USER]);
      expect(await db.admin('select 1 from person_claims where person_id = $1', [solo])).toEqual([]);
      expect(await db.admin('select 1 from people where id = $1', [solo])).toHaveLength(1);
    });
  });

  it('keeps the tree it started when the claim is refused or given up', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const solo = await start(NO_CLAIM_USER);
      const { code } = await invite('rohit', 'advik');
      await redeem(NO_CLAIM_USER, code);
      const [asked] = await requestsOf('sneha');
      await answer('sneha', asked.request_id, false);
      expect(await myClaim(NO_CLAIM_USER)).toEqual([{ state: 'declined', profile_id: db.person('advik') }]);
      expect(await db.admin('select user_id from person_claims where person_id = $1', [solo])).toEqual([{ user_id: NO_CLAIM_USER }]);
      expect(await claimed('advik')).toEqual([]);
    });
  });

  it('is refused once the tree has anyone else in it, with the same refusal as any account that has a person', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const solo = await start(NO_CLAIM_USER);
      const { code } = await invite('mahesh', 'advik');
      await db.act(NO_CLAIM_USER, (q) => value(q, 'add_relative', { base_id: solo, kind: 'child', given: 'Little' }));
      await db.act(NO_CLAIM_USER, async (q) => {
        expect(await refusedCall(q, 'redeem_invitation', { code })).toMatchObject({ code: DENIED, message: SAME_REFUSAL });
        expect(await refusedCall(q, 'preview_invitation', { code })).toMatchObject({ code: DENIED, message: SAME_REFUSAL });
      });
      expect(await db.admin('select 1 from claim_attempts')).toEqual([]);
      expect(await claimed('advik')).toEqual([]);
    });
  });

  it('is refused when someone was added to its family, or it removed itself', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const solo = await start(NO_CLAIM_USER);
      const { code } = await invite('mahesh', 'advik');
      const family = (await db.admin<{ family_id: string }>('select family_id from family_members where person_id = $1', [solo]))[0].family_id;
      await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [family, db.person('advik')]);
      await db.act(NO_CLAIM_USER, async (q) => expect(await refusedCall(q, 'redeem_invitation', { code })).toMatchObject({ code: DENIED, message: SAME_REFUSAL }));
    });
    await db.sandbox(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const solo = await start(NO_CLAIM_USER);
      const { code } = await invite('mahesh', 'advik');
      await db.admin('insert into removed_people (person_id) values ($1)', [solo]);
      await db.act(NO_CLAIM_USER, async (q) => expect(await refusedCall(q, 'redeem_invitation', { code })).toMatchObject({ code: DENIED, message: SAME_REFUSAL }));
    });
  });

  it('ends a waiting claim, and keeps the tree, when it grows before the relatives answer', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const solo = await start(NO_CLAIM_USER);
      const { code } = await invite('rohit', 'advik');
      await redeem(NO_CLAIM_USER, code);
      await db.act(NO_CLAIM_USER, (q) => value(q, 'add_relative', { base_id: solo, kind: 'child', given: 'Little' }));
      const [asked] = await requestsOf('sneha');
      await answer('sneha', asked.request_id, true);
      expect(await myClaim(NO_CLAIM_USER)).toEqual([{ state: 'cancelled', profile_id: db.person('advik') }]);
      expect(await claimed('advik')).toEqual([]);
      expect(await db.admin('select 1 from person_claims where person_id = $1', [solo])).toHaveLength(1);
    });
  });
});

describe('the new tables stay closed', () => {
  it('cannot be read or written from the browser by anyone, even about themselves', async () => {
    await db.sandbox(async () => {
      await unclaim(db, ['advik']);
      const { code } = await invite('rohit', 'advik');
      await redeem(db.user('advik'), code);
      for (const user of [db.user('rohit'), db.user('sneha'), db.user('mahesh'), db.user('advik'), NO_CLAIM_USER]) {
        await db.act(user, async (q) => {
          for (const table of CLOSED_TABLES) {
            for (const sql of [`select * from ${table}`, `delete from ${table}`, `truncate ${table}`]) expect((await db.refused(q, sql)).code, `${table}: ${sql}`).toBe(DENIED);
          }
          for (const sql of [
            `update requests set state = 'accepted'`,
            `insert into requests (kind, asked_person) values ('hold', $1)`,
            `update claim_attempts set state = 'claimed'`,
            `insert into claim_attempts (person_id, user_id) values ($1, $2)`,
            `update invitations set expires_at = now() + interval '1 year'`,
            `insert into invitations (person_id, created_by, code_hash, expires_at) values ($1, $1, '\\x00', now())`,
            `update claim_holds set waits_for = '{}'`,
            `insert into person_claims (person_id, user_id) values ($1, $2)`,
          ]) {
            expect((await db.refused(q, sql, sql.includes('$2') ? [db.person('advik'), user] : sql.includes('$1') ? [db.person('advik')] : [])).code, sql).toBe(DENIED);
          }
        });
      }
    });
  });
});

