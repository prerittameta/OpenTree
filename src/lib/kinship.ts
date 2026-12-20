import { TERMS, WORDS, type Term } from '../data/kinshipTerms';
import type { Lang } from '../types';
import { elderOf, pairKey, type Graph } from './graph';

export type Edge = 'up' | 'down' | 'spouse' | 'step';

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
    visit(g.stepParents.get(cur), 'step');
    visit(g.stepChildren.get(cur), 'step');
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

/** Half-brother or half-sister only when each has a different other parent in this tree. */
function halfSibling(g: Graph, a: string, b: string): 'HB' | 'HZ' | null {
  const pa = g.parents.get(a) ?? [];
  const pb = g.parents.get(b) ?? [];
  const shared = pa.filter((id) => pb.includes(id));
  const otherA = pa.filter((id) => !pb.includes(id));
  const otherB = pb.filter((id) => !pa.includes(id));
  if (shared.length !== 1 || !otherA.length || !otherB.length) return null;
  const gender = g.byId.get(b)?.gender;
  return gender === 'f' ? 'HZ' : gender === 'm' ? 'HB' : null;
}

const ORDINALS: [string, string, string][] = [
  ['पहली', 'Pehli', 'First'],
  ['दूसरी', 'Doosri', 'Second'],
  ['तीसरी', 'Teesri', 'Third'],
  ['चौथी', 'Chauthi', 'Fourth'],
  ['पाँचवीं', 'Paanchvin', 'Fifth'],
];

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
      const older = elderOf(g.byId.get(sibling), g.byId.get(here));
      steps.push({ code: codeFor(g, sibling, 'sibling'), age: older === 1 ? '+' : older === -1 ? '-' : '', to: sibling });
      i++;
    } else if (edges[i] === 'up') {
      steps.push({ code: codeFor(g, next, 'parent'), age: '', to: next });
    } else if (edges[i] === 'down') {
      steps.push({ code: codeFor(g, next, 'child'), age: '', to: next });
    } else if (edges[i] === 'step' && edges[i + 1] === 'down' && g.stepParents.get(here)?.includes(next)) {
      const sibling = people[i + 2];
      steps.push({ code: codeFor(g, sibling, 'sibling') === 'Z' ? 'SZ' : 'SB', age: '', to: sibling });
      i++;
    } else if (edges[i] === 'step') {
      const up = g.stepParents.get(here)?.includes(next);
      const gender = g.byId.get(next)?.gender;
      steps.push({ code: up ? (gender === 'f' ? 'SM' : 'SF') : gender === 'f' ? 'SD' : 'SS', age: '', to: next });
    } else {
      steps.push({ code: codeFor(g, next, 'spouse'), age: '', to: next });
    }
  }

  if (steps.length === 1 && (steps[0].code === 'B' || steps[0].code === 'Z' || steps[0].code === 'G')) {
    const half = halfSibling(g, from, to);
    if (half) steps[0] = { ...steps[0], code: half, age: '' };
  }

  const { descEn, descHi } = describe(steps);
  const exact = steps.map((s) => s.code + s.age).join('.');
  const plain = steps.map((s) => s.code).join('.');
  const term = TERMS[exact] ?? TERMS[plain] ?? ancestorsSpouse(steps);
  const ordered = spouseWords(g, from, to);

  return {
    from,
    to,
    people,
    edges,
    steps,
    named: !!term || !!ordered,
    hi: ordered ? ordered[0] : term ? term[0] : descHi,
    roman: ordered ? ordered[1] : term ? term[1] : '',
    en: ordered ? ordered[2] : term ? term[2] : descEn,
    descEn,
    descHi,
  };
}

/**
 * The husband or wife of a grandparent or further ancestor who is not an ancestor of the
 * viewer reads as the ancestor of that generation: father's father's wife is दादी, mother's
 * father's wife is नानी, and the husbands likewise. A parent's own spouse is left to the
 * step-parent names (F.W, M.H), so this starts at the second step.
 */
function ancestorsSpouse(steps: KinStep[]): Term | undefined {
  if (steps.length < 3) return undefined;
  const last = steps[steps.length - 1].code;
  const as = last === 'H' ? 'F' : last === 'W' ? 'M' : last === 'E' ? 'P' : '';
  if (!as || !steps.slice(0, -1).every((s) => s.code === 'F' || s.code === 'M' || s.code === 'P')) return undefined;
  return TERMS[[...steps.slice(0, -2).map((s) => s.code), as].join('.')];
}

/** "First wife", "Partner" or "Former wife" when the couple's record says so. */
function spouseWords(g: Graph, from: string, to: string): [string, string, string] | null {
  const u = g.unions.find((item) => item.key === pairKey(from, to));
  if (!u) return null;
  const gender = g.byId.get(to)?.gender;
  if (u.ended === 'parted') {
    if (gender === 'm') return ['पूर्व पति', 'Poorv Pati', 'Former husband'];
    if (gender === 'f') return ['पूर्व पत्नी', 'Poorv Patni', 'Former wife'];
    return ['पूर्व साथी', 'Poorv Saathi', 'Former partner'];
  }
  if (!u.married && !u.implied) return ['साथी', 'Saathi', 'Partner'];
  // An inferred couple is not a recorded marriage, so it is not "first" or "second".
  if (u.implied) return null;
  const mine = g.unions.filter((item) => (item.a === from || item.b === from) && !item.implied);
  if (mine.length < 2) return null;
  const place = (item: (typeof mine)[number]) => (item.a === from ? item.orderA : item.orderB);
  // Number the marriages only when the viewer can see enough to put every one in order.
  const byPlace = mine.every((item) => place(item) !== undefined);
  const byDate = mine.every((item) => !!item.marriedOn);
  if (!byPlace && !byDate) return null;
  const ranked = [...mine].sort((x, y) => {
    if (byPlace && place(x) !== place(y)) return place(x)! - place(y)!;
    return (x.marriedOn ?? '').localeCompare(y.marriedOn ?? '');
  });
  const index = ranked.findIndex((item) => item.key === u.key);
  const ord = ORDINALS[index] ?? ORDINALS[ORDINALS.length - 1];
  if (gender === 'm') return [`${ord[0]} पति`, `${ord[1]} Pati`, `${ord[2]} husband`];
  if (gender === 'f') return [`${ord[0]} पत्नी`, `${ord[1]} Patni`, `${ord[2]} wife`];
  return [`${ord[0]} साथी`, `${ord[1]} Saathi`, `${ord[2]} partner`];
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

/** The relation in the language on screen: "भाभी" or "Bhabhi (cousin’s wife)", never both. */
export function shortLabel(k: Kinship | null | undefined, lang: Lang): string {
  if (!k) return '';
  if (k.steps.length === 0) return lang === 'hi' ? 'आप' : 'You';
  if (k.named) return lang === 'hi' ? k.hi : englishWord(k);
  return lang === 'hi' ? 'रिश्तेदार' : 'Relative';
}

/** One step of a path in words: "elder brother" or "बड़े भाई". */
export function stepWord(step: KinStep, lang: Lang): string {
  const word = WORDS[step.code];
  if (lang === 'en') return step.age === '+' ? `elder ${word.en}` : step.age === '-' ? `younger ${word.en}` : word.en;
  if (!step.age) return word.hi;
  const elder = step.age === '+';
  return `${word.feminine ? (elder ? 'बड़ी' : 'छोटी') : elder ? 'बड़े' : 'छोटे'} ${word.hi}`;
}

/** The Indian word in roman letters with a short gloss, such as "Tau (father’s elder brother)". */
export function englishWord(k: Kinship | null | undefined): string {
  if (!k || !k.named) return '';
  if (!k.roman) return k.en.charAt(0).toUpperCase() + k.en.slice(1);
  return `${k.roman} (${k.en.charAt(0).toLowerCase() + k.en.slice(1)})`;
}
