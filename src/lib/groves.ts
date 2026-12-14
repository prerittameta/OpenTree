/**
 * The grove cards on the home screen, worked out only from the tree the server
 * already sent. A family the viewer does not belong to, and that is not linked
 * to one they do belong to, is left out. Nothing this file shows is fetched again.
 */
import type { Family, Lang, Person, TreeData } from '../types';
import type { Graph } from './graph';
import { kinshipFrom, shortLabel } from './kinship';
import { t } from './i18n';
import { canSee } from './privacy';

export type GroveRole = 'Admin' | 'Member' | 'Linked';

export interface GroveCard {
  familyId: string;
  name: string;
  nativeName?: string;
  color: string;
  role: GroveRole;
  /** People in this family who are in the tree the viewer was sent. */
  size: number;
  sizeLabel: string;
  /**
   * Names of admins the viewer may see, for a family they belong to.
   * Null on a linked family: the names are not shown, even when the server sent them.
   */
  admins: string[] | null;
  adminsLabel: string;
  /** Parents and partner in this family, by name only where the card is not locked. */
  place: string;
  /** "You belong here", or which of the viewer's own families this one is linked with. */
  joined: string;
  /** Generations in this family, oldest first, counted only from people in the payload. */
  shape: GroveShape;
}

/** A branch is drawn with at most this many nodes, so a large generation does not become a count. */
const NODES_PER_GENERATION = 3;

export interface GroveShape {
  /**
   * Nodes drawn in each generation, oldest first, never more than three.
   * A fuller branch means the generation has more people, not how many.
   */
  rows: number[];
  /** One person, or none: drawn as a sapling rather than a trunk with branches. */
  sapling: boolean;
}

/**
 * The drawing's shape. It uses who is in the family in this payload, and the
 * parent links among them. Names, locked or not, do not change it. Someone the
 * server left out is not here, so a removed person changes it only by also
 * changing Size.
 */
export function groveShape(data: TreeData, familyId: string): GroveShape {
  const members = data.people.filter((p) => p.families.includes(familyId));
  if (members.length <= 1) return { rows: members.length === 1 ? [1] : [], sapling: true };
  const ids = new Set(members.map((p) => p.id));
  const gen = new Map<string, number>();
  const depth = (id: string, trail: Set<string>): number => {
    const known = gen.get(id);
    if (known !== undefined) return known;
    if (trail.has(id)) return 0;
    trail.add(id);
    const parents = (members.find((p) => p.id === id)?.parents ?? []).filter((pid) => ids.has(pid));
    const row = parents.length ? 1 + Math.max(...parents.map((pid) => depth(pid, trail))) : 0;
    gen.set(id, row);
    return row;
  };
  for (const person of members) depth(person.id, new Set());
  const height = Math.max(...gen.values());
  const rows = Array.from({ length: height + 1 }, () => 0);
  for (const row of gen.values()) rows[row] += 1;
  return { rows: rows.map((n) => Math.min(n, NODES_PER_GENERATION)), sapling: false };
}

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const COUNT_HI = ['कोई', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'ग्यारह', 'बारह'];

/** "Four trees, still growing". The count is how many groves this person can see. */
export function treesHeading(count: number, lang: Lang = 'en'): string {
  if (lang === 'hi') {
    const word = COUNT_HI[count] ?? String(count);
    return `${word} वृक्ष, अब भी बढ़ ${count === 1 ? 'रहा है' : 'रहे हैं'}`;
  }
  const word = COUNT[count] ?? String(count);
  return `${word} ${count === 1 ? 'tree' : 'trees'}, still growing`;
}

function roleOf(family: Family, meId: string, mine: Set<string>): GroveRole {
  if (family.admins.includes(meId)) return 'Admin';
  if (mine.has(family.id)) return 'Member';
  return 'Linked';
}

function linkedThrough(data: TreeData, familyId: string, mine: Set<string>): string[] {
  const names: string[] = [];
  for (const id of mine) {
    const joined = data.links.some(([a, b]) => (a === familyId && b === id) || (b === familyId && a === id));
    if (!joined) continue;
    const name = data.families.find((f) => f.id === id)?.name;
    if (name) names.push(name);
  }
  return names.sort((a, b) => a.localeCompare(b));
}

/** A name from a card the server did not lock. Null when the name was withheld. */
function shownName(data: TreeData, graph: Graph, person: Person | undefined): string | null {
  if (!person || !canSee(data, graph, data.meId, person, 'identity')) return null;
  const name = `${person.given} ${person.surname}`.trim();
  return name || null;
}

function placeLine(data: TreeData, graph: Graph, familyId: string, lang: Lang): string {
  const me = graph.byId.get(data.meId);
  const none = t(lang, 'noParent');
  if (!me) return none;
  const kin = kinshipFrom(graph, data.meId);
  const inFamily = (id: string) => graph.byId.get(id)?.families.includes(familyId) ?? false;
  const self = t(lang, 'you');

  const phrase = (id: string, unnamed: string): string | null => {
    const person = graph.byId.get(id);
    const name = shownName(data, graph, person);
    if (!name) return unnamed;
    const label = shortLabel(kin.get(id), lang);
    return label && label !== self ? `${name}, ${label}` : name;
  };

  const bits: string[] = [];
  const parents = me.parents.filter(inFamily);
  const namedParents = parents.map((id) => phrase(id, '')).filter(Boolean);
  const hiddenParents = parents.length - namedParents.length;
  if (lang === 'hi') {
    if (namedParents.length) bits.push(namedParents.length === 1 ? `माता या पिता: ${namedParents[0]}` : `माता-पिता: ${namedParents.join(' और ')}`);
    if (hiddenParents === 1) bits.push('एक माता या पिता इस वृक्ष में हैं, उनका नाम नहीं दिखाया गया');
    if (hiddenParents > 1) bits.push('माता-पिता इस वृक्ष में हैं, उनके नाम नहीं दिखाए गए');
  } else {
    if (namedParents.length) bits.push(namedParents.length === 1 ? `Parent: ${namedParents[0]}` : `Parents: ${namedParents.join(' and ')}`);
    if (hiddenParents === 1) bits.push('A parent is in this tree, and their name is not shown');
    if (hiddenParents > 1) bits.push('Parents are in this tree, and their names are not shown');
  }

  const partners = (graph.partners.get(data.meId) ?? []).filter(inFamily);
  const namedPartners = partners.map((id) => phrase(id, '')).filter(Boolean);
  const hiddenPartners = partners.length - namedPartners.length;
  if (lang === 'hi') {
    if (namedPartners.length) bits.push(namedPartners.length === 1 ? `साथी: ${namedPartners[0]}` : `साथी: ${namedPartners.join(' और ')}`);
    if (hiddenPartners > 0) bits.push(hiddenPartners === 1 ? 'एक साथी इस वृक्ष में हैं, उनका नाम नहीं दिखाया गया' : 'साथी इस वृक्ष में हैं, उनके नाम नहीं दिखाए गए');
  } else {
    if (namedPartners.length) bits.push(namedPartners.length === 1 ? `Partner: ${namedPartners[0]}` : `Partners: ${namedPartners.join(' and ')}`);
    if (hiddenPartners > 0) bits.push(hiddenPartners === 1 ? 'A partner is in this tree, and their name is not shown' : 'Partners are in this tree, and their names are not shown');
  }

  return bits.join('. ') || none;
}

function adminLine(data: TreeData, graph: Graph, family: Family, lang: Lang): { admins: string[] | null; adminsLabel: string } {
  const you = t(lang, 'you');
  const names: string[] = [];
  for (const id of family.admins) {
    if (id === data.meId) {
      names.push(you);
      continue;
    }
    const name = shownName(data, graph, graph.byId.get(id));
    if (name) names.push(name);
  }
  names.sort((a, b) => (a === you ? -1 : b === you ? 1 : a.localeCompare(b)));
  return { admins: names, adminsLabel: names.join(', ') || t(lang, 'noneYouCanSee') };
}

/**
 * The families whose tree this person may open: their own, and those linked with one of
 * their own. It is the same list as the cards, and the only one an address such as
 * /tree/<id> is checked against.
 */
export function visibleFamilyIds(data: TreeData, graph: Graph): Set<string> {
  const me = graph.byId.get(data.meId);
  if (!me) return new Set();
  const mine = new Set(me.families);
  return new Set(
    data.families
      .filter((family) => mine.has(family.id) || data.links.some(([a, b]) => (a === family.id && mine.has(b)) || (b === family.id && mine.has(a))))
      .map((family) => family.id),
  );
}

/**
 * One card for each family this person belongs to, then each family linked with
 * one of those. Order is admins' own trees, then other trees they belong to, then
 * linked ones, and by name inside each.
 */
export function groveCards(data: TreeData, graph: Graph, lang: Lang = 'en'): GroveCard[] {
  const me = graph.byId.get(data.meId);
  if (!me) return [];
  const mine = new Set(me.families);
  const shown = visibleFamilyIds(data, graph);
  const visible = data.families.filter((family) => shown.has(family.id));

  const cards = visible.map((family) => {
    const role = roleOf(family, data.meId, mine);
    const size = data.people.filter((p) => p.families.includes(family.id)).length;
    const admins = role === 'Linked' ? { admins: null, adminsLabel: t(lang, 'notShown') } : adminLine(data, graph, family, lang);
    const via = linkedThrough(data, family.id, mine);
    const people = lang === 'hi' ? (size === 1 ? 'व्यक्ति' : 'लोग') : size === 1 ? 'person' : 'people';
    const sizeLabel = lang === 'hi' ? `${size} ${people} जिन्हें आप देख सकते हैं` : `${size} ${people} you can see`;
    return {
      familyId: family.id,
      name: family.name,
      nativeName: family.nativeName,
      color: family.color,
      role,
      size,
      sizeLabel,
      admins: admins.admins,
      adminsLabel: admins.adminsLabel,
      place: placeLine(data, graph, family.id, lang),
      joined: role === 'Linked' ? (lang === 'hi' ? `${via.join(' और ')} से जुड़ा` : `Linked with ${via.join(' and ')}`) : t(lang, 'youBelong'),
      shape: groveShape(data, family.id),
    };
  });

  const rank: Record<GroveRole, number> = { Admin: 0, Member: 1, Linked: 2 };
  return cards.sort((a, b) => rank[a.role] - rank[b.role] || a.name.localeCompare(b.name));
}

/**
 * The part of the tree drawn for one grove: people who belong to that family.
 * When the signed-in person is not a member, `lens` is their card, kept so the
 * canvas still knows who is looking, and left out of the drawing.
 */
export function treeOfFamily(data: TreeData, familyId: string): { tree: TreeData; lens: Person | null } {
  const member = new Set(data.people.filter((p) => p.families.includes(familyId)).map((p) => p.id));
  const me = data.people.find((p) => p.id === data.meId) ?? null;
  const people = data.people
    .filter((p) => member.has(p.id))
    .map((p) => ({
      ...p,
      parents: p.parents.filter((id) => member.has(id)),
      stepParents: p.stepParents?.filter((id) => member.has(id)),
      families: p.families.filter((id) => id === familyId),
    }));
  return {
    lens: me && !member.has(me.id) ? { ...me, parents: [], stepParents: [], families: me.families } : null,
    tree: {
      ...data,
      people,
      unions: data.unions.filter((u) => member.has(u.a) && member.has(u.b)),
      families: data.families.filter((f) => f.id === familyId),
      links: [],
    },
  };
}
