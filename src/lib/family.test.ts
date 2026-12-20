/**
 * The screens for invitations, requests, family admins and removing a person: the
 * words they say and the buttons they offer, tried on their own, and the calls they
 * make, tried against the real migrations in a database inside the test process.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { NO_CLAIM_USER, openDb, type Db } from '../db/harness';
import { unclaim } from '../db/helpers';
import { asAccount } from '../dev/sqlStore';
import type { Gender } from '../types';
import { Refusal, type Store } from './backend';
import {
  CLAIM_DAYS,
  adminSections,
  answerRequest,
  cancelClaim,
  claimWords,
  createInvitation,
  explainAction,
  formatDay,
  loadClaim,
  loadInvitations,
  loadRemoved,
  loadRequests,
  loadSentRequests,
  makeAdmin,
  mayInvite,
  mayRemove,
  namesIn,
  normaliseCode,
  previewInvitation,
  redeemInvitation,
  relationWord,
  removalWords,
  removePerson,
  requestWords,
  restorePerson,
  sentRequestWords,
  stepDown,
  timeLeft,
  withdrawRequest,
  type Action,
  type Names,
  type Request,
} from './family';
import { buildGraph } from './graph';
import { loadTree, startFamily } from './remote';

const DAY = 24 * 3600 * 1000;
const NOON = Date.UTC(2026, 11, 14, 12);

describe('invitation codes', () => {
  const code = '0123456789abcdef0123456789ABCDEF';
  const grouped = '01234567-89abcdef-01234567-89abcdef';

  it('are read however they were typed or pasted', () => {
    expect(normaliseCode(grouped)).toBe(grouped);
    expect(normaliseCode(code)).toBe(grouped);
    expect(normaliseCode(`  ${grouped.toUpperCase()}\n`)).toBe(grouped);
    expect(normaliseCode(grouped.replace(/-/g, ' '))).toBe(grouped);
    expect(normaliseCode(`Code: ${grouped}.`)).toBeNull();
  });

  it('are refused on the screen when they cannot be a code', () => {
    for (const bad of ['', 'abc', code.slice(1), code + '0', grouped.replace('0', 'g'), '🙂'.repeat(32)]) expect(normaliseCode(bad), bad).toBeNull();
  });
});

describe('time left', () => {
  it('says days, then less than a day, then that it ran out', () => {
    expect(timeLeft(NOON + 7 * DAY, NOON)).toBe('7 days left');
    expect(timeLeft(NOON + 7 * DAY - 1, NOON)).toBe('7 days left');
    expect(timeLeft(NOON + DAY + 1, NOON)).toBe('2 days left');
    expect(timeLeft(NOON + DAY, NOON)).toBe('1 day left');
    expect(timeLeft(NOON + DAY - 1, NOON)).toBe('Less than a day left');
    expect(timeLeft(NOON, NOON)).toBe('Ran out');
    expect(timeLeft(NOON - DAY, NOON)).toBe('Ran out');
  });
});

describe('why the server said no', () => {
  const ACTIONS: Action[] = ['invite', 'preview', 'redeem', 'cancel claim', 'answer', 'withdraw', 'make admin', 'step down', 'remove', 'restore', 'load'];
  const RAW = ['new row violates row-level security policy for table "invitations"', 'permission denied for function create_invitation', 'FetchError: 500 <html>', 'You are not allowed to do this.', 'This invitation cannot be used.'];

  it('is given in plain words and never as what the server said', () => {
    for (const action of ACTIONS) {
      for (const code of ['42501', '22023', '23505', 'P0001', 'PGRST301', '', 'rate', 'link']) {
        for (const message of RAW) {
          const said = explainAction(new Refusal(code, message), action);
          expect(said.length).toBeGreaterThan(20);
          expect(said).not.toContain(message);
          expect(said).not.toMatch(/row-level|policy|permission denied|function|PGRST|42501|<html>|exception|SQL/i);
        }
      }
      expect(explainAction(new Error('boom: select * from invitations'), action)).not.toContain('boom');
      expect(explainAction('plain string', action)).toMatch(/Something went wrong/);
    }
  });

  it('says a different thing for each thing that was refused', () => {
    const said = new Set(ACTIONS.filter((a) => a !== 'redeem').map((a) => explainAction(new Refusal('42501', 'You are not allowed to do this.'), a)));
    expect(said.size).toBe(ACTIONS.length - 1);
    // A code that does not work says why it might not, whichever of the two screens it was typed on.
    expect(explainAction(new Refusal('42501', 'x'), 'preview')).toBe(explainAction(new Refusal('42501', 'x'), 'redeem'));
    expect(explainAction(new Refusal('42501', 'x'), 'preview')).toMatch(/7 days/);
  });

  it('says the same in Hindi, for every refusal, with nothing of what the server said', () => {
    for (const action of ACTIONS) {
      const hindi = explainAction(new Refusal('42501', 'You are not allowed to do this.'), action, 'hi');
      expect(hindi, action).toMatch(/[\u0900-\u097F]/);
      expect(hindi, action).not.toBe(explainAction(new Refusal('42501', 'You are not allowed to do this.'), action));
    }
    expect(explainAction(new Refusal('network', 'Failed to fetch'), 'remove', 'hi')).toMatch(/सर्वर/);
    expect(explainAction('plain string', 'load', 'hi')).toMatch(/[\u0900-\u097F]/);
  });

  it('explains the last admin, and a network that is down', () => {
    expect(explainAction(new Refusal('22023', 'A family needs an admin. Make someone else an admin first.'), 'step down')).toMatch(/last one.*Make someone else an admin first/);
    expect(explainAction(new Refusal('network', 'Failed to fetch'), 'remove')).toMatch(/Could not reach the server/);
  });
});

describe('the words for a request', () => {
  const people: Record<string, { name: string; gender: Gender }> = {
    advik: { name: 'Advik Sharma', gender: 'm' },
    anita: { name: 'Anita Sharma', gender: 'f' },
    rohit: { name: 'Rohit Sharma', gender: 'm' },
  };
  const names: Names = { name: (id) => (id ? (people[id]?.name ?? null) : null), gender: (id) => (id ? (people[id]?.gender ?? null) : null) };
  const base: Request = { id: 'r1', kind: 'claim', state: 'open', relation: 'child', profileId: 'advik', askedBy: 'rohit', detail: null, createdAt: NOON };

  it('names the profile, how it stands to the person asked and who is behind it, and says what each answer does', () => {
    const claim = requestWords(base, names);
    expect(claim.title).toBe('Someone wants to join the tree as Advik Sharma, your son');
    expect(claim.body).toMatch(/invitation from Rohit Sharma/);
    expect(claim.body).toMatch(/close family to you/);
    expect(claim.ifAccepted).toMatch(/once everyone else has agreed/);
    expect(claim.ifDeclined).toMatch(/ends/);

    const hold = requestWords({ ...base, kind: 'hold', profileId: null, relation: 'sibling', askedBy: 'rohit' }, names);
    expect(hold.title).toBe('Rohit Sharma added a new brother or sister next to you');
    expect(hold.ifDeclined).toMatch(/hidden from you/);
    const asked = requestWords({ ...base, kind: 'relative', profileId: null, relation: 'child', askedBy: null }, names);
    expect(asked.title).toBe('Someone added a new child next to you');
    expect(asked.ifDeclined).toMatch(/taken back/);
  });

  it('does not invent a name or a gender for a profile the server hid', () => {
    const hidden = requestWords({ ...base, kind: 'hold', profileId: null, relation: 'partner', askedBy: null }, names);
    expect(hidden.title).toBe('Someone added a new partner next to you');
    for (const who of Object.values(people)) expect(JSON.stringify(hidden)).not.toContain(who.name);
    // A claim on a profile the person cannot see is still worded without it.
    expect(requestWords({ ...base, profileId: null }, names).title).toBe('Someone wants to join the tree as a profile next to yours');
  });

  it('spells out a proposed change to a marriage', () => {
    const asked = (detail: Record<string, unknown>) => requestWords({ ...base, kind: 'union', profileId: null, relation: 'partner', askedBy: 'anita', detail }, names);
    expect(asked({ new_kind: 'married', new_married_on: '2010' }).body).toBe('They propose: Married in 2010.');
    expect(asked({ new_kind: 'partners' }).body).toBe('They propose: Partners, not married.');
    expect(asked({ new_kind: 'married', new_married_on: '2010-04', new_ended_by: 'divorce', new_ended_on: '2020' }).body).toBe('They propose: Married in 2010-04. It ended by divorce in 2020.');
    expect(asked({ new_kind: 'married', new_ended_by: 'separation' }).body).toBe('They propose: Married. It ended by separation.');
    expect(asked({ new_kind: 'married' }).title).toBe('Anita Sharma asks to change how your relationship is recorded');
    expect(requestWords({ ...base, kind: 'union', askedBy: null, detail: null }, names).title).toMatch(/^Your partner asks/);
  });

  it('says how a request already sent is going', () => {
    expect(sentRequestWords({ id: 's', kind: 'relative', state: 'open', askedPerson: 'anita', profileId: 'advik', createdAt: 0 }, names)).toBe('You asked Anita Sharma to agree to adding Advik Sharma.');
    expect(sentRequestWords({ id: 's', kind: 'relative', state: 'open', askedPerson: null, profileId: null, createdAt: 0 }, names)).toBe('You asked a relative to agree to adding a new relative.');
    expect(sentRequestWords({ id: 's', kind: 'union', state: 'open', askedPerson: 'anita', profileId: null, createdAt: 0 }, names)).toMatch(/change in how your relationship is recorded/);
  });

  it('uses the word the family would use only when the gender is known', () => {
    expect(relationWord('child', 'f')).toBe('daughter');
    expect(relationWord('child', null)).toBe('child');
    expect(relationWord('parent', 'm')).toBe('father');
    expect(relationWord('partner', 'f')).toBe('wife');
    expect(relationWord('partner', 'o')).toBe('partner');
    expect(relationWord('sibling', null)).toBe('brother or sister');
    expect(relationWord(null, 'f')).toBe('relative');
  });
});

describe('a waiting claim, in words', () => {
  const started = NOON - 3 * DAY;
  it('says what is going on without saying who was asked', () => {
    const waiting = claimWords({ state: 'waiting', startedAt: started, runsOutAt: started + CLAIM_DAYS * DAY })!;
    expect(waiting.title).toBe('Waiting for your relatives to agree');
    expect(waiting.body).toContain(formatDay(started + CLAIM_DAYS * DAY));
    expect(waiting.body).toMatch(/cannot see who has answered/);
    expect(claimWords({ state: 'declined', startedAt: started, runsOutAt: 0 })!.title).toMatch(/said no/);
    const expired = claimWords({ state: 'expired', startedAt: started, runsOutAt: started + CLAIM_DAYS * DAY })!;
    expect(expired.title).toBe('Nobody finished answering in 28 days');
    expect(claimWords({ state: 'cancelled', startedAt: started, runsOutAt: 0 })).toBeNull();
    expect(claimWords({ state: 'claimed', startedAt: started, runsOutAt: 0 })).toBeNull();
  });
});

describe('the question before removing someone', () => {
  it('names the person and says they can be brought back', () => {
    const asked = removalWords('Advik Sharma', false);
    expect(asked.title).toBe('Remove Advik Sharma from the tree?');
    expect(asked.body).toMatch(/Advik Sharma will be hidden from everyone/);
    expect(asked.body).toMatch(/bring Advik Sharma back/);
    expect(asked.body).toMatch(/Nothing is deleted/);
    expect(asked.yes).toBe('Remove Advik Sharma');
    const me = removalWords('Arjun Sharma', true);
    expect(me.body).toMatch(/bring yourself back/);
  });
});

// ---------------------------------------------------------------------------
// Against the database
// ---------------------------------------------------------------------------

let db: Db;
beforeAll(async () => {
  db = await openDb();
}, 120_000);

const signedIn = <T>(who: string, work: (store: Store) => Promise<T>) => asAccount(db.pg, who.length === 36 ? who : db.user(who), work);
const scene = (work: () => Promise<void>) => () => db.sandbox(work);
const treeOf = async (who: string) => (await signedIn(who, loadTree))!;
const refusedWith = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    if (error instanceof Refusal) return error;
    throw error;
  }
  throw new Error('It was not refused.');
};
const CODE = /^[0-9a-f]{8}(-[0-9a-f]{8}){3}$/;

describe('making an invitation and using it', () => {
  it(
    'shows the code once: it is in the answer and in nothing the app reads afterwards',
    scene(async () => {
      await unclaim(db, ['advik']);
      const issued = await signedIn('mahesh', (s) => createInvitation(s, db.person('advik')));
      expect(issued.code).toMatch(CODE);
      expect(issued.expiresAt - Date.now()).toBeGreaterThan(6.99 * DAY);
      expect(issued.expiresAt - Date.now()).toBeLessThan(7.01 * DAY);

      // Everything the app can read about invitations afterwards, and everything the tree holds.
      const list = await signedIn('mahesh', loadInvitations);
      expect(list).toEqual([{ id: expect.any(String), profileId: db.person('advik'), createdAt: expect.any(Number), expiresAt: issued.expiresAt, state: 'open' }]);
      const hex = issued.code.replace(/-/g, '');
      const everything = JSON.stringify([list, await treeOf('mahesh'), await signedIn('mahesh', loadRequests), await signedIn('mahesh', loadSentRequests), await signedIn('mahesh', loadRemoved)]);
      expect(everything).not.toContain(issued.code);
      expect(everything).not.toContain(hex);
    }),
  );

  it(
    'makes a newer invitation end the earlier one, and lists both with their state',
    scene(async () => {
      await unclaim(db, ['advik']);
      const first = await signedIn('mahesh', (s) => createInvitation(s, db.person('advik')));
      const second = await signedIn('arjun', (s) => createInvitation(s, db.person('advik')));
      expect(second.code).not.toBe(first.code);
      expect((await signedIn('mahesh', loadInvitations)).map((i) => i.state).sort()).toEqual(['open', 'replaced']);
      const stranger = (s: Store) => previewInvitation(s, first.code);
      expect(explainAction(await refusedWith(asAccount(db.pg, NO_CLAIM_USER, stranger)), 'preview')).toMatch(/replaced by a newer one/);
    }),
  );

  it(
    'lets a signed-in person enter a code, see only names, and join; the one who has to agree answers',
    scene(async () => {
      await unclaim(db, ['advik']);
      const { code } = await signedIn('rohit', (s) => createInvitation(s, db.person('advik')));
      const claimant = NO_CLAIM_USER;

      const shown = await asAccount(db.pg, claimant, (s) => previewInvitation(s, code));
      expect(Object.keys(shown).sort()).toEqual(['expiresAt', 'invitedBy', 'profileGiven', 'profileSurname']);
      expect(shown).toMatchObject({ profileGiven: 'Advik', invitedBy: 'Rohit' });
      expect(JSON.stringify(shown)).not.toMatch(/@|phone|email/i);

      // His father made the invitation, so only his mother is asked. Until she agrees the claim waits.
      expect(await asAccount(db.pg, claimant, (s) => redeemInvitation(s, code))).toBe('waiting');
      const claim = await asAccount(db.pg, claimant, loadClaim);
      expect(claim).toMatchObject({ state: 'waiting' });
      expect(claimWords(claim!)!.title).toBe('Waiting for your relatives to agree');

      const forSneha = (await signedIn('sneha', loadRequests)).filter((r) => r.state === 'open');
      expect(forSneha).toHaveLength(1);
      expect(forSneha[0]).toMatchObject({ kind: 'claim', relation: 'child', profileId: db.person('advik'), askedBy: db.person('rohit') });
      const names = namesIn(await treeOf('sneha'), buildGraph(await treeOf('sneha')));
      expect(requestWords({ ...forSneha[0], profileId: db.person('advik') }, { name: (id) => (id === db.person('advik') ? 'Advik Sharma' : names.name(id)), gender: names.gender }).title).toMatch(/Advik Sharma, your son/);
      expect(await signedIn('rohit', loadRequests)).toEqual([]);

      await signedIn('sneha', (s) => answerRequest(s, forSneha[0].id, true));
      expect(await asAccount(db.pg, claimant, loadClaim)).toMatchObject({ state: 'claimed' });
      expect(await asAccount(db.pg, claimant, loadTree)).not.toBeNull();
      // Used once only, and answered once only.
      expect(explainAction(await refusedWith(signedIn('sneha', (s) => answerRequest(s, forSneha[0].id, false))), 'answer')).toMatch(/cannot be answered any more/);
    }),
  );

  it(
    'shows a claim that ran out as such, and lets the account give up one that is waiting',
    scene(async () => {
      await unclaim(db, ['advik']);
      const { code } = await signedIn('mahesh', (s) => createInvitation(s, db.person('advik')));
      await asAccount(db.pg, NO_CLAIM_USER, (s) => redeemInvitation(s, code));
      await db.admin(`update claim_attempts set started_at = now() - interval '28 days'`);
      const claim = await asAccount(db.pg, NO_CLAIM_USER, loadClaim);
      expect(claim).toMatchObject({ state: 'expired' });
      expect(claimWords(claim!)!.body).toMatch(/same relatives will be asked again/);
      expect(explainAction(await refusedWith(asAccount(db.pg, NO_CLAIM_USER, cancelClaim)), 'cancel claim')).toMatch(/no waiting claim/);
      // The relatives' list no longer holds the question.
      expect((await signedIn('sneha', loadRequests)).filter((r) => r.state === 'open')).toEqual([]);

      // A new code works, and the account can give that claim up.
      const again = await signedIn('mahesh', (s) => createInvitation(s, db.person('advik')));
      expect(await asAccount(db.pg, NO_CLAIM_USER, (s) => redeemInvitation(s, again.code))).toBe('waiting');
      await asAccount(db.pg, NO_CLAIM_USER, cancelClaim);
      expect(await asAccount(db.pg, NO_CLAIM_USER, loadClaim)).toMatchObject({ state: 'cancelled' });
    }),
  );

  it(
    'says a wrong code does not work, without saying why',
    scene(async () => {
      const wrong = '00000000-00000000-00000000-00000000';
      const said = explainAction(await refusedWith(asAccount(db.pg, NO_CLAIM_USER, (s) => previewInvitation(s, wrong))), 'preview');
      expect(said).toMatch(/This code does not work/);
      expect(said).not.toMatch(/exist|found|unknown|no such/i);
    }),
  );

  it(
    'is not offered a profile with an account, and is refused one anyway, in words',
    scene(async () => {
      const refused = await refusedWith(signedIn('mahesh', (s) => createInvitation(s, db.person('rohit'))));
      expect(explainAction(refused, 'invite')).toMatch(/could not be made for this person/);
      expect(explainAction(refused, 'invite')).not.toContain(refused.message);
    }),
  );

  it(
    'lets an account that started a tree of its own use a code, and refuses one that has a real person',
    scene(async () => {
      await unclaim(db, ['advik', 'rohit', 'sneha']);
      const { code } = await signedIn('mahesh', (s) => createInvitation(s, db.person('advik')));
      const solo = await asAccount(db.pg, NO_CLAIM_USER, async (s) => {
        const me = await startFamily(s, { familyName: 'Nayar', given: 'Nina', surname: '', gender: 'f' });
        expect(await previewInvitation(s, code)).toMatchObject({ profileGiven: 'Advik' });
        expect(await redeemInvitation(s, code)).toBe('claimed');
        return me;
      });
      expect(await asAccount(db.pg, NO_CLAIM_USER, loadClaim)).toMatchObject({ state: 'claimed' });
      const tree = await asAccount(db.pg, NO_CLAIM_USER, loadTree);
      expect(tree?.people.some((p) => p.id === db.person('advik'))).toBe(true);
      expect(tree?.people.some((p) => p.id === solo)).toBe(false);
      // The tree it started is kept, with nobody on it.
      expect(await db.admin('select 1 from people where id = $1', [solo])).toHaveLength(1);

      // An account that already has a real person gets the same plain answer as for a code that does not work.
      await unclaim(db, ['sneha']);
      const second = await signedIn('mahesh', (s) => createInvitation(s, db.person('sneha')));
      const refused = await refusedWith(signedIn('aditi', (s) => redeemInvitation(s, second.code)));
      expect(explainAction(refused, 'redeem')).toMatch(/This code does not work/);
    }),
  );
});

describe('requests, answered and sent', () => {
  it(
    'lists a request sent and takes it back, with what was added',
    scene(async () => {
      // Aarav and Anvi are the children of Rajesh and Pooja; Anvi's sister cannot be added without asking the others.
      const before = (await treeOf('rajesh')).people.length;
      const ask = await signedIn('rajesh', (s) => s.call('ask_to_add_relative', { base_id: db.person('rajesh'), kind: 'child', given: 'Mira', surname: 'Sharma', gender: 'f' }));
      expect(typeof ask).toBe('string');
      const sent = await signedIn('rajesh', loadSentRequests);
      expect(sent.length).toBeGreaterThan(0);
      expect(sent.every((r) => r.state === 'open' && r.kind === 'relative')).toBe(true);
      const waiting = sent[0];
      await signedIn('rajesh', (s) => withdrawRequest(s, waiting.id));
      expect((await signedIn('rajesh', loadSentRequests)).find((r) => r.id === waiting.id)?.state).toBe('withdrawn');
      expect((await treeOf('rajesh')).people.length).toBe(before);
      expect(explainAction(await refusedWith(signedIn('rajesh', (s) => withdrawRequest(s, waiting.id))), 'withdraw')).toMatch(/cannot be taken back/);
    }),
  );

  it(
    'shows a person only what the server sent about a hold: how the profile stands to them, and no name',
    scene(async () => {
      // Rajesh adds a child; Aarav and Anvi, who have accounts and gain a sister, are asked (or put on hold).
      await signedIn('rajesh', (s) => s.call('ask_to_add_relative', { base_id: db.person('rajesh'), kind: 'child', given: 'Mira', surname: 'Sharma', gender: 'f' }));
      const forAarav = (await signedIn('aarav', loadRequests)).filter((r) => r.state === 'open');
      expect(forAarav).toHaveLength(1);
      expect(forAarav[0]).toMatchObject({ kind: 'relative', relation: 'sibling', profileId: null });
      const words = requestWords(forAarav[0], namesIn(await treeOf('aarav'), buildGraph(await treeOf('aarav'))));
      expect(words.title).toBe('Rajesh Sharma added a new brother or sister next to you');
      expect(JSON.stringify(words)).not.toContain('Mira');
      await signedIn('aarav', (s) => answerRequest(s, forAarav[0].id, true));
      expect((await signedIn('aarav', loadRequests))[0]).toMatchObject({ state: 'accepted' });
    }),
  );
});

describe('family admins', () => {
  it(
    'lists the families a person looks after, with the members the role could go to',
    scene(async () => {
      const tree = await treeOf('mahesh');
      const sections = adminSections(tree, buildGraph(tree));
      expect(sections.map((s) => s.family.id)).toEqual([db.family('sharma')]);
      const [sharma] = sections;
      expect(sharma.admins.map((p) => p.id).sort()).toEqual([db.person('arjun'), db.person('mahesh')].sort());
      expect(sharma.last).toBe(false);
      // Not the admins, not people who have passed away, and everyone else in the family.
      expect(sharma.members.some((p) => p.id === db.person('arjun') || p.id === db.person('mahesh'))).toBe(false);
      expect(sharma.members.every((p) => !p.deceased && !p.deathDate)).toBe(true);
      expect(sharma.members.some((p) => p.id === db.person('rohit'))).toBe(true);
      // Someone who looks after no family has no section.
      const rohit = await treeOf('rohit');
      expect(adminSections(rohit, buildGraph(rohit))).toEqual([]);
    }),
  );

  it(
    'hands the role on, and then the first admin can step down',
    scene(async () => {
      await signedIn('prakash', (s) => makeAdmin(s, db.family('mishra'), db.person('prakash')));
      const before = await treeOf('prakash');
      const [section] = adminSections(before, buildGraph(before));
      expect(section.last).toBe(true);
      const member = section.members.find((p) => p.id !== before.meId)!;
      await signedIn('prakash', (s) => makeAdmin(s, db.family('mishra'), member.id));
      const after = await treeOf('prakash');
      const [now] = adminSections(after, buildGraph(after));
      expect(now.last).toBe(false);
      expect(now.admins.map((p) => p.id)).toContain(member.id);
      await signedIn('prakash', (s) => stepDown(s, db.family('mishra')));
      expect(adminSections(await treeOf('prakash'), buildGraph(await treeOf('prakash')))).toEqual([]);
    }),
  );

  it(
    'explains the last admin, and a person who has no account of their own',
    scene(async () => {
      const last = await refusedWith(signedIn('prakash', (s) => stepDown(s, db.family('mishra'))));
      expect(explainAction(last, 'step down')).toMatch(/last one who can be seen/);
      expect(explainAction(last, 'step down')).not.toContain(last.message);

      await unclaim(db, ['advik']);
      const noAccount = await refusedWith(signedIn('mahesh', (s) => makeAdmin(s, db.family('sharma'), db.person('advik'))));
      expect(explainAction(noAccount, 'make admin')).toMatch(/signed in with an account of their own/);
      // Someone who is not an admin of the family is refused in the same words.
      const notAdmin = await refusedWith(signedIn('rohit', (s) => makeAdmin(s, db.family('sharma'), db.person('mahesh'))));
      expect(explainAction(notAdmin, 'make admin')).toBe(explainAction(noAccount, 'make admin'));
    }),
  );
});

describe('removing a person and bringing them back', () => {
  it(
    'removes someone who has no account, lists them by name, and brings them back',
    scene(async () => {
      await unclaim(db, ['advik']);
      const tree = await treeOf('mahesh');
      expect(tree.people.some((p) => p.id === db.person('advik'))).toBe(true);
      await signedIn('mahesh', (s) => removePerson(s, db.person('advik')));
      expect((await treeOf('mahesh')).people.some((p) => p.id === db.person('advik'))).toBe(false);
      // The other admin of the family may bring them back too.
      const removed = await signedIn('arjun', loadRemoved);
      expect(removed).toEqual([{ profileId: db.person('advik'), name: 'Advik Sharma', removedAt: expect.any(Number) }]);
      // Someone with no part in it is not shown the list, nor allowed.
      expect(await signedIn('k_raj', loadRemoved)).toEqual([]);
      expect(explainAction(await refusedWith(signedIn('k_raj', (s) => restorePerson(s, db.person('advik')))), 'restore')).toMatch(/could not be brought back/);
      await signedIn('arjun', (s) => restorePerson(s, db.person('advik')));
      expect((await treeOf('mahesh')).people.some((p) => p.id === db.person('advik'))).toBe(true);
      expect(await signedIn('mahesh', loadRemoved)).toEqual([]);
    }),
  );

  it(
    'refuses to remove someone who has an account, in words that do not give anything away',
    scene(async () => {
      const refused = await refusedWith(signedIn('mahesh', (s) => removePerson(s, db.person('rohit'))));
      expect(explainAction(refused, 'remove')).toMatch(/Someone who has an account can only be removed by themselves/);
      const missing = await refusedWith(signedIn('mahesh', (s) => removePerson(s, '99999999-9999-4999-8999-999999999999')));
      expect(explainAction(missing, 'remove')).toBe(explainAction(refused, 'remove'));
      expect((await treeOf('mahesh')).people.some((p) => p.id === db.person('rohit'))).toBe(true);
    }),
  );

  it(
    'lets a person remove themselves, and bring themselves back from the screen they are left with',
    scene(async () => {
      await signedIn('rohit', (s) => removePerson(s, db.person('rohit')));
      const left = await treeOf('rohit');
      expect(left.people).toEqual([]);
      expect(left.meId).toBe(db.person('rohit'));
      expect(await signedIn('rohit', loadRemoved)).toMatchObject([{ profileId: db.person('rohit'), name: 'Rohit Sharma' }]);
      await signedIn('rohit', (s) => restorePerson(s, db.person('rohit')));
      expect((await treeOf('rohit')).people.length).toBeGreaterThan(1);
    }),
  );

  it(
    'tells the last admin to hand the role on first',
    scene(async () => {
      const refused = await refusedWith(signedIn('prakash', (s) => removePerson(s, db.person('prakash'))));
      expect(explainAction(refused, 'remove')).toMatch(/Make someone else an admin first/);
    }),
  );
});

describe('which buttons are offered', () => {
  it(
    'offers Invite and Remove for people the viewer looks after who are not admins, never for admins, themselves or the departed',
    scene(async () => {
      const tree = await treeOf('mahesh');
      const graph = buildGraph(tree);
      const person = (id: string) => tree.people.find((p) => p.id === db.person(id))!;
      const me = tree.meId;
      // Someone in the family the viewer is an admin of.
      expect(mayInvite(tree, graph, me, person('rohit'))).toBe(true);
      expect(mayRemove(tree, graph, me, person('rohit'))).toBe(true);
      // Never on an admin: an admin has an account.
      expect(mayInvite(tree, graph, me, person('arjun'))).toBe(false);
      expect(mayRemove(tree, graph, me, person('arjun'))).toBe(false);
      // Never on oneself to invite; removing oneself is allowed.
      expect(mayInvite(tree, graph, me, person('mahesh'))).toBe(false);
      expect(mayRemove(tree, graph, me, person('mahesh'))).toBe(true);
      // Not on someone who has passed away.
      const gone = tree.people.find((p) => p.families.includes(db.family('sharma')) && (p.deceased || p.deathDate))!;
      expect(mayInvite(tree, graph, me, gone)).toBe(false);
      // Not in the preview of another person's tree.
      expect(mayInvite(tree, graph, person('rohit').id, person('advik'))).toBe(false);
      expect(mayRemove(tree, graph, person('rohit').id, person('advik'))).toBe(false);
      // Not for someone else's family.
      const other = tree.people.find((p) => !p.families.includes(db.family('sharma')) && !p.deceased)!;
      expect(mayInvite(tree, graph, me, other)).toBe(false);
      expect(mayRemove(tree, graph, me, other)).toBe(false);
    }),
  );

  it(
    'offers it for a parent’s child under 18, and not for a grown-up in the same family when the viewer is no admin',
    scene(async () => {
      const tree = await treeOf('rajesh');
      const graph = buildGraph(tree);
      const child = tree.people.find((p) => (p.parents ?? []).includes(tree.meId) && p.birthDate && Number(p.birthDate.slice(0, 4)) > new Date().getFullYear() - 18);
      const grownUp = tree.people.find((p) => (p.parents ?? []).includes(tree.meId) && p.birthDate && Number(p.birthDate.slice(0, 4)) < new Date().getFullYear() - 30);
      if (child) expect(mayInvite(tree, graph, tree.meId, child)).toBe(true);
      if (grownUp) expect(mayInvite(tree, graph, tree.meId, grownUp)).toBe(false);
    }),
  );
});

describe('what the screens read', () => {
  it(
    'comes from functions only: the tables behind them stay closed to the screens',
    scene(async () => {
      for (const table of ['invitations', 'requests', 'removed_people', 'claim_attempts']) {
        await expect(signedIn('mahesh', (s) => s.rows(table, ['id'])), table).rejects.toBeInstanceOf(Refusal);
      }
      // Nothing a screen lists carries a code or its fingerprint.
      const listed = JSON.stringify(await signedIn('mahesh', async (s) => [await loadInvitations(s), await loadRequests(s), await loadSentRequests(s), await loadRemoved(s)]));
      expect(listed).not.toMatch(/code|hash/i);
    }),
  );
});
