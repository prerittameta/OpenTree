import { TERMS, WORDS } from '../data/kinshipTerms';
import type { Lang } from '../types';
import { olderThan, type Graph } from './graph';

export type Edge = 'up' | 'down' | 'spouse';

export interface KinStep {
  /** F M P / B Z G / S D C / H W E, see kinshipTerms.ts. */
  code: string;
  /** '+' when this sibling is the elder of the two, '-' when younger. */
  age: '+' | '-' | '';
  to: string;
}

export interface Kinship {
  from: string;
  to: string;
  /** Every person the path passes through, both ends included. */
  people: string[];
  /** How each person in `people` is reached from the one before. */
  edges: Edge[];
  steps: KinStep[];
  /** True when the relation has a name of its own. */
  named: boolean;
  hi: string;
  roman: string;
  en: string;
  /** The chain spelled out: "father’s elder brother’s wife". */
  descEn: string;
  descHi: string;
}

interface Hop {
  prev: string;
  edge: Edge;
}

function search(g: Graph, from: string): Map<string, Hop | null> {
  const seen = new Map<string, Hop | null>([[from, null]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    const visit = (ids: string[] | undefined, edge: Edge) => {
      for (const id of ids ?? []) {
        if (seen.has(id)) continue;
        seen.set(id, { prev: cur, edge });
        queue.push(id);
      }
    };
    visit(g.parents.get(cur), 'up');
    visit(g.partners.get(cur), 'spouse');
    visit(g.children.get(cur), 'down');
  }
  return seen;
}

function codeFor(g: Graph, id: string, kind: 'parent' | 'sibling' | 'child' | 'spouse'): string {
  const gender = g.byId.get(id)?.gender ?? 'o';
  const table = {
    parent: { m: 'F', f: 'M', o: 'P' },
    sibling: { m: 'B', f: 'Z', o: 'G' },
    child: { m: 'S', f: 'D', o: 'C' },
    spouse: { m: 'H', f: 'W', o: 'E' },
  } as const;
  return table[kind][gender];
}

function describe(steps: KinStep[]): { descEn: string; descHi: string } {
  const en = steps.map((s) => {
    const word = WORDS[s.code].en;
    return s.age === '+' ? `elder ${word}` : s.age === '-' ? `younger ${word}` : word;
  });

  const hi: string[] = [];
  steps.forEach((s, i) => {
    const word = WORDS[s.code];
    const last = i === steps.length - 1;
    if (i > 0) hi.push(word.feminine ? 'की' : last && !word.honorific ? 'का' : 'के');
    if (s.age) {
      const elder = s.age === '+';
      hi.push(word.feminine ? (elder ? 'बड़ी' : 'छोटी') : elder ? 'बड़े' : 'छोटे');
    }
    hi.push(last ? word.hi : word.oblique);
  });

  return { descEn: en.join('’s '), descHi: hi.join(' ') };
}

function build(g: Graph, seen: Map<string, Hop | null>, from: string, to: string): Kinship | null {
  if (!seen.has(to)) return null;

  const people = [to];
  const edges: Edge[] = [];
  for (let hop = seen.get(to); hop; hop = seen.get(hop.prev)) {
    people.unshift(hop.prev);
    edges.unshift(hop.edge);
  }

  // Going up to a parent and straight back down is a sibling, one step in kinship terms.
  const steps: KinStep[] = [];
  for (let i = 0; i < edges.length; i++) {
    const here = people[i];
    const next = people[i + 1];
    if (edges[i] === 'up' && edges[i + 1] === 'down') {
      const sibling = people[i + 2];
      const older = olderThan(g.byId.get(sibling), g.byId.get(here));
      steps.push({ code: codeFor(g, sibling, 'sibling'), age: older === 1 ? '+' : older === -1 ? '-' : '', to: sibling });
      i++;
    } else if (edges[i] === 'up') {
      steps.push({ code: codeFor(g, next, 'parent'), age: '', to: next });
    } else if (edges[i] === 'down') {
      steps.push({ code: codeFor(g, next, 'child'), age: '', to: next });
    } else {
      steps.push({ code: codeFor(g, next, 'spouse'), age: '', to: next });
    }
  }

  const { descEn, descHi } = describe(steps);
  const exact = steps.map((s) => s.code + s.age).join('.');
  const plain = steps.map((s) => s.code).join('.');
  const term = TERMS[exact] ?? TERMS[plain];

  return {
    from,
    to,
    people,
    edges,
    steps,
    named: !!term,
    hi: term ? term[0] : descHi,
    roman: term ? term[1] : '',
    en: term ? term[2] : descEn,
    descEn,
    descHi,
  };
}

/** How `to` is related to `from`: "to is from's …". Null when they are not connected. */
export function kinshipBetween(g: Graph, from: string, to: string): Kinship | null {
  if (!g.byId.has(from) || !g.byId.has(to)) return null;
  return build(g, search(g, from), from, to);
}

/** The relation of everyone reachable from one person. */
export function kinshipFrom(g: Graph, from: string): Map<string, Kinship> {
  const out = new Map<string, Kinship>();
  if (!g.byId.has(from)) return out;
  const seen = search(g, from);
  for (const id of seen.keys()) {
    const k = build(g, seen, from, id);
    if (k) out.set(id, k);
  }
  return out;
}

/** The relation as one line, name then English word: "भाभी / Cousin’s wife". */
export function shortLabel(k: Kinship | null | undefined, lang: Lang): string {
  if (!k) return '';
  if (k.steps.length === 0) return lang === 'hi' ? 'आप / You' : 'You';
  if (k.named) return `${lang === 'hi' ? k.hi : k.roman} / ${englishWord(k)}`;
  return lang === 'hi' ? 'रिश्तेदार / Relative' : 'Relative';
}

/** One step of a path in words: "elder brother" or "बड़े भाई". */
export function stepWord(step: KinStep, lang: Lang): string {
  const word = WORDS[step.code];
  if (lang === 'en') return step.age === '+' ? `elder ${word.en}` : step.age === '-' ? `younger ${word.en}` : word.en;
  if (!step.age) return word.hi;
  const elder = step.age === '+';
  return `${word.feminine ? (elder ? 'बड़ी' : 'छोटी') : elder ? 'बड़े' : 'छोटे'} ${word.hi}`;
}

/** The plain English word for a relation that has a name, such as "Nephew" for भतीजा. */
export function englishWord(k: Kinship | null | undefined): string {
  if (!k || !k.named) return '';
  return k.en.charAt(0).toUpperCase() + k.en.slice(1);
}
