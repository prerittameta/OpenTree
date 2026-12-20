import { describe, expect, it } from 'vitest';
import type { Person, TreeData, Union } from '../types';
import { buildGraph } from './graph';
import { marriedOutFolds } from './layout';

function person(id: string, gender: Person['gender'], surname: string, parents: string[] = []): Person {
  return { id, given: id, surname, gender, parents, families: ['f'] };
}

function tree(people: Person[], unions: Union[]): TreeData {
  return {
    version: 1,
    people,
    unions,
    families: [{ id: 'f', name: 'Vyas', color: 'marigold', admins: [] }],
    links: [],
    meId: people[0].id,
  };
}

function foldsOf(people: Person[], unions: Union[]) {
  const data = tree(people, unions);
  return marriedOutFolds(data, buildGraph(data));
}

describe('married-out branches', () => {
  const parents = [person('father', 'm', 'Vyas'), person('mother', 'f', 'Vyas')];

  it('folds a daughter who married into another surname, and counts her husband and children', () => {
    const found = foldsOf(
      [
        ...parents,
        person('purnima', 'f', 'Vyas', ['father', 'mother']),
        person('ashish', 'm', 'Trivedi'),
        person('child', 'm', 'Trivedi', ['purnima', 'ashish']),
      ],
      [{ id: 'u', a: 'purnima', b: 'ashish' }],
    );
    expect(found).toHaveLength(1);
    expect(found[0].anchorId).toBe('purnima');
    expect(found[0].surname).toBe('Trivedi');
    expect(found[0].members).toEqual(expect.arrayContaining(['ashish', 'child']));
    expect(found[0].members).not.toContain('purnima');
  });

  it('does not fold a son who married into another surname', () => {
    const found = foldsOf(
      [
        ...parents,
        person('son', 'm', 'Vyas', ['father', 'mother']),
        person('wife', 'f', 'Sharma'),
        person('child', 'm', 'Vyas', ['son', 'wife']),
      ],
      [{ id: 'u', a: 'son', b: 'wife' }],
    );
    expect(found).toEqual([]);
  });

  it('does not fold when the spouse and children share the daughter’s surname', () => {
    const found = foldsOf(
      [
        ...parents,
        person('purnima', 'f', 'Vyas', ['father', 'mother']),
        person('husband', 'm', 'Vyas'),
        person('child', 'f', 'Vyas', ['purnima', 'husband']),
      ],
      [{ id: 'u', a: 'purnima', b: 'husband' }],
    );
    expect(found).toEqual([]);
  });
});
