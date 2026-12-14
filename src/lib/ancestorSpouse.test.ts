import { describe, expect, it } from 'vitest';
import type { Gender, Person, TreeData } from '../types';
import { buildGraph } from './graph';
import { kinshipBetween, shortLabel } from './kinship';

const person = (id: string, gender: Gender, parents: string[] = []): Person => ({ id, given: id, surname: '', gender, parents, families: ['f'] });

/** The viewer's two lines up, with a spouse of some ancestors who is not the viewer's ancestor. */
function tree(): TreeData {
  const people = [
    person('me', 'm', ['dad', 'mum']),
    person('dad', 'm', ['dadsdad', 'dadsmum']),
    person('mum', 'f', ['mumsdad']),
    person('dadsdad', 'm', ['great']),
    person('mumsdad', 'm'),
    person('great', 'm'),
    // Spouses who are nobody's parent in this tree.
    person('dadsdadswife', 'f'),
    person('mumsdadswife', 'f'),
    person('greatswife', 'f'),
    person('dadswife', 'f'),
    person('dadsmum', 'f'),
    person('dadsmumshusband', 'm'),
    person('dadsdadsspouse', 'o'),
  ];
  const couple = (a: string, b: string) => ({ id: `${a}-${b}`, a, b });
  return {
    version: 1,
    people,
    unions: [
      couple('dadsdad', 'dadsdadswife'),
      couple('mumsdad', 'mumsdadswife'),
      couple('great', 'greatswife'),
      couple('dad', 'dadswife'),
      couple('dadsmum', 'dadsmumshusband'),
      couple('dadsdad', 'dadsdadsspouse'),
    ],
    families: [{ id: 'f', name: 'F', color: 'marigold', admins: ['me'] }],
    links: [],
    meId: 'me',
  };
}

const label = (to: string, lang: 'hi' | 'en' = 'hi') => shortLabel(kinshipBetween(buildGraph(tree()), 'me', to), lang);

describe("an ancestor's spouse who is not your ancestor", () => {
  it('reads as the ancestor of that generation, never as a relative', () => {
    expect(label('dadsdadswife')).toBe('दादी / Grandmother');
    expect(label('mumsdadswife')).toBe('नानी / Grandmother');
    expect(label('dadsmumshusband')).toBe('दादा / Grandfather');
    expect(label('greatswife')).toBe('परदादी / Great-grandmother');
    expect(label('dadsdadswife', 'en')).toBe('Dadi / Grandmother');
    expect(label('dadsdadsspouse')).toBe('दादा / दादी / Grandparent');
  });

  it('leaves a parent’s own spouse to the step-parent names', () => {
    expect(label('dadswife')).toBe('सौतेली माँ / Stepmother');
  });
});
