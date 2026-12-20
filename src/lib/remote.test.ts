/**
 * Loading and saving the tree through the database's own tables and functions,
 * against the real migrations in a database inside the test process. Each test
 * signs in the way the hosted API presents an account, and the database decides
 * what comes back.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { expectedFor, graphOf, sees } from '../db/expected';
import { GROUPS, MIGRATIONS, NO_CLAIM_USER, openDb, type Db } from '../db/harness';
import { asAccount } from '../dev/sqlStore';
import type { Person, TreeData } from '../types';
import { Refusal, type Store } from './backend';
import { buildGraph, fullName } from './graph';
import { kinshipFrom, shortLabel } from './kinship';
import { computeLayout } from './layout';
import { canEdit, canSee } from './privacy';
import { CANNOT_ADD, DATABASE_WORDS, addRelative, applyGoogleDetails, dateParts, explain, isPhoto, loadTree, savePerson, startFamily } from './remote';

let db: Db;
beforeAll(async () => {
  db = await openDb();
}, 120_000);

/** Signs in as the account of one person in the test tree. Whatever it changes stays until the test ends. */
const signedIn = <T>(who: string, work: (store: Store) => Promise<T>) => asAccount(db.pg, db.user(who), work);
/** Everything a test changes is undone afterwards. */
const scene = (work: () => Promise<void>) => () => db.sandbox(work);

const treeOf = async (who: string) => (await signedIn(who, loadTree))!;
const find = (tree: TreeData, who: string) => tree.people.find((p) => p.id === db.person(who));

describe('the blocks a family shares', () => {
  it(
    'reach every member as the same titles, and a tree that has none has no list',
    scene(async () => {
      expect((await treeOf('rohit')).blocks).toBeUndefined();
      await signedIn('mahesh', (store) => store.call('rename_family_block', { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('kamla'), title: 'The Sharmas of Khurja' }));
      for (const viewer of ['mahesh', 'kamla', 'rohit']) {
        const blocks = (await treeOf(viewer)).blocks ?? [];
        expect(blocks.map((b) => ({ family: db.nameOf(b.familyId), title: b.title, people: [b.a, b.b].map((id) => db.nameOf(id!)).sort() })), viewer).toEqual([
          { family: 'sharma', title: 'The Sharmas of Khurja', people: ['kamla', 'mahesh'] },
        ]);
      }
      expect((await treeOf('k_raj')).blocks).toBeUndefined();
    }),
  );

  it(
    'are left out, not an error, when the project has no such table yet',
    scene(async () => {
      const tree = await signedIn('rohit', (store) =>
        loadTree({
          ...store,
          rows: (source, order, isFunction) => (source === 'family_blocks' ? Promise.reject(new Refusal('42P01', 'no such table')) : store.rows(source, order, isFunction)),
        }),
      );
      expect(tree?.people.length).toBeGreaterThan(10);
      expect(tree?.blocks).toBeUndefined();
    }),
  );
});

describe('loading the tree from the database', () => {
  it(
    'gives an account that has claimed nobody no tree at all',
    scene(async () => {
      expect(await asAccount(db.pg, NO_CLAIM_USER, loadTree)).toBeNull();
    }),
  );

  it(
    'holds, for every viewer, exactly the people and details the rules let them see',
    scene(async () => {
      const g = graphOf(db.data);
      for (const viewer of ['arjun', 'rohit', 'mahesh', 'vikram', 'shreya', 'aarav', 'g_ravi', 'tanvi', 'v_neel', 'k_raj', 'k_sita', 'k_bal']) {
        const tree = await treeOf(viewer);
        const want = expectedFor(db.data, viewer);
        expect(tree.meId, viewer).toBe(db.person(viewer));
        expect(tree.people.map((p) => db.nameOf(p.id)).sort(), viewer).toEqual((want.people as { id: string }[]).map((p) => p.id).sort());

        for (const p of tree.people) {
          const real = db.data.people.find((x) => x.id === db.nameOf(p.id))!;
          for (const group of GROUPS) {
            const shown = sees(db.data, g, viewer, real, group);
            expect(p.seen!.includes(group), `${viewer} sees ${real.id} ${group}`).toBe(shown);
            // The screens ask canSee, which must answer as the server did.
            expect(canSee(tree, buildGraph(tree), tree.meId, p, group)).toBe(shown);
          }
          const named = sees(db.data, g, viewer, real, 'identity');
          expect(fullName(p)).toBe(named ? fullName(real) : 'Unnamed');
          expect(p.photo ?? null).toBe(named ? (real.photo ?? null) : null);
          expect(p.phone).toBe(sees(db.data, g, viewer, real, 'contact') ? real.phone : undefined);
          expect(p.gotra).toBe(sees(db.data, g, viewer, real, 'heritage') ? real.gotra : undefined);
          expect(p.bloodGroup).toBe(sees(db.data, g, viewer, real, 'personal') ? real.bloodGroup : undefined);
          expect(p.birthTime, `${viewer} sees ${real.id} birth time`).toBe(sees(db.data, g, viewer, real, 'birthday') ? real.birthTime : undefined);
          expect(p.birthPlace, `${viewer} sees ${real.id} birth place`).toBe(sees(db.data, g, viewer, real, 'birthday') ? real.birthPlace : undefined);
          expect(p.gender).toBe(real.gender);

          // The year of birth and the day arrive separately.
          const born = dateParts(real.birthDate);
          const year = sees(db.data, g, viewer, real, 'personal');
          const day = sees(db.data, g, viewer, real, 'birthday');
          if (year && born) expect(dateParts(p.birthDate)).toEqual(day ? born : { year: born.year, month: undefined, day: undefined });
          else expect(p.birthDate).toBeUndefined();
          if (!year && day && born?.month && born.day) expect(p.birthday).toBe(real.birthDate!.slice(5));
          else expect(p.birthday).toBeUndefined();
        }
      }
    }),
    120_000,
  );

  it(
    'names every relation as the prototype does, though most dates of birth stay on the server',
    scene(async () => {
      const full = graphOf(db.data);
      for (const viewer of ['arjun', 'meena', 'rohit', 'vikram', 'savitri']) {
        const tree = await treeOf(viewer);
        const graph = buildGraph(tree);
        const here = kinshipFrom(graph, tree.meId);
        const there = kinshipFrom(full, viewer);
        // Most years of birth are hidden from this viewer, so the order of siblings has to come from the server.
        expect(tree.people.filter((p) => !p.birthDate).length).toBeGreaterThan(20);
        const visible = new Set(tree.people.map((p) => db.nameOf(p.id)));
        let compared = 0;
        for (const p of tree.people) {
          const want = there.get(db.nameOf(p.id));
          // A path through someone this viewer cannot see is not one the app can walk.
          if (!want || !want.people.every((id) => visible.has(id))) continue;
          const got = here.get(p.id);
          expect(shortLabel(got, 'hi'), `${viewer} to ${db.nameOf(p.id)}`).toBe(shortLabel(want, 'hi'));
          expect(got?.descEn).toBe(want.descEn);
          compared++;
        }
        expect(compared).toBeGreaterThan(40);
      }
    }),
    120_000,
  );

  it(
    'copes with a tree that has parts the viewer may not see',
    scene(async () => {
      // Rohit is a Sharma only. The Mishras are a linked family: their children and Shreya stay locked.
      const tree = await treeOf('rohit');
      const graph = buildGraph(tree);
      const locked = tree.people.filter((p) => !canSee(tree, graph, tree.meId, p, 'identity')).map((p) => db.nameOf(p.id));
      expect(locked.sort()).toEqual(['diya', 'reyansh', 'saanvi', 'shreya']);
      for (const id of locked) {
        const card = find(tree, id)!;
        expect(card).toMatchObject({ given: '', surname: '', seen: [] });
        expect(card.visibility).toBeUndefined();
        // A locked card still has its place: its parents, and a relation name.
        expect(kinshipFrom(graph, tree.meId).get(card.id)?.steps.length).toBeGreaterThan(0);
      }
      expect(computeLayout(tree, graph).cards.size).toBe(tree.people.length);

      // Zoya's father is outside every family Tanvi's cousins belong to: they see a child with one parent.
      const zoya = find(await treeOf('karan'), 'n_zoya')!;
      expect(zoya.parents).toEqual([db.person('tanvi')]);

      // Every viewer's tree can be laid out, whatever is missing from it.
      for (const viewer of db.data.people.map((p) => p.id)) {
        const partial = await treeOf(viewer);
        expect(computeLayout(partial, buildGraph(partial)).cards.size, viewer).toBe(partial.people.length);
      }
    }),
    120_000,
  );

  it(
    'does not draw two people who have parted as a couple',
    scene(async () => {
      // Raj and Sita divorced; their daughter Anu sees both, and may know it ended.
      const tree = await treeOf('k_anu');
      const graph = buildGraph(tree);
      const [raj, sita, gita] = ['k_raj', 'k_sita', 'k_gita'].map((id) => db.person(id));
      expect(tree.unions.find((u) => [u.a, u.b].includes(raj) && [u.a, u.b].includes(sita))?.ended).toBe('parted');
      expect(graph.partners.get(raj)).toEqual([gita]);
      expect(graph.partners.get(sita)).toEqual([]);
      // A marriage that ended when a partner died is still drawn.
      const sharma = await treeOf('arjun');
      const savitri = db.person('savitri');
      expect(sharma.unions.find((u) => [u.a, u.b].includes(savitri))?.ended).toBe('death');
      expect(buildGraph(sharma).partners.get(savitri)).toEqual([db.person('ramprasad')]);
    }),
  );
});

describe('what a relative wrote is shown, never run or fetched', () => {
  it(
    'shows a photo only when it is a picture stored whole, not an address on another site',
    scene(async () => {
      const picture = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2w==';
      const set = (who: string, photo: string) => db.admin('update person_identity set photo = $2 where person_id = $1', [db.person(who), photo]);
      await set('mahesh', picture);
      await set('kamla', 'https://elsewhere.example/who-is-looking.png');
      await set('rajesh', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=');
      await set('pooja', 'javascript:alert(1)');
      const tree = await treeOf('arjun');
      expect(find(tree, 'mahesh')!.photo).toBe(picture);
      for (const who of ['kamla', 'rajesh', 'pooja']) expect(find(tree, who)!.photo, who).toBeUndefined();
      expect(isPhoto(picture)).toBe(true);
    }),
  );
});

describe('saving through the database', () => {
  const stored = async (table: string, who: string) => (await db.admin(`select * from ${table} where person_id = $1`, [db.person(who)]))[0];

  it(
    'saves a person’s changes to their own profile, group by group',
    scene(async () => {
      const before = find(await treeOf('arjun'), 'arjun')!;
      const after: Person = {
        ...before,
        nickname: 'Arju',
        occupation: 'Teacher',
        gotra: undefined,
        birthDate: '1995-9-13',
        bloodGroup: 'O-',
        phone: '+91 99999 00000',
        gender: 'o',
        visibility: { ...before.visibility, contact: 'family', about: 'me' },
      };
      expect(await signedIn('arjun', (store) => savePerson(store, before, after))).toEqual([]);

      const mine = find(await treeOf('arjun'), 'arjun')!;
      expect(mine).toMatchObject({ nickname: 'Arju', occupation: 'Teacher', birthDate: '1995-09-13', bloodGroup: 'O-', phone: '+91 99999 00000', gender: 'o' });
      expect(mine.gotra).toBeUndefined();
      expect(mine.visibility).toMatchObject({ contact: 'family', about: 'me' });

      // The new levels hold for everyone else at once: an uncle now gets the phone, and no longer the work.
      const seenByUncle = find(await treeOf('mahesh'), 'arjun')!;
      expect(seenByUncle.phone).toBe('+91 99999 00000');
      expect(seenByUncle.occupation).toBeUndefined();
      expect(seenByUncle.seen).not.toContain('about');
    }),
  );

  it(
    'says in plain words which parts the database refused, and saves the rest',
    scene(async () => {
      // Arjun is an admin of the Sharmas: he may edit Mahesh's profile, but only the groups he can see.
      const tree = await treeOf('arjun');
      const before = find(tree, 'mahesh')!;
      expect(canEdit(tree, buildGraph(tree), tree.meId, before)).toBe(true);
      expect(before.seen).not.toContain('contact');

      const after: Person = { ...before, city: 'Meerut', phone: '+91 11111 11111', deceased: true, visibility: { about: 'linked' } };
      const problems = await signedIn('arjun', (store) => savePerson(store, before, after));
      expect(problems).toEqual([
        'Contact and social: you are not allowed to change this.',
        'Who can see “About”: only Mahesh can choose this once they have an account of their own.',
      ]);

      expect((await stored('person_about', 'mahesh')).city).toBe('Meerut');
      expect((await stored('person_contact', 'mahesh')).phone).toBe(db.data.people.find((p) => p.id === 'mahesh')!.phone);
      // Whoever may edit the name may record that the person has passed away.
      expect((await stored('person_identity', 'mahesh')).deceased).toBe(true);
      expect(await db.admin('select 1 from person_visibility where person_id = $1', [db.person('mahesh')])).toEqual([]);
    }),
  );

  it(
    'refuses a change to someone the account may not edit',
    scene(async () => {
      const tree = await treeOf('rohit');
      const before = find(tree, 'mahesh')!;
      expect(canEdit(tree, buildGraph(tree), tree.meId, before)).toBe(false);
      const problems = await signedIn('rohit', (store) => savePerson(store, before, { ...before, given: 'Changed', occupation: 'Changed' }));
      expect(problems).toEqual(['Name and photo: you are not allowed to change this.', 'About: you are not allowed to change this.']);
      expect((await stored('person_identity', 'mahesh')).given).toBe('Mahesh');
    }),
  );

  it(
    'keeps a date in the form the tables hold, and says so when one cannot be stored',
    scene(async () => {
      const before = find(await treeOf('arjun'), 'arjun')!;
      await signedIn('arjun', (store) => savePerson(store, before, { ...before, birthDate: '1995' }));
      expect(await stored('person_birthday', 'arjun')).toMatchObject({ birth_month: null, birth_day: null });
      expect((await stored('person_personal', 'arjun')).birth_year).toBe(1995);

      const tooLong = await signedIn('arjun', (store) => savePerson(store, before, { ...before, city: 'x'.repeat(300) }));
      expect(tooLong).toEqual(['About: this is too long, or not written the way the tree expects. Shorten it or check the dates, then try again.']);
    }),
  );
});

describe('adding relatives through the database', () => {
  it(
    'refuses, in plain words, a relative that would be given to someone else who has an account',
    scene(async () => {
      // Every profile in the test tree has an account, so Arjun's wife and children would gain a relative unasked.
      const error = await signedIn('arjun', (store) =>
        addRelative(store, 'child', db.person('arjun'), { given: 'Naina', surname: 'Sharma', gender: 'f', otherParentId: db.person('ishita') }),
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Refusal);
      expect(explain(error, CANNOT_ADD)).toBe(CANNOT_ADD);
      expect((await treeOf('arjun')).people.some((p) => p.given === 'Naina')).toBe(false);
    }),
  );

  it(
    'adds a child, a partner, a parent and a sibling where nobody else has an account',
    scene(async () => {
      await db.admin('delete from person_claims where person_id <> $1', [db.person('arjun')]);
      const arjun = db.person('arjun');

      const childId = await signedIn('arjun', (store) =>
        addRelative(store, 'child', arjun, { given: 'Naina', surname: 'Sharma', gender: 'f', otherParentId: db.person('ishita'), birthDate: '2026-03-04' }),
      );
      const partnerId = await signedIn('arjun', (store) => addRelative(store, 'partner', db.person('aditi'), { given: 'Kunal', surname: 'Vyas', gender: 'm' }));
      const parentId = await signedIn('arjun', (store) => addRelative(store, 'parent', db.person('ishita'), { given: 'Ramesh', surname: 'Dubey', gender: 'm', deceased: true }));
      const siblingId = await signedIn('arjun', (store) => addRelative(store, 'sibling', arjun, { given: 'Dhruv', surname: 'Sharma', gender: 'm', birthDate: '2003' }));

      const tree = await treeOf('arjun');
      const graph = buildGraph(tree);
      const kin = kinshipFrom(graph, tree.meId);
      const byId = new Map(tree.people.map((p) => [p.id, p]));

      expect(byId.get(childId)).toMatchObject({ given: 'Naina', birthDate: '2026-03-04', parents: [arjun, db.person('ishita')] });
      expect(kin.get(childId)?.roman).toBe('Beti');
      expect(kin.get(partnerId)?.roman).toBe('Jija');
      expect(byId.get(parentId)).toMatchObject({ given: 'Ramesh', deceased: true });
      expect(kin.get(parentId)?.roman).toBe('Sasur');
      // No place among the siblings has been set for him, so the year he was given decides.
      expect(byId.get(siblingId)!.places).toBeUndefined();
      expect(kin.get(siblingId)?.descEn).toBe('younger brother');
      expect(computeLayout(tree, graph).cards.size).toBe(tree.people.length);

      // What the database words for people is passed on as it is.
      const noName = await signedIn('arjun', (store) => addRelative(store, 'child', arjun, { given: ' ', surname: '', gender: 'f' })).catch((e: unknown) => e);
      expect(explain(noName, CANNOT_ADD)).toBe('Add a first name to continue.');
    }),
  );

  it(
    'starts a new tree for an account that has claimed nobody',
    scene(async () => {
      await asAccount(db.pg, NO_CLAIM_USER, (store) => startFamily(store, { familyName: 'Rao', given: 'Lakshmi', surname: 'Rao', gender: 'f' }));
      const tree = (await asAccount(db.pg, NO_CLAIM_USER, loadTree))!;
      expect(tree.people).toHaveLength(1);
      expect(tree.people[0]).toMatchObject({ id: tree.meId, given: 'Lakshmi', surname: 'Rao', gender: 'f' });
      expect(tree.families).toMatchObject([{ name: 'Rao', admins: [tree.meId] }]);

      const again = await asAccount(db.pg, NO_CLAIM_USER, (store) => startFamily(store, { familyName: 'Rao', given: 'Lakshmi', surname: 'Rao', gender: 'f' })).catch((e: unknown) => e);
      expect(explain(again, 'no')).toBe('no');
    }),
  );

  it(
    'puts the name and photo a person took from Google on their own new profile, and on nobody else’s',
    scene(async () => {
      const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBD';
      const me = await asAccount(db.pg, NO_CLAIM_USER, async (store) => {
        const id = await startFamily(store, { familyName: 'Rao', given: 'Kav', surname: '', gender: 'f' });
        expect(await applyGoogleDetails(store, id, { given: 'Kavya', surname: 'Rao', photo })).toBe(true);
        return id;
      });
      const tree = (await asAccount(db.pg, NO_CLAIM_USER, loadTree))!;
      expect(tree.meId).toBe(me);
      expect(tree.people[0]).toMatchObject({ given: 'Kavya', surname: 'Rao', photo });

      // A picture that is not stored whole is not saved, and the server refuses another person's profile.
      await asAccount(db.pg, NO_CLAIM_USER, async (store) => {
        expect(await applyGoogleDetails(store, me, { photo: 'https://lh3.googleusercontent.com/a/x' })).toBe(true);
      });
      expect(((await asAccount(db.pg, NO_CLAIM_USER, loadTree))!).people[0].photo).toBe(photo);
      expect(await asAccount(db.pg, NO_CLAIM_USER, (store) => applyGoogleDetails(store, db.person('arjun'), { given: 'Someone', photo }))).toBe(false);
      expect(find(await treeOf('arjun'), 'arjun')?.given).not.toBe('Someone');
    }),
  );
});

describe('what to say when the server says no', () => {
  it('is a plain sentence for each kind of refusal', () => {
    expect(explain(new Refusal('network', 'TypeError: Failed to fetch'))).toBe('Could not reach the server. Check your connection and try again.');
    expect(explain(new Refusal('42501', 'new row violates row-level security policy'))).toBe('You are not allowed to change this.');
    expect(explain(new Refusal('22023', 'Choose a level that still includes you.'))).toBe('Choose a level that still includes you.');
    // Only the database's own sentences are passed on. Anything else under the same code is not.
    expect(explain(new Refusal('22023', 'invalid input for parameter "x": <b>internal</b>'))).toMatch(/^This is too long/);
    expect(explain(new Refusal('23514', 'value for domain short_text violates check constraint'))).toMatch(/^This is too long/);
    expect(explain(new Error('boom'))).toBe('Something went wrong and this was not saved. Try again in a little while.');
  });

  it('knows every sentence the migrations word for people', () => {
    const worded = MIGRATIONS.flatMap((m) => [...m.sql.matchAll(/raise exception '((?:[^']|'')+)' using errcode = '22023'/g)].map((found) => found[1].replace(/''/g, '’')));
    expect(worded.length).toBeGreaterThan(10);
    for (const sentence of worded) expect(DATABASE_WORDS.has(sentence), sentence).toBe(true);
  });
});
