import { sampleData } from '../data/sample';
import type { Gender, Person, TreeData } from '../types';

const KEY = 'open-tree:data:v1';

export function isTreeData(value: unknown): value is TreeData {
  const d = value as TreeData;
  return (
    !!d &&
    d.version === 1 &&
    Array.isArray(d.people) &&
    Array.isArray(d.unions) &&
    Array.isArray(d.families) &&
    Array.isArray(d.links) &&
    typeof d.meId === 'string' &&
    d.people.every((p) => typeof p.id === 'string' && Array.isArray(p.parents) && Array.isArray(p.families)) &&
    d.people.some((p) => p.id === d.meId)
  );
}

export function loadData(): TreeData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isTreeData(parsed)) return parsed;
    }
  } catch {
    // Unreadable storage falls back to the sample family.
  }
  return sampleData();
}

/** Returns false when the browser refuses, usually because photos have filled its storage. */
export function saveData(data: TreeData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** The tree the prototype kept in this browser before there was sign-in, as it was stored, if it is still here. */
export function keptTree(storage: Pick<Storage, 'getItem'> = localStorage): string | null {
  try {
    return storage.getItem(KEY);
  } catch {
    return null;
  }
}

export function forgetKeptTree(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try {
    storage.removeItem(KEY);
  } catch {
    // A browser that blocks storage holds no tree to forget.
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function blankTree(): TreeData {
  const me: Person = { id: newId('p'), given: '', surname: '', gender: 'o', parents: [], families: ['home'] };
  return {
    version: 1,
    people: [me],
    unions: [],
    families: [{ id: 'home', name: 'My family', color: 'marigold', admins: [me.id] }],
    links: [],
    meId: me.id,
  };
}

export type RelativeKind = 'parent' | 'partner' | 'child' | 'sibling';

export interface NewRelative {
  given: string;
  surname: string;
  gender: Gender;
  /** For a child: the other parent, when there is one. */
  otherParentId?: string;
  /** YYYY, YYYY-MM or YYYY-MM-DD. */
  birthDate?: string;
  deceased?: boolean;
  /** For a partner: false when the two are together and not married. */
  married?: boolean;
  /** For a partner: children with one parent by birth who are also this partner's children. */
  parentOf?: string[];
}

/** Adds a relative of `baseId`. Returns the new data and the new person's id, or null when it cannot be done. */
export function addRelative(data: TreeData, kind: RelativeKind, baseId: string, draft: NewRelative): { data: TreeData; id: string } | null {
  const base = data.people.find((p) => p.id === baseId);
  if (!base) return null;

  const person: Person = {
    id: newId('p'),
    given: draft.given.trim(),
    surname: draft.surname.trim(),
    gender: draft.gender,
    parents: [],
    families: [...base.families],
  };
  let people = data.people;
  let unions = data.unions;

  if (kind === 'child') {
    const other = data.people.find((p) => p.id === draft.otherParentId);
    person.parents = other ? [base.id, other.id] : [base.id];
    if (other) person.families = [...new Set([...base.families, ...other.families])];
  } else if (kind === 'sibling') {
    if (!base.parents.length) return null;
    person.parents = [...base.parents];
  } else if (kind === 'partner') {
    unions = [...unions, { id: newId('u'), a: base.id, b: person.id }];
    const kids = new Set(draft.parentOf ?? []);
    people = people.map((p) => (kids.has(p.id) && p.parents.length === 1 && p.parents[0] === base.id ? { ...p, parents: [...p.parents, person.id] } : p));
  } else {
    if (base.parents.length >= 2) return null;
    if (base.parents.length === 1) unions = [...unions, { id: newId('u'), a: base.parents[0], b: person.id }];
    people = people.map((p) => (p.id === base.id ? { ...p, parents: [...p.parents, person.id] } : p));
  }

  return { data: { ...data, people: [...people, person], unions }, id: person.id };
}

export function removePerson(data: TreeData, id: string): TreeData {
  if (id === data.meId) return data;
  return {
    ...data,
    people: data.people.filter((p) => p.id !== id).map((p) => (p.parents.includes(id) ? { ...p, parents: p.parents.filter((x) => x !== id) } : p)),
    unions: data.unions.filter((u) => u.a !== id && u.b !== id),
    families: data.families.map((f) => ({ ...f, admins: f.admins.filter((a) => a !== id) })),
  };
}

export function updatePerson(data: TreeData, person: Person): TreeData {
  return { ...data, people: data.people.map((p) => (p.id === person.id ? person : p)) };
}
