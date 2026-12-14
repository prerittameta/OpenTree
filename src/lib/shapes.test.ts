import { describe, expect, it } from 'vitest';
import { sampleData } from '../data/sample';
import type { Person, TreeData, Union } from '../types';
import { buildGraph } from './graph';
import { kinshipBetween } from './kinship';
import { CARD_W, computeLayout } from './layout';

function person(id: string, gender: Person['gender'], parents: string[] = [], stepParents?: string[]): Person {
  return { id, given: id, surname: 'Test', gender, parents, families: ['f'], stepParents };
}

function tree(people: Person[], unions: Union[]): TreeData {
  return {
    version: 1,
    people,
    unions,
    families: [{ id: 'f', name: 'Test', color: 'marigold', admins: [] }],
    links: [],
    meId: people[0].id,
  };
}

describe('layout of family shapes', () => {
  it('draws one person with the first marriage on the left and the next on the right', () => {
    const data = tree(
      [person('dinesh', 'm'), person('anita', 'f'), person('rashmi', 'f'), person('rohit', 'm', ['dinesh', 'anita']), person('priya', 'f', ['dinesh', 'rashmi'])],
      [
        { id: 'u1', a: 'dinesh', b: 'anita', marriedOn: '1992', orderA: 1, orderB: 1 },
        { id: 'u2', a: 'dinesh', b: 'rashmi', marriedOn: '1999', orderA: 2, orderB: 1 },
      ],
    );
    const g = buildGraph(data);
    const layout = computeLayout(data, g);
    const anita = layout.cards.get('anita')!;
    const dinesh = layout.cards.get('dinesh')!;
    const rashmi = layout.cards.get('rashmi')!;
    expect(anita.x).toBeLessThan(dinesh.x);
    expect(rashmi.x).toBeGreaterThan(dinesh.x);
    expect(anita.y).toBe(dinesh.y);
    expect(rashmi.y).toBe(dinesh.y);
    expect(layout.cards.get('rohit')!.x).toBeLessThan(layout.cards.get('priya')!.x);
    expect(layout.couples.every((c) => c.kind === 'married')).toBe(true);
    expect(kinshipBetween(g, 'dinesh', 'anita')!.en).toBe('First wife');
    expect(kinshipBetween(g, 'dinesh', 'rashmi')!.en).toBe('Second wife');
  });

  it('keeps a parted couple on one row with a dashed open line, and does not name the ending', () => {
    const data = tree(
      [person('rajesh', 'm'), person('pooja', 'f'), person('aarav', 'm', ['rajesh', 'pooja'])],
      [{ id: 'u', a: 'rajesh', b: 'pooja', marriedOn: '1990', ended: 'parted', endedHow: 'divorce' }],
    );
    const g = buildGraph(data);
    const layout = computeLayout(data, g);
    expect(layout.cards.get('rajesh')!.y).toBe(layout.cards.get('pooja')!.y);
    expect(layout.couples.map((c) => c.kind)).toEqual(['parted']);
    expect(g.partners.get('rajesh')).toEqual([]);
    expect(kinshipBetween(g, 'rajesh', 'pooja')!.en).toBe('Former wife');
    expect(kinshipBetween(g, 'rajesh', 'pooja')!.en).not.toMatch(/divorce|separation/i);
  });

  it('draws partners who did not marry with no knot', () => {
    const data = tree(
      [person('gaurav', 'm'), person('swati', 'f'), person('tara', 'f', ['gaurav', 'swati'])],
      [{ id: 'u', a: 'gaurav', b: 'swati', married: false }],
    );
    const layout = computeLayout(data, buildGraph(data));
    expect(layout.couples.map((c) => c.kind)).toEqual(['partner']);
    expect(kinshipBetween(buildGraph(data), 'gaurav', 'swati')!.en).toBe('Partner');
  });

  it('hangs a child from the one known parent and links a step-parent without a marriage', () => {
    const data = tree(
      [person('sneha', 'f'), person('mohan', 'm'), person('dev', 'm', ['sneha'], ['mohan'])],
      [],
    );
    const g = buildGraph(data);
    const layout = computeLayout(data, g);
    expect(layout.couples).toEqual([]);
    expect(layout.childLinks.get('dev')!.parents).toEqual(['sneha']);
    expect(layout.stepLinks.map((l) => l.parentId)).toEqual(['mohan']);
    expect(Math.abs(layout.cards.get('sneha')!.y - layout.cards.get('mohan')!.y)).toBe(0);
    expect(Math.abs(layout.cards.get('sneha')!.x - layout.cards.get('mohan')!.x)).toBeGreaterThanOrEqual(CARD_W);
    expect(kinshipBetween(g, 'dev', 'mohan')!.en).toBe('step-father');
  });

  it('names a half-brother and a step-brother from the terms, and a brother when no place is set', () => {
    const half = tree(
      [
        person('mother', 'f'),
        person('father', 'm'),
        person('other', 'm'),
        person('me', 'm', ['mother', 'father']),
        person('half', 'm', ['mother', 'other']),
      ],
      [],
    );
    expect(kinshipBetween(buildGraph(half), 'me', 'half')!.hi).toBe('सौतेला भाई');

    const step = tree(
      [person('me', 'm', ['mother']), person('mother', 'f'), person('stepdad', 'm'), person('stepbro', 'm', ['stepdad'])],
      [],
    );
    step.people[0].stepParents = ['stepdad'];
    const sg = buildGraph(step);
    expect(kinshipBetween(sg, 'me', 'stepbro')!.hi).toBe('स्टेप भाई');

    const younger = person('young', 'm', ['mother']);
    const older = person('old', 'm', ['mother']);
    older.places = { mother: 1 };
    younger.places = { mother: 2 };
    const siblings = tree([person('mother', 'f'), younger, older], []);
    const g = buildGraph(siblings);
    expect(kinshipBetween(g, 'young', 'old')!.en).toBe('elder brother');
    expect(kinshipBetween(g, 'old', 'young')!.en).toBe('younger brother');
    const unset = tree([person('mother', 'f'), person('a', 'm', ['mother']), person('b', 'm', ['mother'])], []);
    expect(kinshipBetween(buildGraph(unset), 'a', 'b')!.en).toBe('brother');
  });
});

describe('what a viewer who cannot see every marriage is told', () => {
  it('does not number marriages whose order is not known', () => {
    const data = tree(
      [person('dinesh', 'm'), person('anita', 'f'), person('rashmi', 'f')],
      [
        { id: 'u1', a: 'dinesh', b: 'anita' },
        { id: 'u2', a: 'dinesh', b: 'rashmi', marriedOn: '1999', orderA: 2, orderB: 1 },
      ],
    );
    const g = buildGraph(data);
    expect(kinshipBetween(g, 'dinesh', 'anita')!.en).toBe('wife');
    expect(kinshipBetween(g, 'dinesh', 'rashmi')!.en).toBe('wife');
  });

  it('calls a step-parent’s child a stepson, not a son', () => {
    const data = tree([person('mohan', 'm'), person('dev', 'm', [], ['mohan'])], []);
    expect(kinshipBetween(buildGraph(data), 'mohan', 'dev')!.en).toBe('stepson');
  });
});

describe('a third marriage', () => {
  it('sits on a second row under the spouse beside the person, joined by a line that ends on both cards', () => {
    const data = tree(
      [person('dinesh', 'm'), person('a', 'f'), person('b', 'f'), person('c', 'f'), person('kid', 'm', ['dinesh', 'c'])],
      [
        { id: 'u1', a: 'dinesh', b: 'a', marriedOn: '1990', orderA: 1, orderB: 1 },
        { id: 'u2', a: 'dinesh', b: 'b', marriedOn: '1995', orderA: 2, orderB: 1 },
        { id: 'u3', a: 'dinesh', b: 'c', marriedOn: '2000', orderA: 3, orderB: 1 },
      ],
    );
    const layout = computeLayout(data, buildGraph(data));
    const dinesh = layout.cards.get('dinesh')!;
    const b = layout.cards.get('b')!;
    const c = layout.cards.get('c')!;
    expect(c.y).toBeGreaterThan(dinesh.y);
    expect(c.x).toBe(b.x);
    const line = layout.couples.find((l) => l.key.includes('c'))!;
    expect(line.from.y).toBeLessThan(line.to.y);
    expect(line.to.y).toBeLessThan(c.y + 100);
    // The child hangs from the knot of the third marriage, which is clear of the third spouse's card.
    const hang = layout.childLinks.get('kid')!;
    expect(hang.from).toEqual(line.knot);
    expect(line.knot.x).toBeLessThan(c.x);
  });
});

describe('the sample still lays out', () => {
  it('places the two wives of Dinesh on his row', () => {
    const data = sampleData();
    const layout = computeLayout(data, buildGraph(data));
    const dinesh = layout.cards.get('dinesh')!;
    expect(layout.cards.get('anita')!.y).toBe(dinesh.y);
    expect(layout.cards.get('rashmi')!.y).toBe(dinesh.y);
    expect(layout.cards.get('anita')!.x).toBeLessThan(dinesh.x);
    expect(layout.cards.get('rashmi')!.x).toBeGreaterThan(dinesh.x);
  });
});
