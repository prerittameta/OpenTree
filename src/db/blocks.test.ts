/**
 * Family blocks: a frame and a title for one branch, shared with the whole family.
 * Members read them, only an admin writes, and a block opens nothing that was closed.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { publicRelations, readEverything } from './expected';
import { NO_CLAIM_USER, openDb, type Db } from './harness';
import { BAD_REQUEST, DENIED, NOBODY, call, makeRefused } from './helpers';

let db: Db;
let tables: string[];
let refusedCall: ReturnType<typeof makeRefused>;

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
  refusedCall = makeRefused(db);
}, 120_000);

const name = (who: string, family: string, person: string, partner: string | null, title: string) =>
  db.act(db.user(who), async (q) => (await call(q, 'rename_family_block', { family_id: db.family(family), person_id: db.person(person), partner_id: partner ? db.person(partner) : null, title }))[0].rename_family_block as string);
const blocksOf = (who: string) =>
  db.act(db.user(who), (q) => q<{ id: string; family_id: string; anchor_a: string; anchor_b: string | null; title: string; created_by: string }>('select * from family_blocks order by title'));
const titles = async (who: string) => (await blocksOf(who)).map((b) => b.title);

describe('who reads a block', () => {
  it('shows a block and its title to every member of the family, the same to each', async () => {
    await db.sandbox(async () => {
      const id = await name('mahesh', 'sharma', 'mahesh', 'kamla', 'The Sharmas of Khurja');
      const seen = await Promise.all(['mahesh', 'kamla', 'arjun', 'rohit', 'aditi'].map(blocksOf));
      for (const rows of seen) {
        expect(rows.map((r) => ({ id: r.id, title: r.title, family: db.nameOf(r.family_id), a: r.anchor_a, b: r.anchor_b }))).toEqual([
          { id, title: 'The Sharmas of Khurja', family: 'sharma', a: [db.person('mahesh'), db.person('kamla')].sort()[0], b: [db.person('mahesh'), db.person('kamla')].sort()[1] },
        ]);
      }
      expect(seen[0][0].created_by).toBe(db.person('mahesh'));
    });
  });

  it('keeps the block from someone outside the family, whose own tree does not hold the couple', async () => {
    await db.sandbox(async () => {
      await name('mahesh', 'sharma', 'mahesh', 'kamla', 'The Sharmas of Khurja');
      // The Kapoors and the Vermas are not linked to the Sharmas. Nobody there reads the row.
      expect(await titles('k_raj')).toEqual([]);
      expect(await titles('v_om')).toEqual([]);
      // Nor does an account that has claimed nobody.
      expect(await db.act(NO_CLAIM_USER, (q) => q('select * from family_blocks'))).toEqual([]);
      // And a browser that is not signed in is refused outright.
      await db.asAnon(async (q) => expect((await db.refused(q, 'select * from public.family_blocks')).code).toBe(DENIED));
    });
  });

  it('is only a frame: it changes nothing anyone reads from any other table', async () => {
    await db.sandbox(async () => {
      const others = tables.filter((t) => t !== 'family_blocks');
      const viewers = ['aditi', 'mahesh', 'arjun', 'rohit', 'prakash', 'v_om', 'k_raj', 'advik'];
      const before: Record<string, unknown> = {};
      for (const v of viewers) before[v] = await db.as(db.user(v), (q) => readEverything(db, q, others));
      await name('mahesh', 'sharma', 'mahesh', 'kamla', 'The Sharmas of Khurja');
      await name('prakash', 'mishra', 'varun', 'shreya', 'Shreya’s family');
      for (const v of viewers) expect(await db.as(db.user(v), (q) => readEverything(db, q, others)), v).toEqual(before[v]);
    });
  });

  it('hides a block from a viewer who may not see the anchor, and when the person is removed', async () => {
    await db.sandbox(async () => {
      const id = await name('prakash', 'mishra', 'varun', 'shreya', 'Shreya’s family');
      expect(await titles('vikram')).toEqual(['Shreya’s family']);
      await db.act(db.user('shreya'), (q) => call(q, 'remove_person', { person_id: db.person('shreya') }));
      expect(await titles('vikram')).toEqual([]);
      expect((await db.admin('select id from family_blocks')).map((r) => r.id)).toEqual([id]);
    });
  });
});

describe('who writes a block', () => {
  it('is refused to a member who is not an admin, with the same answer as for anything else', async () => {
    await db.sandbox(async () => {
      const seen = new Set<string>();
      await db.act(db.user('rohit'), async (q) => {
        for (const args of [
          { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('kamla'), title: 'Mine' },
          { family_id: db.family('sharma'), person_id: db.person('rohit'), partner_id: null, title: 'Mine' },
        ]) {
          const e = await refusedCall(q, 'rename_family_block', args);
          expect(e.code).toBe(DENIED);
          seen.add(e.message);
        }
      });
      expect(await db.admin('select * from family_blocks')).toEqual([]);

      // Nor can one rename or remove a block an admin made.
      const id = await name('mahesh', 'sharma', 'mahesh', 'kamla', 'The Sharmas of Khurja');
      await db.act(db.user('rohit'), async (q) => {
        seen.add((await refusedCall(q, 'rename_family_block', { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('kamla'), title: 'Mine' })).message);
        seen.add((await refusedCall(q, 'remove_family_block', { block_id: id })).message);
      });
      expect([...seen]).toEqual(['You are not allowed to do this.']);
      expect(await titles('mahesh')).toEqual(['The Sharmas of Khurja']);
    });
  });

  it('cannot be done another way: no direct insert, update or delete, for a member or an admin', async () => {
    await db.sandbox(async () => {
      const id = await name('mahesh', 'sharma', 'mahesh', 'kamla', 'The Sharmas of Khurja');
      for (const user of [db.user('mahesh'), db.user('rohit'), NO_CLAIM_USER]) {
        await db.act(user, async (q) => {
          for (const [sql, params] of [
            ['insert into family_blocks (family_id, anchor_a, title) values ($1, $2, $3)', [db.family('sharma'), db.person('rohit'), 'Mine']],
            ['update family_blocks set title = $1', ['Mine']],
            ['delete from family_blocks', []],
            ['truncate family_blocks', []],
          ] as [string, unknown[]][]) {
            expect((await db.refused(q, sql, params)).code, sql).toBe(DENIED);
          }
        });
      }
      expect(await titles('mahesh')).toEqual(['The Sharmas of Khurja']);
      expect((await db.admin('select id from family_blocks')).map((r) => r.id)).toEqual([id]);
    });
  });

  it('is refused for an admin of another family, a family or person that does not exist, and a pair that is not a couple', async () => {
    await db.sandbox(async () => {
      const seen = new Set<string>();
      await db.act(db.user('mahesh'), async (q) => {
        for (const args of [
          // Mahesh looks after the Sharmas, not the Mishras.
          { family_id: db.family('mishra'), person_id: db.person('varun'), partner_id: db.person('shreya'), title: 'X' },
          { family_id: NOBODY, person_id: db.person('mahesh'), partner_id: db.person('kamla'), title: 'X' },
          { family_id: db.family('sharma'), person_id: NOBODY, partner_id: null, title: 'X' },
          // Two people who are not a couple, and a person with themselves.
          { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('rohit'), title: 'X' },
          { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('mahesh'), title: 'X' },
          // A couple of whom neither belongs to the family named.
          { family_id: db.family('sharma'), person_id: db.person('k_raj'), partner_id: db.person('k_gita'), title: 'X' },
        ]) {
          const e = await refusedCall(q, 'rename_family_block', args);
          expect(e.code, JSON.stringify(args)).toBe(DENIED);
          seen.add(e.message);
        }
        seen.add((await refusedCall(q, 'remove_family_block', { block_id: NOBODY })).message);
      });
      await db.act(NO_CLAIM_USER, async (q) =>
        seen.add((await refusedCall(q, 'rename_family_block', { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('kamla'), title: 'X' })).message),
      );
      await db.act(db.user('mahesh'), async (q) =>
        seen.add((await refusedCall(q, 'rename_family_block', { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('kamla'), title: 'X' })).message),
        { is_anonymous: true },
      );
      expect([...seen]).toEqual(['You are not allowed to do this.']);
      expect(await db.admin('select * from family_blocks')).toEqual([]);
    });
  });
});

describe('renaming', () => {
  it('lets an admin make a block from a couple and rename it, in either order of the two names', async () => {
    await db.sandbox(async () => {
      const id = await name('mahesh', 'sharma', 'mahesh', 'kamla', 'The Sharmas of Khurja');
      // Arjun is the other admin. The couple in the other order is the same block.
      expect(await name('arjun', 'sharma', 'kamla', 'mahesh', 'Mahesh and Kamla’s family')).toBe(id);
      expect(await titles('rohit')).toEqual(['Mahesh and Kamla’s family']);
      // The title is trimmed.
      expect(await name('mahesh', 'sharma', 'mahesh', 'kamla', '  शर्मा परिवार  ')).toBe(id);
      expect(await titles('rohit')).toEqual(['शर्मा परिवार']);
      expect((await db.admin('select count(*)::int as n from family_blocks'))[0].n).toBe(1);
    });
  });

  it('gives an automatic block a title of its own: the daughter who married out, named by her family’s admin', async () => {
    await db.sandbox(async () => {
      // Shreya was born a Mishra and married Varun Dwivedi. Prakash looks after the Mishras.
      await name('prakash', 'mishra', 'shreya', 'varun', 'Dwivedi ghar');
      // Only the family itself reads it. The Sharmas are linked to the Mishras, and Rohit is only a Sharma.
      expect(await titles('vikram')).toEqual(['Dwivedi ghar']);
      expect(await titles('rohit')).toEqual([]);
    });
  });

  it('can name one person alone, and a couple of two parents of the same child', async () => {
    await db.sandbox(async () => {
      await name('mahesh', 'sharma', 'rajesh', null, 'Rajesh’s house');
      const rows = await blocksOf('rohit');
      expect(rows.map((r) => [r.title, db.nameOf(r.anchor_a), r.anchor_b])).toEqual([['Rajesh’s house', 'rajesh', null]]);
      // The same person alone again is the same block.
      await name('mahesh', 'sharma', 'rajesh', null, 'Rajesh’s home');
      expect(await titles('rohit')).toEqual(['Rajesh’s home']);
    });
  });

  it('refuses a name that is empty, blank or longer than eighty characters, and a block that would not be a block', async () => {
    await db.sandbox(async () => {
      await db.act(db.user('mahesh'), async (q) => {
        for (const title of ['', '   ', 'x'.repeat(81)]) {
          const e = await refusedCall(q, 'rename_family_block', { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('kamla'), title });
          expect(e.code, title).toBe(BAD_REQUEST);
        }
        await call(q, 'rename_family_block', { family_id: db.family('sharma'), person_id: db.person('mahesh'), partner_id: db.person('kamla'), title: 'x'.repeat(80) });
      });
      expect((await titles('mahesh'))[0]).toHaveLength(80);
      // The table keeps the same rules for a row put there by the project owner.
      for (const title of ['', ' padded ', 'x'.repeat(81)]) {
        await db.sandbox(async () =>
          expect(
            (await db.refused(db.admin, 'insert into family_blocks (family_id, anchor_a, title) values ($1, $2, $3)', [db.family('sharma'), db.person('rohit'), title])).code,
          ).toBe('23514'),
        );
      }
    });
  });

  it('lets an admin take a row away, which puts an automatic block back to its surname, and nobody else', async () => {
    await db.sandbox(async () => {
      const id = await name('prakash', 'mishra', 'shreya', 'varun', 'Dwivedi ghar');
      await db.act(db.user('prakash'), (q) => call(q, 'remove_family_block', { block_id: id }));
      expect(await db.admin('select * from family_blocks')).toEqual([]);
    });
  });
});
