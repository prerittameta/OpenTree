import { describe, expect, it } from 'vitest';
import { testTree } from '../db/harness';
import type { TreeData } from '../types';
import { buildGraph } from './graph';
import { groveCards, groveShape, treesHeading } from './groves';

function seenBy(viewer: string): TreeData {
  const data = testTree();
  data.meId = viewer;
  return data;
}

describe('groveCards', () => {
  it('names the count the way the home heading does', () => {
    expect(treesHeading(1)).toBe('One tree, still growing');
    expect(treesHeading(4)).toBe('Four trees, still growing');
  });

  it('shows Arjun his two trees and the Gupta tree linked through Mishra, and no one else', () => {
    const data = seenBy('arjun');
    const cards = groveCards(data, buildGraph(data));
    expect(cards.map((c) => [c.familyId, c.role])).toEqual([
      ['sharma', 'Admin'],
      ['mishra', 'Member'],
      ['gupta', 'Linked'],
    ]);
    expect(cards.map((c) => c.familyId)).not.toContain('verma');
    expect(cards.map((c) => c.familyId)).not.toContain('kapoor');
    const gupta = cards.find((c) => c.familyId === 'gupta')!;
    expect(gupta.admins).toBeNull();
    expect(gupta.adminsLabel).toBe('not shown');
    expect(gupta.joined).toBe('Linked with Mishra');
    expect(gupta.place).not.toMatch(/Ravi|Asha|Tina/);
    expect(JSON.stringify(gupta)).not.toMatch(/Ravi|Asha|Tina/);
    const sharma = cards.find((c) => c.familyId === 'sharma')!;
    expect(sharma.adminsLabel).toContain('You');
    expect(sharma.adminsLabel).toContain('Mahesh Sharma');
    expect(sharma.joined).toBe('You belong here');
    expect(sharma.place).toContain('Suresh Sharma');
    expect(sharma.place).toContain('Meena Sharma');
    expect(sharma.size).toBe(data.people.filter((p) => p.families.includes('sharma')).length);
    expect(sharma.sizeLabel).toBe(`${sharma.size} people you can see`);
  });

  it('does not show Rohit a family that is only linked to Mishra', () => {
    const data = seenBy('rohit');
    const cards = groveCards(data, buildGraph(data));
    expect(cards.map((c) => c.familyId).sort()).toEqual(['mishra', 'sharma']);
    const mishra = cards.find((c) => c.familyId === 'mishra')!;
    expect(mishra.role).toBe('Linked');
    expect(mishra.admins).toBeNull();
    expect(mishra.joined).toBe('Linked with Sharma');
    expect(mishra.place).toBe('No parent or partner of yours is in this tree');
    expect(JSON.stringify(mishra)).not.toMatch(/Prakash|Sunita|Vikram/);
  });

  it('shows Neel the Verma tree and Kapoor, which is linked only to Verma, and not Sharma', () => {
    const data = seenBy('v_neel');
    const cards = groveCards(data, buildGraph(data));
    expect(cards.map((c) => [c.familyId, c.role])).toEqual([
      ['verma', 'Member'],
      ['kapoor', 'Linked'],
    ]);
    expect(cards.find((c) => c.familyId === 'kapoor')!.adminsLabel).toBe('not shown');
  });

  it('never puts a locked name on Your place', () => {
    const data = seenBy('arjun');
    const me = data.people.find((p) => p.id === 'arjun')!;
    me.parents = [...me.parents, 'g_tina'];
    const gupta = groveCards(data, buildGraph(data)).find((c) => c.familyId === 'gupta')!;
    expect(gupta.place).not.toMatch(/Tina/);
    expect(gupta.place).toContain('name is not shown');
  });

  it('draws a capped shape from the people in the payload, not from their names', () => {
    const data = seenBy('arjun');
    const named = groveShape(data, 'sharma');
    expect(named.sapling).toBe(false);
    expect(named.rows.every((n) => n >= 1 && n <= 3)).toBe(true);
    expect(named.rows.some((n) => n === 3)).toBe(true);
    for (const person of data.people) {
      person.given = '';
      person.surname = '';
      person.seen = (person.seen ?? ['identity']).filter((group) => group !== 'identity');
    }
    expect(groveShape(data, 'sharma')).toEqual(named);

    const small = seenBy('arjun');
    small.people = [
      { ...small.people.find((p) => p.id === 'arjun')!, families: ['only'], parents: [] },
      { ...small.people.find((p) => p.id === 'kabir')!, families: ['only'], parents: ['arjun'] },
    ];
    expect(groveShape(small, 'only')).toEqual({ rows: [1, 1], sapling: false });
    small.people.push(
      { ...small.people[1], id: 'a', parents: ['arjun'] },
      { ...small.people[1], id: 'b', parents: ['arjun'] },
      { ...small.people[1], id: 'c', parents: ['arjun'] },
    );
    expect(groveShape(small, 'only').rows).toEqual([1, 3]);

    const alone = seenBy('arjun');
    alone.people = alone.people.filter((p) => p.id === 'arjun').map((p) => ({ ...p, families: ['sharma'], parents: [] }));
    expect(groveShape(alone, 'sharma')).toEqual({ rows: [1], sapling: true });
  });

  it('counts only people present for that viewer, so a removed person is absent', () => {
    const data = seenBy('k_raj');
    const before = groveCards(data, buildGraph(data)).find((c) => c.familyId === 'kapoor')!.size;
    data.people = data.people.filter((p) => p.id !== 'k_nia');
    const after = groveCards(data, buildGraph(data)).find((c) => c.familyId === 'kapoor')!.size;
    expect(after).toBe(before - 1);
  });
});
