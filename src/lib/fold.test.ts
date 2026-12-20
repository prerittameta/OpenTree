import { describe, expect, it } from 'vitest';
import type { FamilyBlock, Person, TreeData, Union } from '../types';
import { buildGraph } from './graph';
import { foldDrawing, foldName, groupablePartners, marriedOutFolds } from './layout';

function person(id: string, gender: Person['gender'], surname: string, parents: string[] = []): Person {
  return { id, given: id, surname, gender, parents, families: ['f'] };
}

function tree(people: Person[], unions: Union[], blocks?: FamilyBlock[]): TreeData {
  return {
    version: 1,
    people,
    unions,
    families: [{ id: 'f', name: 'Vyas', color: 'marigold', admins: [] }],
    links: [],
    meId: people[0].id,
    ...(blocks ? { blocks } : {}),
  };
}

function foldsOf(people: Person[], unions: Union[], blocks?: FamilyBlock[]) {
  const data = tree(people, unions, blocks);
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
    expect(found[0].defaultOpen).toBe(false);
    expect(found[0].namedFor).toBeUndefined();
  });

  it('folds a son who has children, and titles the block with his name', () => {
    const found = foldsOf(
      [
        ...parents,
        person('bhawar', 'm', 'Ameta', ['father', 'mother']),
        person('wife', 'f', 'Sharma'),
        person('child', 'm', 'Ameta', ['bhawar', 'wife']),
      ],
      [{ id: 'u', a: 'bhawar', b: 'wife' }],
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ anchorId: 'bhawar', namedFor: 'bhawar Ameta', defaultOpen: true });
    expect(found[0].members).toEqual(expect.arrayContaining(['wife', 'child']));
    expect(found[0].members).not.toContain('bhawar');
    expect(foldName(found[0], 'en')).toBe("bhawar Ameta's family");
    expect(foldName({ ...found[0], nativeName: 'भंवर अमेता' }, 'hi')).toBe('भंवर अमेता का परिवार');
  });

  it('titles a daughter by her own name when everyone shares the surname she was born into', () => {
    const found = foldsOf(
      [
        ...parents,
        person('purnima', 'f', 'Vyas', ['father', 'mother']),
        person('husband', 'm', 'Vyas'),
        person('child', 'f', 'Vyas', ['purnima', 'husband']),
      ],
      [{ id: 'u', a: 'purnima', b: 'husband' }],
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ anchorId: 'purnima', namedFor: 'purnima Vyas', defaultOpen: true });
    expect(foldName(found[0], 'en')).toBe("purnima Vyas's family");
  });

  it('gives a childless couple no block', () => {
    const found = foldsOf(
      [
        ...parents,
        person('son', 'm', 'Vyas', ['father', 'mother']),
        person('wife', 'f', 'Sharma'),
      ],
      [{ id: 'u', a: 'son', b: 'wife' }],
    );
    expect(found).toEqual([]);
  });

  it('hides a son’s block when the block above him is folded', () => {
    const people = [
      person('great', 'm', 'Vyas'),
      person('father', 'm', 'Vyas', ['great']),
      person('mother', 'f', 'Vyas'),
      person('bhawar', 'm', 'Vyas', ['father', 'mother']),
      person('wife', 'f', 'Vyas'),
      person('child', 'm', 'Vyas', ['bhawar', 'wife']),
    ];
    const unions: Union[] = [
      { id: 'u1', a: 'father', b: 'mother' },
      { id: 'u2', a: 'bhawar', b: 'wife' },
    ];
    const found = foldsOf(people, unions);
    const outer = found.find((fold) => fold.anchorId === 'father');
    const inner = found.find((fold) => fold.anchorId === 'bhawar');
    expect(outer?.members).toEqual(expect.arrayContaining(['bhawar', 'wife', 'child']));
    expect(inner?.members).toEqual(expect.arrayContaining(['wife', 'child']));
    const open = foldDrawing(found, new Set(), new Set());
    expect(open.omit.has('bhawar')).toBe(false);
    expect(open.frames.some((frame) => frame.includes('bhawar') && frame.includes('child'))).toBe(true);
    const folded = foldDrawing(found, new Set(), new Set(['father']));
    expect(folded.omit.has('bhawar')).toBe(true);
    expect(folded.omit.has('wife')).toBe(true);
    expect(folded.omit.has('child')).toBe(true);
    expect(folded.frames.some((frame) => frame.includes('bhawar'))).toBe(false);
  });

  it('folds a daughter who is recorded with her married surname, as the owner’s family has her', () => {
    // Purnima was born Vyas and is written down as Trivedi. Her husband and children are Trivedi too.
    const found = foldsOf(
      [
        ...parents,
        person('purnima', 'f', 'Trivedi', ['father', 'mother']),
        person('ashish', 'm', 'Trivedi'),
        person('bhumi', 'f', 'Trivedi', ['purnima', 'ashish']),
        person('vedang', 'm', 'Trivedi', ['purnima', 'ashish']),
      ],
      [{ id: 'u', a: 'purnima', b: 'ashish' }],
    );
    expect(found).toHaveLength(1);
    expect(found[0].anchorId).toBe('purnima');
    expect(found[0].surname).toBe('Trivedi');
    expect(found[0].members).toEqual(expect.arrayContaining(['ashish', 'bhumi', 'vedang']));
    expect(found[0].members).not.toContain('purnima');
  });

  it('takes the family the tree is titled with when no parent has a surname written down', () => {
    const found = foldsOf(
      [
        person('father', 'm', ''),
        person('mother', 'f', ''),
        person('purnima', 'f', 'Trivedi', ['father', 'mother']),
        person('ashish', 'm', 'Trivedi'),
        person('child', 'm', 'Trivedi', ['purnima', 'ashish']),
      ],
      [{ id: 'u', a: 'purnima', b: 'ashish' }],
    );
    expect(found.map((f) => f.anchorId)).toEqual(['purnima']);
  });

  it('does not call it a married-in surname when the family already bears that surname', () => {
    const found = foldsOf(
      [
        person('father', 'm', 'Trivedi'),
        person('mother', 'f', 'Trivedi'),
        person('purnima', 'f', 'Vyas', ['father', 'mother']),
        person('ashish', 'm', 'Trivedi'),
        person('child', 'm', 'Trivedi', ['purnima', 'ashish']),
      ],
      [{ id: 'u', a: 'purnima', b: 'ashish' }],
    );
    expect(found[0].namedFor).toBe('purnima Vyas');
    expect(foldName(found[0], 'en')).toBe("purnima Vyas's family");
  });
});

describe('titles the family chose', () => {
  const parents = [person('father', 'm', 'Vyas'), person('mother', 'f', 'Vyas')];
  const people = [
    ...parents,
    person('purnima', 'f', 'Trivedi', ['father', 'mother']),
    person('ashish', 'm', 'Trivedi'),
    person('bhumi', 'f', 'Trivedi', ['purnima', 'ashish']),
  ];
  const unions: Union[] = [{ id: 'u', a: 'purnima', b: 'ashish' }];

  it('calls an automatic block by its surname, and in the language asked for', () => {
    const [fold] = foldsOf(people, unions);
    expect(fold.title).toBeUndefined();
    expect(foldName(fold, 'en')).toBe('Trivedi family');
    expect(foldName(fold, 'hi')).toBe('Trivedi परिवार');
  });

  it('puts a stored title before the surname', () => {
    const [fold] = foldsOf(people, unions, [{ id: 'b1', familyId: 'f', a: 'ashish', b: 'purnima', title: 'Vyas ki beti ka ghar' }]);
    expect(fold.title).toBe('Vyas ki beti ka ghar');
    expect(foldName(fold, 'en')).toBe('Vyas ki beti ka ghar');
    expect(foldName(fold, 'hi')).toBe('Vyas ki beti ka ghar');
    // It is still the same block, found the same way, with the same people.
    expect(fold.id).toBe('purnima');
    expect(fold.members).toEqual(expect.arrayContaining(['ashish', 'bhumi']));
    expect(fold.manual).toBeUndefined();
  });

  it('puts a stored title ahead of the son’s own name', () => {
    const family = [
      ...parents,
      person('son', 'm', 'Vyas', ['father', 'mother']),
      person('wife', 'f', 'Vyas'),
      person('child', 'm', 'Vyas', ['son', 'wife']),
    ];
    const marriage: Union[] = [{ id: 'u', a: 'son', b: 'wife' }];
    expect(foldsOf(family, marriage)[0].namedFor).toBe('son Vyas');
    const found = foldsOf(family, marriage, [{ id: 'b1', familyId: 'f', a: 'son', b: 'wife', title: 'Son’s house' }]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: 'son', anchorId: 'son', partnerId: 'wife', title: 'Son’s house' });
    expect(found[0].manual).toBeUndefined();
    expect(foldName(found[0], 'en')).toBe('Son’s house');
    expect(foldName(found[0], 'hi')).toBe('Son’s house');
  });

  it('still makes a block an admin asked for when the couple has no children', () => {
    const family = [
      ...parents,
      person('son', 'm', 'Vyas', ['father', 'mother']),
      person('wife', 'f', 'Vyas'),
    ];
    const marriage: Union[] = [{ id: 'u', a: 'son', b: 'wife' }];
    expect(foldsOf(family, marriage)).toEqual([]);
    const found = foldsOf(family, marriage, [{ id: 'b1', familyId: 'f', a: 'son', b: 'wife', title: 'Son’s house' }]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: 'block:b1', anchorId: 'son', partnerId: 'wife', title: 'Son’s house', manual: true, defaultOpen: false });
  });

  it('leaves out a block whose people are not in the tree, or who have no parents to hang from', () => {
    const family = [...parents, person('son', 'm', 'Vyas', ['father', 'mother']), person('wife', 'f', 'Vyas')];
    const marriage: Union[] = [
      { id: 'u', a: 'son', b: 'wife' },
      { id: 'top', a: 'father', b: 'mother' },
    ];
    expect(foldsOf(family, marriage, [{ id: 'b1', familyId: 'f', a: 'ghost', b: 'wife', title: 'X' }])).toEqual([]);
    expect(foldsOf(family, marriage, [{ id: 'b2', familyId: 'f', a: 'father', b: 'mother', title: 'X' }])).toEqual([]);
  });

  it('keeps one block for one anchor: a second row does not add another', () => {
    const found = foldsOf(people, unions, [
      { id: 'b1', familyId: 'f', a: 'ashish', b: 'purnima', title: 'First' },
      { id: 'b2', familyId: 'f', a: 'purnima', title: 'Second' },
    ]);
    expect(found.map((f) => f.title)).toEqual(['First']);
  });

  it('offers "Group as a family" for a couple with someone to hang from, once', () => {
    const family = [
      ...parents,
      person('son', 'm', 'Vyas', ['father', 'mother']),
      person('wife', 'f', 'Vyas'),
    ];
    const marriage: Union[] = [
      { id: 'u', a: 'son', b: 'wife' },
      { id: 'top', a: 'father', b: 'mother' },
    ];
    const data = tree(family, marriage);
    const g = buildGraph(data);
    const ids = (who: string) => groupablePartners(data, g, g.byId.get(who)!).map((p) => p.id);
    expect(ids('son')).toEqual(['wife']);
    expect(ids('wife')).toEqual(['son']);
    // The top of the tree has nobody above to hang from.
    expect(ids('father')).toEqual([]);
    // Once it is grouped, it is not offered again.
    const grouped = tree(family, marriage, [{ id: 'b1', familyId: 'f', a: 'son', b: 'wife', title: 'X' }]);
    expect(groupablePartners(grouped, buildGraph(grouped), buildGraph(grouped).byId.get('son')!)).toEqual([]);
  });
});
