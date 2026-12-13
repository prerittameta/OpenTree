import type { Person, TreeData } from '../types';

export interface UnionRec {
  key: string;
  a: string;
  b: string;
  marriedOn?: string;
  /** True when no marriage was recorded and the union is inferred from a shared child. */
  implied: boolean;
}

export interface Graph {
  byId: Map<string, Person>;
  parents: Map<string, string[]>;
  children: Map<string, string[]>;
  partners: Map<string, string[]>;
  unions: UnionRec[];
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function parentKey(parents: string[]): string {
  if (parents.length >= 2) return pairKey(parents[0], parents[1]);
  if (parents.length === 1) return `${parents[0]}|`;
  return '';
}

/** Sortable number for a YYYY[-MM[-DD]] date, or null when it cannot be read. */
export function dateValue(d?: string): number | null {
  if (!d) return null;
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(d.trim());
  if (!m) return null;
  return +m[1] * 10000 + (m[2] ? +m[2] : 0) * 100 + (m[3] ? +m[3] : 0);
}

export function yearOf(d?: string): number | null {
  const v = dateValue(d);
  return v === null ? null : Math.floor(v / 10000);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "15 August" when the day and month are known. */
export function dayMonthOf(d?: string): string | null {
  const v = dateValue(d);
  if (v === null) return null;
  const month = Math.floor(v / 100) % 100;
  const day = v % 100;
  if (!month || !day || month > 12) return null;
  return `${day} ${MONTHS[month - 1]}`;
}

/** "15 August" for someone whose birthday is known, with or without the year. */
export function birthdayOf(p: Person): string | null {
  return dayMonthOf(p.birthDate) ?? (p.birthday ? dayMonthOf(`2000-${p.birthday}`) : null);
}

export function isDeceased(p: Person): boolean {
  return !!p.deceased || !!p.deathDate;
}

export function ageOf(p: Person, now = new Date()): number | null {
  const born = dateValue(p.birthDate);
  if (born === null) return null;
  const end = isDeceased(p)
    ? dateValue(p.deathDate)
    : now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
  if (end === null) return null;
  return Math.max(0, Math.floor((end - born) / 10000));
}

/** 1 when a is older than b, -1 when younger, 0 when it cannot be told. */
export function olderThan(a: Person | undefined, b: Person | undefined): 1 | 0 | -1 {
  const av = dateValue(a?.birthDate);
  const bv = dateValue(b?.birthDate);
  if (av === null || bv === null || av === bv) return 0;
  return av < bv ? 1 : -1;
}

/**
 * 1 when a is the elder of two siblings, -1 when the younger, 0 when it cannot be told.
 * A tree from the server says where each child comes among a parent's children,
 * because the dates of birth may be hidden. Without that, the dates decide.
 */
export function elderOf(a: Person | undefined, b: Person | undefined): 1 | 0 | -1 {
  for (const [parent, place] of Object.entries(a?.places ?? {})) {
    const other = b?.places?.[parent];
    if (other !== undefined && other !== place) return place < other ? 1 : -1;
  }
  return olderThan(a, b);
}

/** Sorts brothers and sisters eldest first; those whose age cannot be told come last. */
function byAge(byId: Map<string, Person>, parent?: string) {
  const place = (id: string) => (parent === undefined ? undefined : byId.get(id)?.places?.[parent]);
  const born = (id: string) => dateValue(byId.get(id)?.birthDate) ?? Infinity;
  return (x: string, y: string) => {
    const px = place(x);
    const py = place(y);
    if (px !== undefined && py !== undefined) return px - py;
    const elder = elderOf(byId.get(x), byId.get(y));
    if (elder) return -elder;
    return born(x) === born(y) ? 0 : born(x) < born(y) ? -1 : 1;
  };
}

export function buildGraph(data: TreeData): Graph {
  const byId = new Map(data.people.map((p) => [p.id, p]));
  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  const partners = new Map<string, string[]>();
  const unions: UnionRec[] = [];
  const seen = new Set<string>();

  for (const p of data.people) {
    children.set(p.id, []);
    partners.set(p.id, []);
  }
  for (const p of data.people) {
    const ps = [...new Set(p.parents)].filter((id) => id !== p.id && byId.has(id)).slice(0, 2);
    parents.set(p.id, ps);
    for (const id of ps) children.get(id)!.push(p.id);
  }

  const addUnion = (a: string, b: string, marriedOn: string | undefined, implied: boolean) => {
    if (a === b || !byId.has(a) || !byId.has(b)) return;
    const key = pairKey(a, b);
    if (seen.has(key)) return;
    seen.add(key);
    unions.push({ key, a, b, marriedOn, implied });
  };
  // Two people who have parted are no longer a couple, even with a child together.
  for (const u of data.unions) if (u.ended === 'parted') seen.add(pairKey(u.a, u.b));
  for (const u of data.unions) addUnion(u.a, u.b, u.marriedOn, false);
  for (const p of data.people) {
    const ps = parents.get(p.id)!;
    if (ps.length === 2) addUnion(ps[0], ps[1], undefined, true);
  }

  const sorted = [...unions].sort((x, y) => (dateValue(x.marriedOn) ?? Infinity) - (dateValue(y.marriedOn) ?? Infinity));
  for (const u of sorted) {
    partners.get(u.a)!.push(u.b);
    partners.get(u.b)!.push(u.a);
  }
  for (const [parent, list] of children) list.sort(byAge(byId, parent));

  return { byId, parents, children, partners, unions };
}

/** Everyone who shares at least one parent, eldest first. */
export function siblingsOf(g: Graph, id: string): string[] {
  const out = new Set<string>();
  for (const parent of g.parents.get(id) ?? []) {
    for (const child of g.children.get(parent) ?? []) if (child !== id) out.add(child);
  }
  return [...out].sort(byAge(g.byId));
}

export function fullName(p: Person): string {
  return [p.given, p.surname].filter(Boolean).join(' ') || 'Unnamed';
}
