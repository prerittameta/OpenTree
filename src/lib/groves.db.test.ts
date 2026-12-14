/**
 * Grove cards against the rows a signed-in viewer really receives.
 * Same database-in-the-test as remote.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { openDb, type Db } from '../db/harness';
import { call } from '../db/helpers';
import { asAccount } from '../dev/sqlStore';
import { buildGraph } from './graph';
import { groveCards } from './groves';
import { loadTree } from './remote';

let db: Db;
beforeAll(async () => {
  db = await openDb();
}, 120_000);

const treeOf = (who: string) => asAccount(db.pg, db.user(who), loadTree);

describe('grove cards match the tree the database sent', () => {
  it(
    'lists only the families that viewer was sent, and sizes them from those rows',
    async () => {
      await db.sandbox(async () => {
      for (const viewer of ['arjun', 'rohit', 'vikram', 'g_ravi', 'v_neel', 'k_raj']) {
        const tree = (await treeOf(viewer))!;
        const cards = groveCards(tree, buildGraph(tree));
        expect(cards.map((c) => c.familyId).sort(), viewer).toEqual(tree.families.map((f) => f.id).sort());
        for (const card of cards) {
          const people = tree.people.filter((p) => p.families.includes(card.familyId));
          expect(card.size, `${viewer} ${card.familyId}`).toBe(people.length);
          if (card.role === 'Linked') {
            expect(card.admins, card.familyId).toBeNull();
            expect(card.adminsLabel).toBe('not shown');
            for (const adminId of tree.families.find((f) => f.id === card.familyId)?.admins ?? []) {
              const admin = tree.people.find((p) => p.id === adminId);
              const name = admin ? `${admin.given} ${admin.surname}`.trim() : '';
              if (name) expect(card.adminsLabel, name).not.toContain(name);
            }
          }
          for (const person of tree.people) {
            if (person.seen?.includes('identity')) continue;
            const name = `${person.given} ${person.surname}`.trim();
            if (name) expect(card.place, `${viewer} ${person.id}`).not.toContain(name);
          }
        }
      }
      });
    },
    120_000,
  );

  it(
    'leaves a removed person and a held person out of Size',
    async () => {
      await db.sandbox(async () => {
        const step = async (label: string, work: () => Promise<void>) => {
          await db.admin('savepoint grove_step');
          try {
            await work();
            await db.admin('release savepoint grove_step');
          } catch (error) {
            await db.admin('rollback to savepoint grove_step');
            throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
          }
        };
        let removedId = '';
        await step('insert', async () => {
          const [removed] = await db.admin<{ id: string }>('insert into people default values returning id');
          removedId = removed.id;
          await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [db.family('sharma'), removed.id]);
          await db.admin(`update person_identity set given = 'Gone', surname = 'Sharma' where person_id = $1`, [removed.id]);
        });
        await step('remove', () => db.act(db.user('arjun'), (q) => call(q, 'remove_person', { person_id: removedId })).then(() => undefined));
        // A child on hold for Karan is hidden from him until he agrees. Megha, who asked, may still see them.
        await step('hold', () =>
          db.act(db.user('megha'), (q) =>
            call(q, 'ask_to_add_relative', {
              base_id: db.person('megha'),
              kind: 'child',
              given: 'Held',
              surname: 'Shukla',
              gender: 'f',
              other_parent_id: db.person('karan'),
            }),
          ).then(() => undefined),
        );

        const members = await db.admin<{ n: string }>('select count(*)::text as n from family_members where family_id = $1', [db.family('sharma')]);
        const rohit = (await treeOf('rohit'))!;
        const karan = (await treeOf('karan'))!;
        const sharma = groveCards(rohit, buildGraph(rohit)).find((c) => c.name === 'Sharma')!;
        expect(rohit.people.some((p) => p.given === 'Gone')).toBe(false);
        expect(karan.people.some((p) => p.given === 'Held')).toBe(false);
        expect(sharma.size).toBe(rohit.people.filter((p) => p.families.includes(sharma.familyId)).length);
        expect(Number(members[0].n)).toBeGreaterThan(sharma.size);
      });
    },
    120_000,
  );
});
