import type { FamilyBlock, Lang, Person, TreeData } from '../types';
import { dateValue, elderOf, fullName, pairKey, parentKey, type Graph } from './graph';
import { fill } from './i18n';

export const CARD_W = 148;
export const CARD_H = 172;
export const AVATAR = 76;
/** Distance from the top of a card to the centre of its photo. */
export const AVATAR_CY = 46;
const PARTNER_GAP = 26;
const SIBLING_GAP = 44;
const TREE_GAP = 150;
export const ROW_H = 278;

export interface Pt {
  x: number;
  y: number;
}

export interface CardPos extends Pt {
  id: string;
  gen: number;
}

export interface CoupleLink {
  key: string;
  a: string;
  b: string;
  from: Pt;
  to: Pt;
  /** Where the children's lines start. */
  knot: Pt;
  /** Married draws a knot. Partners and a parted couple draw a dashed line. */
  kind: 'married' | 'partner' | 'parted';
}

export interface ChildLink {
  childId: string;
  parents: string[];
  from: Pt;
  to: Pt;
  d: string;
  /** The child sits beside a spouse in another branch, so the line travels to reach them. */
  far: boolean;
}

export interface TreeLabel {
  familyId: string | undefined;
  x: number;
  y: number;
}

export interface StepLink {
  childId: string;
  parentId: string;
  d: string;
}

export interface Layout {
  cards: Map<string, CardPos>;
  couples: CoupleLink[];
  childLinks: Map<string, ChildLink>;
  /** A step-parent who is not married to the parent. No line is drawn between the adults. */
  stepLinks: StepLink[];
  rows: { gen: number; y: number }[];
  labels: TreeLabel[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/**
 * A couple with children, and the people who fold with them.
 * A daughter who married into another surname is named by that surname.
 * Any other couple is named by the person the block hangs from.
 */
export interface MarriedOut {
  /** The anchor's id. One person anchors one folded branch. */
  id: string;
  anchorId: string;
  /** Married-in surname, or the anchor's own surname when the block is named for them. */
  surname: string;
  /** Spouse, children and their own families. The anchor is not in this list: they stay when it folds. */
  members: string[];
  /** The title the family chose, kept on the server. It wins over the automatic name. */
  title?: string;
  /** Given name and surname, when the block is titled by the person rather than a married-in surname. */
  namedFor?: string;
  /** The same name in the person's own script, used for Hindi. */
  nativeName?: string;
  /**
   * A block named for a son or for someone who stayed in the birth surname starts open,
   * so the tree is unchanged on first look apart from the frame. A married-out daughter starts folded.
   */
  defaultOpen: boolean;
  /** The other half of the couple this block hangs from, when there is one. */
  partnerId?: string;
  /** The stored row that gave this block its title or made it, and the family it belongs to. */
  rowId?: string;
  familyId?: string;
  /** A block an admin made from a couple that would not fold on its own. */
  manual?: boolean;
}

export interface LayoutOptions {
  /** People left out of this drawing. Kinship still uses the full graph. */
  omit?: ReadonlySet<string>;
  /** Daughters of collapsed branches. Room is left beside them for the pill. */
  pills?: ReadonlySet<string>;
  /** Open branches. The bounds grow to hold a frame around these people. */
  frames?: readonly (readonly string[])[];
}

/** People joined by marriage, laid out side by side as one unit. */
interface Block {
  id: number;
  members: string[];
  /** One row, or two when someone has three or more marriages. */
  lines: string[][];
  order: string[];
  /** Where the person with several marriages stands in the first row; later rows start under the spouse to their right. */
  hubAt?: number;
  /** The member whose parents this block hangs under. */
  anchor?: string;
  parent?: Block;
  kids: Block[];
  width: number;
  kidsWidth: number;
}

function lineWidth(line: string[]) {
  return line.length * CARD_W + Math.max(0, line.length - 1) * PARTNER_GAP;
}

function secondRowOffset(b: Block) {
  return ((b.hubAt ?? 0) + 1) * (CARD_W + PARTNER_GAP);
}

function blockWidth(b: Block) {
  return Math.max(...b.lines.map((line, row) => (row === 0 ? lineWidth(line) : secondRowOffset(b) + lineWidth(line))));
}

/** Everyone recorded as a couple with this person, including a marriage that ended. */
function beside(g: Graph, id: string, omit?: ReadonlySet<string>): string[] {
  return g.unions
    .filter((u) => u.a === id || u.b === id)
    .map((u) => (u.a === id ? u.b : u.a))
    .filter((other) => !omit?.has(other));
}

function normSurname(surname: string): string {
  return surname.trim().toLocaleLowerCase();
}

/** Spouse, children, and everyone who hangs from them. The daughter stays out. */
function branchMembers(g: Graph, anchor: string, partners: string[]): string[] {
  const members: string[] = [];
  const seen = new Set<string>([anchor]);
  const queue = [...partners];
  for (const id of [anchor, ...partners]) for (const child of g.children.get(id) ?? []) queue.push(child);
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    members.push(id);
    for (const child of g.children.get(id) ?? []) queue.push(child);
    for (const spouse of beside(g, id)) queue.push(spouse);
  }
  return members;
}

/** A family's name without the word "family", for comparing with a surname. */
function familyTitle(name: string): string {
  return name.replace(/\s+family$/i, '').trim();
}

/**
 * The surname a person was born into: their father's, or another parent's, and when
 * no parent is written down with one, the family the tree is titled with.
 * A daughter's own surname is not used: it is often her married one.
 */
function birthSurname(data: TreeData, g: Graph, person: Person): string {
  const parents = (g.parents.get(person.id) ?? []).map((id) => g.byId.get(id)).filter((p): p is Person => !!p);
  const father = parents.find((p) => p.gender === 'm' && normSurname(p.surname));
  const named = father ?? parents.find((p) => normSurname(p.surname));
  if (named) return normSurname(named.surname);
  for (const id of person.families) {
    const family = data.families.find((f) => f.id === id);
    if (family && normSurname(familyTitle(family.name))) return normSurname(familyTitle(family.name));
  }
  return '';
}

/** The block's stored row, if the family gave one. The earliest row for the anchor wins. */
function storedRow(data: TreeData, anchor: string): FamilyBlock | undefined {
  return data.blocks?.find((row) => (row.a === anchor || row.b === anchor) && row.title.trim());
}

/** What a block is called: the title the family chose, or the person's name, or the married-in surname. */
export function foldName(fold: Pick<MarriedOut, 'title' | 'surname' | 'namedFor' | 'nativeName'>, lang: Lang): string {
  const chosen = fold.title?.trim();
  if (chosen) return chosen;
  if (fold.namedFor) {
    const name = lang === 'hi' && fold.nativeName?.trim() ? fold.nativeName.trim() : fold.namedFor;
    return fill(lang, 'foldPersonTitle', { name });
  }
  return fill(lang, 'foldTitle', { surname: fold.surname });
}

/** Open for this viewer: a married-out branch only when they opened it, a son's branch unless they folded it. */
export function foldIsOpen(fold: Pick<MarriedOut, 'id' | 'defaultOpen'>, open: ReadonlySet<string>, shut: ReadonlySet<string> = new Set()): boolean {
  return fold.defaultOpen ? !shut.has(fold.id) : open.has(fold.id);
}

/** Who drops out of the drawing, who keeps a pill, and which cards an open frame wraps (the couple and everyone inside). */
export function foldDrawing(folds: readonly MarriedOut[], open: ReadonlySet<string>, shut: ReadonlySet<string> = new Set()) {
  const omit = new Set<string>();
  const pills = new Set<string>();
  const frames: string[][] = [];
  const closed = folds.filter((fold) => !foldIsOpen(fold, open, shut));
  for (const fold of closed) for (const id of fold.members) omit.add(id);
  for (const fold of folds) {
    // Folding an outer block hides the blocks inside it. Their anchor is one of the people put away.
    if (omit.has(fold.anchorId)) continue;
    if (foldIsOpen(fold, open, shut)) frames.push([fold.anchorId, ...fold.members]);
    else pills.add(fold.anchorId);
  }
  return { omit, pills, frames };
}

/**
 * What the canvas should draw for the frames switch.
 * Hiding frames drops the outlines, the title pills and the folding itself,
 * so a branch that was folded is still on the page. The open and shut sets
 * are left as they were, for when the frames come back.
 */
export function foldView(shown: boolean, folds: readonly MarriedOut[], open: ReadonlySet<string>, shut: ReadonlySet<string> = new Set()) {
  if (!shown) return { omit: new Set<string>(), pills: new Set<string>(), frames: [] as string[][] };
  return foldDrawing(folds, open, shut);
}

/**
 * Every couple with children, when one of them has parents in the tree to hang from.
 * The block wraps the spouse, the children and their own families. The couple at the top
 * of a tree has nobody above, so it stays without a block.
 * A daughter whose spouse or a descendant uses another surname than the one she was born
 * into is titled by that surname, and starts folded. Every other couple is titled by the
 * anchor's own name and starts open. A title stored for the couple wins over either.
 * A block an admin made from a couple that has no children still joins the list.
 */
export function marriedOutFolds(data: TreeData, g: Graph): MarriedOut[] {
  const blockOf = new Map<string, Block>();
  const blocks: Block[] = [];
  for (const person of data.people) {
    if (blockOf.has(person.id)) continue;
    const block: Block = { id: blocks.length, members: [], lines: [], order: [], kids: [], width: 0, kidsWidth: 0 };
    const stack = [person.id];
    while (stack.length) {
      const cur = stack.pop()!;
      if (blockOf.has(cur)) continue;
      blockOf.set(cur, block);
      block.members.push(cur);
      stack.push(...beside(g, cur));
    }
    blocks.push(block);
  }
  for (const [child, steps] of g.stepParents) {
    const birth = g.parents.get(child)?.[0];
    const host = birth ? blockOf.get(birth) : undefined;
    if (!host) continue;
    for (const step of steps) {
      const own = blockOf.get(step);
      if (!own || own === host || own.members.length !== 1) continue;
      if ((g.parents.get(step)?.length ?? 0) > 0 || (g.children.get(step)?.length ?? 0) > 0) continue;
      own.members = [];
      host.members.push(step);
      blockOf.set(step, host);
    }
  }

  const folds: MarriedOut[] = [];
  for (const block of blocks) {
    if (!block.members.length) continue;
    const born = block.members.filter((m) => (g.parents.get(m)?.length ?? 0) > 0);
    const anchorId = born.find((m) => g.byId.get(m)!.gender === 'm') ?? born[0];
    const anchor = anchorId ? g.byId.get(anchorId) : undefined;
    if (!anchor) continue;
    const partners = beside(g, anchor.id).filter((id) => block.members.includes(id));
    const members = branchMembers(g, anchor.id, partners);
    const hasChildren = [anchor.id, ...partners].some((id) => (g.children.get(id) ?? []).some((child) => members.includes(child)));
    if (!hasChildren) continue;
    const home = birthSurname(data, g, anchor);
    const different = members.filter((id) => {
      const surname = normSurname(g.byId.get(id)?.surname ?? '');
      return surname.length > 0 && surname !== home;
    });
    const marriedOut = anchor.gender === 'f' && !!home && different.length > 0;
    const named = marriedOut ? (partners.find((id) => different.includes(id)) ?? different[0]) : anchor.id;
    const row = storedRow(data, anchor.id);
    folds.push({
      id: anchor.id,
      anchorId: anchor.id,
      surname: g.byId.get(named)!.surname.trim(),
      members,
      title: row?.title.trim() || undefined,
      namedFor: marriedOut ? undefined : fullName(anchor),
      nativeName: marriedOut ? undefined : anchor.nativeName,
      defaultOpen: !marriedOut,
      rowId: row?.id,
      familyId: row?.familyId,
      partnerId: row ? (row.a === anchor.id ? row.b : row.a) : partners[0],
    });
  }

  for (const row of data.blocks ?? []) {
    const a = g.byId.get(row.a);
    const b = row.b ? g.byId.get(row.b) : undefined;
    if (!a || (row.b && !b)) continue;
    const anchor = [a, b].find((p): p is Person => !!p && (g.parents.get(p.id)?.length ?? 0) > 0);
    if (!anchor || folds.some((f) => f.anchorId === anchor.id)) continue;
    const other = [a, b].find((p): p is Person => !!p && p.id !== anchor.id);
    const partner = other && beside(g, anchor.id).includes(other.id) ? other : undefined;
    const members = branchMembers(g, anchor.id, partner ? [partner.id] : []);
    if (!members.length) continue;
    const surname = (partner ?? g.byId.get(members[0]))?.surname.trim() ?? '';
    folds.push({
      id: `block:${row.id}`,
      anchorId: anchor.id,
      surname,
      members,
      title: row.title.trim() || undefined,
      rowId: row.id,
      familyId: row.familyId,
      partnerId: other?.id,
      defaultOpen: false,
      manual: true,
    });
  }
  return folds;
}

/**
 * The partners of this person with whom "Group as a family" would make a block: the couple has
 * one member with parents in the tree to hang from, and nothing already groups that member.
 */
export function groupablePartners(data: TreeData, g: Graph, person: Person): Person[] {
  const taken = new Set(marriedOutFolds(data, g).map((f) => f.anchorId));
  return beside(g, person.id)
    .map((id) => g.byId.get(id))
    .filter((partner): partner is Person => {
      if (!partner) return false;
      const anchor = [person, partner].find((p) => (g.parents.get(p.id)?.length ?? 0) > 0);
      return !!anchor && !taken.has(anchor.id);
    });
}

const PILL_RESERVE = 196;
const FRAME_PAD = 72;
const FOLD_KEY = 'open-tree:folds';
const SHUT_KEY = 'open-tree:folds-shut';

function readFoldSet(storage: Pick<Storage, 'getItem'>, key: string, viewerId: string): Set<string> {
  try {
    const raw = JSON.parse(storage.getItem(key) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return new Set();
    const ids = (raw as Record<string, unknown>)[viewerId];
    if (!Array.isArray(ids)) return new Set();
    return new Set(ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

function writeFoldSet(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string, viewerId: string, ids: ReadonlySet<string>): void {
  try {
    const raw = JSON.parse(storage.getItem(key) ?? '{}') as unknown;
    const all = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
    all[viewerId] = [...ids];
    storage.setItem(key, JSON.stringify(all));
  } catch {
    // A private window may refuse storage. The branch still folds for this visit.
  }
}

/** Which married-out branches this viewer has opened. Missing means folded. */
export function loadOpenFolds(viewerId: string, storage: Pick<Storage, 'getItem'> = localStorage): Set<string> {
  return readFoldSet(storage, FOLD_KEY, viewerId);
}

export function saveOpenFolds(viewerId: string, open: ReadonlySet<string>, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): void {
  writeFoldSet(storage, FOLD_KEY, viewerId, open);
}

/** Son's branches this viewer has folded. Missing means open. */
export function loadShutFolds(viewerId: string, storage: Pick<Storage, 'getItem'> = localStorage): Set<string> {
  return readFoldSet(storage, SHUT_KEY, viewerId);
}

export function saveShutFolds(viewerId: string, shut: ReadonlySet<string>, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): void {
  writeFoldSet(storage, SHUT_KEY, viewerId, shut);
}

export function computeLayout(data: TreeData, g: Graph, options: LayoutOptions = {}): Layout {
  const omit = options.omit ?? new Set<string>();
  const pills = options.pills ?? new Set<string>();
  const ids = data.people.map((p) => p.id).filter((id) => !omit.has(id));
  const birth = (id: string) => dateValue(g.byId.get(id)?.birthDate) ?? Infinity;
  // Eldest first. A tree from the server gives the order of siblings; otherwise the dates of birth do.
  const age = (x: string, y: string) => -elderOf(g.byId.get(x), g.byId.get(y)) || (birth(x) === birth(y) ? 0 : birth(x) < birth(y) ? -1 : 1);

  // 1. Blocks: everyone connected through marriages.
  const blockOf = new Map<string, Block>();
  const blocks: Block[] = [];
  for (const id of ids) {
    if (blockOf.has(id)) continue;
    const block: Block = { id: blocks.length, members: [], lines: [], order: [], kids: [], width: 0, kidsWidth: 0 };
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      if (blockOf.has(cur)) continue;
      blockOf.set(cur, block);
      block.members.push(cur);
      stack.push(...beside(g, cur, omit));
    }
    blocks.push(block);
  }

  // A step-parent with no family of their own sits beside the parent, with no marriage between them.
  for (const [child, steps] of g.stepParents) {
    const birth = g.parents.get(child)?.[0];
    const host = birth ? blockOf.get(birth) : undefined;
    if (!host) continue;
    for (const step of steps) {
      const own = blockOf.get(step);
      if (!own || own === host || own.members.length !== 1) continue;
      if ((g.parents.get(step)?.length ?? 0) > 0 || (g.children.get(step)?.length ?? 0) > 0) continue;
      own.members = [];
      host.members.push(step);
      blockOf.set(step, host);
    }
  }
  for (let i = blocks.length - 1; i >= 0; i--) if (!blocks[i].members.length) blocks.splice(i, 1);

  // 2. Generations: a child sits one row below its parents, partners share a row.
  const gen = new Map(ids.map((id) => [id, 0]));
  const limit = ids.length + 5;
  for (let pass = 0, changed = true; changed && pass < limit; pass++) {
    changed = false;
    for (const id of ids) {
      for (const parent of g.parents.get(id)!) {
        if (gen.get(id)! < gen.get(parent)! + 1) {
          gen.set(id, gen.get(parent)! + 1);
          changed = true;
        }
      }
    }
    for (const b of blocks) {
      const row = Math.max(...b.members.map((m) => gen.get(m)!));
      for (const m of b.members) {
        if (gen.get(m) !== row) {
          gen.set(m, row);
          changed = true;
        }
      }
    }
  }
  // Pull ancestors down so no parent floats rows above their children.
  for (let pass = 0, changed = true; changed && pass < limit; pass++) {
    changed = false;
    for (const b of blocks) {
      const kids = b.members.flatMap((m) => g.children.get(m)!);
      if (!kids.length) continue;
      const want = Math.min(...kids.map((k) => gen.get(k)!)) - 1;
      if (want > gen.get(b.members[0])!) {
        for (const m of b.members) gen.set(m, want);
        changed = true;
      }
    }
  }

  // 3. Hang each block under the parents of one of its members.
  for (const b of blocks) {
    const born = b.members.filter((m) => g.parents.get(m)!.length > 0);
    b.anchor = born.find((m) => g.byId.get(m)!.gender === 'm') ?? born[0];
    if (b.anchor) b.parent = blockOf.get(g.parents.get(b.anchor)![0]);
  }
  for (const b of blocks) {
    const seen = new Set<Block>([b]);
    for (let up = b.parent; up; up = up.parent) {
      if (seen.has(up)) {
        b.parent = undefined;
        b.anchor = undefined;
        break;
      }
      seen.add(up);
    }
  }
  for (const b of blocks) b.parent?.kids.push(b);

  const rootOf = (b: Block) => {
    let r = b;
    while (r.parent) r = r.parent;
    return r;
  };
  const sizeOf = (b: Block): number => b.members.length + b.kids.reduce((n, k) => n + sizeOf(k), 0);

  // 4. A partner whose own parents are in another tree joins two families.
  // Keep that couple on the right edge of its tree and put the other tree next to it.
  const pullRight = new Set<Block>();
  const pullLeft = new Set<Block>();
  const joiner = new Set<string>();
  const guestsOf = new Map<Block, Block[]>();
  const isGuest = new Set<Block>();
  for (const b of blocks) {
    for (const m of b.members) {
      if (m === b.anchor || !g.parents.get(m)!.length) continue;
      const home = blockOf.get(g.parents.get(m)![0])!;
      const hostRoot = rootOf(b);
      const guestRoot = rootOf(home);
      if (hostRoot === guestRoot) continue;
      joiner.add(m);
      for (let up: Block | undefined = b; up; up = up.parent) pullRight.add(up);
      for (let up: Block | undefined = home; up; up = up.parent) pullLeft.add(up);
      guestsOf.set(hostRoot, [...(guestsOf.get(hostRoot) ?? []), guestRoot]);
      isGuest.add(guestRoot);
    }
  }

  const roots = blocks.filter((b) => !b.parent).sort((a, b) => sizeOf(b) - sizeOf(a));
  const treeOrder: Block[] = [];
  const placedRoot = new Set<Block>();
  const visit = (root: Block) => {
    if (placedRoot.has(root)) return;
    placedRoot.add(root);
    treeOrder.push(root);
    for (const guest of guestsOf.get(root) ?? []) visit(guest);
  };
  for (const r of roots) if (!isGuest.has(r)) visit(r);
  for (const r of roots) visit(r);

  // 5. Order partners inside a block and children under it.
  const unionOrder = new Map(g.unions.map((u, i) => [u.key, dateValue(u.marriedOn) ?? 99999999 + i]));
  for (const b of blocks) {
    const m = b.members;
    if (m.length === 1) {
      b.order = [...m];
    } else if (m.length === 2) {
      const [p, q] = m;
      if (joiner.has(p) !== joiner.has(q)) b.order = joiner.has(p) ? [q, p] : [p, q];
      else if (g.byId.get(p)!.gender === 'f' && g.byId.get(q)!.gender !== 'f') b.order = [q, p];
      else b.order = [p, q];
    } else {
      const inBlock = (id: string) => beside(g, id, omit).filter((x) => m.includes(x));
      const hub = [...m].sort((x, y) => inBlock(y).length - inBlock(x).length || (x === b.anchor ? -1 : y === b.anchor ? 1 : 0))[0];
      const placeOf = (spouse: string) => {
        const u = g.unions.find((item) => item.key === pairKey(hub, spouse));
        return u ? (u.a === hub ? u.orderA : u.orderB) : undefined;
      };
      const hubSpouses = inBlock(hub);
      // A marriage whose place this viewer cannot see is not put first: order by date unless every place is known.
      const allPlaced = hubSpouses.every((spouse) => placeOf(spouse) !== undefined);
      const side = (spouse: string) =>
        (allPlaced ? placeOf(spouse)! : 0) * 1e9 + (unionOrder.get(pairKey(hub, spouse)) ?? 0);
      const spouses = hubSpouses.sort((x, y) => side(x) - side(y));
      const rest = m.filter((x) => x !== hub && !spouses.includes(x));
      // First marriage on the left of the person, the next on the right. A third marriage takes a second row.
      const first = [spouses[0], hub, spouses[1], ...rest].filter((id): id is string => !!id);
      const more = spouses.slice(2);
      b.lines = more.length ? [first, more] : [first];
      b.hubAt = first.indexOf(hub);
      b.order = b.lines.flat();
    }
  }
  for (const b of blocks) if (!b.lines.length) b.lines = [b.order];

  const pull = (b: Block) => (pullLeft.has(b) ? -1 : 0) + (pullRight.has(b) ? 1 : 0);
  for (const b of blocks) {
    const slot = (kid: Block) => {
      const ps = g.parents.get(kid.anchor!)!.map((p) => b.order.indexOf(p));
      return ps.reduce((s, i) => s + i, 0) / ps.length;
    };
    b.kids.sort((x, y) => slot(x) - slot(y) || pull(x) - pull(y) || age(x.anchor!, y.anchor!));
  }

  // 6. Widths bottom-up, positions top-down.
  const measured = new Set<Block>();
  const measure = (b: Block): number => {
    if (measured.has(b)) return b.width;
    measured.add(b);
    b.kidsWidth = b.kids.reduce((w, k) => w + measure(k), 0) + Math.max(0, b.kids.length - 1) * SIBLING_GAP;
    b.width = Math.max(blockWidth(b), b.kidsWidth);
    if (b.members.some((id) => pills.has(id))) b.width += PILL_RESERVE;
    return b.width;
  };

  const lineDepth = Math.max(1, ...blocks.map((b) => b.lines.length));
  const linePitch = CARD_H + 28;
  const genPitch = ROW_H + (lineDepth - 1) * linePitch;

  const cards = new Map<string, CardPos>();
  const place = (b: Block, left: number) => {
    b.lines.forEach((line, row) => {
      const start = row === 0 ? left + (b.width - lineWidth(b.lines[0])) / 2 : left + (b.width - lineWidth(b.lines[0])) / 2 + secondRowOffset(b);
      line.forEach((id, i) => {
        const generation = gen.get(id)!;
        cards.set(id, {
          id,
          x: start + i * (CARD_W + PARTNER_GAP),
          y: generation * genPitch + row * linePitch,
          gen: generation,
        });
      });
    });
    let x = left + (b.width - b.kidsWidth) / 2;
    for (const kid of b.kids) {
      place(kid, x);
      x += kid.width + SIBLING_GAP;
    }
  };

  const labels: TreeLabel[] = [];
  let cursor = 0;
  for (const root of treeOrder) {
    measure(root);
    place(root, cursor);
    const first = cards.get(root.order[0])!;
    labels.push({
      familyId: root.order.map((id) => g.byId.get(id)!.families[0]).find(Boolean),
      x: cursor + root.width / 2,
      y: first.y,
    });
    cursor += root.width + TREE_GAP;
  }

  // 7. Lines.
  const centre = (id: string): Pt => {
    const c = cards.get(id)!;
    return { x: c.x + CARD_W / 2, y: c.y + AVATAR_CY };
  };

  const couples: CoupleLink[] = [];
  const knots = new Map<string, Pt>();
  for (const u of g.unions) {
    if (!cards.has(u.a) || !cards.has(u.b)) continue;
    const ca = cards.get(u.a)!;
    const cb = cards.get(u.b)!;
    const kind = u.ended === 'parted' ? 'parted' : u.married || u.implied ? 'married' : 'partner';
    if (ca.y !== cb.y) {
      // A marriage on the second row: the line leaves the foot of the upper card and meets the top of the lower one.
      const [up, down] = ca.y < cb.y ? [ca, cb] : [cb, ca];
      const from = { x: up.x + CARD_W / 2, y: up.y + CARD_H - 4 };
      const to = { x: down.x + CARD_W / 2, y: down.y + AVATAR_CY - AVATAR / 2 - 4 };
      // A quarter of the way along, so it does not land on the children's line of the marriage beside it.
      const knot = { x: from.x + (to.x - from.x) / 4, y: from.y + (to.y - from.y) / 4 };
      knots.set(u.key, knot);
      couples.push({ key: u.key, a: u.a, b: u.b, from, to, knot, kind });
      continue;
    }
    const [l, r] = centre(u.a).x <= centre(u.b).x ? [centre(u.a), centre(u.b)] : [centre(u.b), centre(u.a)];
    const knot = { x: (l.x + r.x) / 2, y: Math.max(l.y, r.y) };
    knots.set(u.key, knot);
    couples.push({
      key: u.key,
      a: u.a,
      b: u.b,
      from: { x: l.x + AVATAR / 2 + 5, y: l.y },
      to: { x: r.x - AVATAR / 2 - 5, y: r.y },
      knot,
      kind,
    });
  }

  const childLinks = new Map<string, ChildLink>();
  for (const id of ids) {
    const parents = g.parents.get(id)!.filter((p) => cards.has(p));
    const card = cards.get(id);
    if (!parents.length || !card) continue;
    const knot = knots.get(parentKey(parents));
    const parentRow = Math.max(...parents.map((p) => cards.get(p)!.y));
    const from = knot ?? { x: cards.get(parents[0])!.x + CARD_W / 2, y: parentRow + CARD_H - 4 };
    const to = { x: card.x + CARD_W / 2, y: card.y - 2 };
    const drop = Math.max(from.y, parentRow + CARD_H + 2);
    const reach = (to.y - drop) * 0.62;
    const d =
      to.y > drop
        ? `M${from.x},${from.y}L${from.x},${drop}C${from.x},${drop + reach} ${to.x},${to.y - reach} ${to.x},${to.y}`
        : `M${from.x},${from.y}L${to.x},${to.y}`;
    childLinks.set(id, { childId: id, parents, from, to, d, far: blockOf.get(id)!.anchor !== id });
  }

  const stepLinks: StepLink[] = [];
  for (const id of ids) {
    const card = cards.get(id);
    if (!card) continue;
    for (const parentId of g.stepParents.get(id) ?? []) {
      const parent = cards.get(parentId);
      if (!parent) continue;
      const from = { x: parent.x + CARD_W / 2, y: parent.y + CARD_H - 4 };
      const to = { x: card.x + CARD_W / 2, y: card.y - 2 };
      const midY = (from.y + to.y) / 2;
      stepLinks.push({
        childId: id,
        parentId,
        d: `M${from.x},${from.y}L${from.x},${midY}L${to.x},${midY}L${to.x},${to.y}`,
      });
    }
  }

  const all = [...cards.values()];
  const bounds = all.length
    ? {
        minX: Math.min(...all.map((c) => c.x)),
        minY: Math.min(...all.map((c) => c.y)),
        maxX: Math.max(...all.map((c) => c.x)) + CARD_W,
        maxY: Math.max(...all.map((c) => c.y)) + CARD_H,
      }
    : { minX: 0, minY: 0, maxX: CARD_W, maxY: CARD_H };

  for (const id of pills) {
    const card = cards.get(id);
    if (!card) continue;
    bounds.maxX = Math.max(bounds.maxX, card.x + CARD_W + PILL_RESERVE);
  }
  for (const group of options.frames ?? []) {
    const placed = group.map((id) => cards.get(id)).filter((card): card is CardPos => !!card);
    if (!placed.length) continue;
    bounds.minX = Math.min(bounds.minX, Math.min(...placed.map((c) => c.x)) - FRAME_PAD);
    bounds.minY = Math.min(bounds.minY, Math.min(...placed.map((c) => c.y)) - FRAME_PAD - 28);
    bounds.maxX = Math.max(bounds.maxX, Math.max(...placed.map((c) => c.x)) + CARD_W + FRAME_PAD);
    bounds.maxY = Math.max(bounds.maxY, Math.max(...placed.map((c) => c.y)) + CARD_H + FRAME_PAD);
  }

  const rows = [...new Set(all.map((c) => c.gen))].sort((a, b) => a - b).map((n) => ({ gen: n, y: Math.min(...all.filter((c) => c.gen === n).map((c) => c.y)) }));

  return { cards, couples, childLinks, stepLinks, rows, labels, bounds };
}
