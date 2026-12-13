import type { FieldGroup, Person, TreeData, Visibility } from '../types';
import { ageOf, isDeceased, siblingsOf, type Graph } from './graph';

export const LEVELS: Visibility[] = ['me', 'close', 'family', 'linked'];

export const LEVEL_LABEL: Record<Visibility, string> = {
  me: 'Only me',
  close: 'Close family',
  family: 'My family',
  linked: 'Linked families',
};

export const GROUP_LABEL: Record<FieldGroup, string> = {
  identity: 'Name and photo',
  about: 'About',
  heritage: 'Roots',
  birthday: 'Birthday',
  personal: 'Age and blood group',
  contact: 'Contact and social',
};

/** How near the viewer stands to a person, nearest first. */
export type Closeness = 'self' | 'close' | 'family' | 'linked' | 'none';

const CLOSENESS_RANK: Record<Closeness, number> = { self: 0, close: 1, family: 2, linked: 3, none: 4 };
const LEVEL_RANK: Record<Visibility, number> = { me: 0, close: 1, family: 2, linked: 3 };

export function isMinor(p: Person, now = new Date()): boolean {
  if (isDeceased(p)) return false;
  const age = ageOf(p, now);
  return age !== null && age < 18;
}

export function defaultVisibility(p: Person, group: FieldGroup, now = new Date()): Visibility {
  switch (group) {
    case 'identity':
      return isMinor(p, now) ? 'family' : 'linked';
    case 'about':
    case 'heritage':
    case 'birthday':
      return 'family';
    case 'personal':
      return isDeceased(p) ? 'family' : 'close';
    case 'contact':
      return 'close';
  }
}

export function levelFor(p: Person, group: FieldGroup, now = new Date()): Visibility {
  const level = p.visibility?.[group] ?? defaultVisibility(p, group, now);
  // A family always knows who its own members are.
  if (group === 'identity' && LEVEL_RANK[level] < LEVEL_RANK.family) return 'family';
  return level;
}

export function closeness(data: TreeData, g: Graph, viewerId: string, personId: string): Closeness {
  if (viewerId === personId) return 'self';
  const viewer = g.byId.get(viewerId);
  const person = g.byId.get(personId);
  if (!viewer || !person) return 'none';

  const near =
    g.parents.get(personId)?.includes(viewerId) ||
    g.children.get(personId)?.includes(viewerId) ||
    g.partners.get(personId)?.includes(viewerId) ||
    siblingsOf(g, personId).includes(viewerId);
  if (near) return 'close';

  if (person.families.some((f) => viewer.families.includes(f))) return 'family';

  const linked = data.links.some(
    ([a, b]) =>
      (viewer.families.includes(a) && person.families.includes(b)) ||
      (viewer.families.includes(b) && person.families.includes(a)),
  );
  return linked ? 'linked' : 'none';
}

export function canSee(data: TreeData, g: Graph, viewerId: string, person: Person, group: FieldGroup): boolean {
  // A tree from the server holds only what the signed-in person may see. The server
  // decided that, so it is not worked out again here, and nothing it withheld can be shown.
  if (person.seen) {
    if (!person.seen.includes(group)) return false;
    if (viewerId === data.meId) return true;
  }
  return CLOSENESS_RANK[closeness(data, g, viewerId, person.id)] <= LEVEL_RANK[levelFor(person, group)];
}

export function isAdminOf(data: TreeData, viewerId: string, person: Person): boolean {
  return data.families.some((f) => person.families.includes(f.id) && f.admins.includes(viewerId));
}

/** A person edits their own profile, parents edit a child's, and family admins edit their family's. */
export function canEdit(data: TreeData, g: Graph, viewerId: string, person: Person): boolean {
  if (viewerId === person.id) return true;
  if (isAdminOf(data, viewerId, person)) return true;
  return isMinor(person) && !!g.parents.get(person.id)?.includes(viewerId);
}
