/**
 * Reading, at every level. The stored levels of the sample family only use a few
 * of the choices a person has, so these tests set every group of every person to
 * each level in turn, and to a random mix, and compare again for every viewer.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { FieldGroup, Visibility } from '../types';
import { differences, publicRelations } from './expected';
import { GROUPS, LEVELS, openDb, type Db, type TestTree } from './harness';

let db: Db;
let tables: string[];
let everyone: string[];

beforeAll(async () => {
  db = await openDb();
  tables = await publicRelations(db);
  everyone = db.data.people.map((p) => p.id);
}, 120_000);

/** A copy of the tree with different levels, stored in the database for the length of `fn`. */
async function withLevels(change: (tree: TestTree) => void, fn: (tree: TestTree) => Promise<void>) {
  const tree = structuredClone(db.data);
  change(tree);
  await db.sandbox(async () => {
    await db.setLevels(tree);
    await fn(tree);
  });
}

/** A small repeatable random number source, so a failing mix can be run again. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('what each viewer can read at every level', () => {
  it.each(LEVELS)('matches the app when every group of every person is set to "%s"', async (level) => {
    await withLevels(
      (tree) => {
        for (const p of tree.people) p.visibility = Object.fromEntries(GROUPS.map((group) => [group, level])) as Record<FieldGroup, Visibility>;
      },
      async (tree) => expect(await differences(db, tree, everyone, tables)).toEqual([]),
    );
  }, 120_000);

  it.each([20261213, 7])('matches the app with a random mix of levels (seed %i)', async (seed) => {
    const next = random(seed);
    await withLevels(
      (tree) => {
        for (const p of tree.people) {
          p.visibility = {};
          for (const group of GROUPS) {
            const pick = Math.floor(next() * (LEVELS.length + 1));
            if (pick < LEVELS.length) p.visibility[group] = LEVELS[pick];
          }
        }
      },
      async (tree) => expect(await differences(db, tree, everyone, tables)).toEqual([]),
    );
  }, 120_000);
});
