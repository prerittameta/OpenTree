export type Gender = 'm' | 'f' | 'o';

/** Who may see a group of fields, from narrowest to widest. */
export type Visibility = 'me' | 'close' | 'family' | 'linked';

export type FieldGroup = 'identity' | 'about' | 'heritage' | 'birthday' | 'personal' | 'contact';

export interface Person {
  id: string;
  given: string;
  surname: string;
  maidenName?: string;
  /** Name in the family's own script, e.g. Devanagari. */
  nativeName?: string;
  /** Ghar ka naam. */
  nickname?: string;
  gender: Gender;
  /** YYYY, YYYY-MM or YYYY-MM-DD. Elders often only have a year. */
  birthDate?: string;
  /** Clock time of birth as HH:MM, shared with the day and month of birth. */
  birthTime?: string;
  /** Where they were born, shared with the day and month of birth. */
  birthPlace?: string;
  /** MM-DD, on a tree from the server when the day is shared with the viewer and the year is not. */
  birthday?: string;
  deathDate?: string;
  deceased?: boolean;
  /** Data URL of a small square image. */
  photo?: string;
  /** Up to two parent ids. */
  parents: string[];
  /** Family spaces this person belongs to. */
  families: string[];

  occupation?: string;
  city?: string;
  bio?: string;

  gotra?: string;
  kuldevta?: string;
  nativeVillage?: string;
  rashi?: string;
  nakshatra?: string;

  bloodGroup?: string;

  phone?: string;
  email?: string;
  whatsapp?: string;
  instagram?: string;
  facebook?: string;
  linkedin?: string;

  visibility?: Partial<Record<FieldGroup, Visibility>>;

  /**
   * On a tree from the server: the groups the server sent for this person. It sends
   * only what the signed-in person may see, so a group missing here is hidden from them.
   */
  seen?: FieldGroup[];
  /**
   * On a tree from the server: this person's place among each parent's children,
   * by parent id, 1 for the eldest. The server sends the order because the dates may be hidden.
   */
  places?: Record<string, number>;
  /** Step-parents the server showed. They are not parents by birth and are not a marriage. */
  stepParents?: string[];
}

export interface Union {
  id: string;
  a: string;
  b: string;
  marriedOn?: string;
  /**
   * False when the server says the two are partners and did not marry.
   * Left out on a saved copy from before this, which only knew marriages.
   */
  married?: boolean;
  /**
   * Where this couple comes among each partner's couples, 1 for the first.
   * Only when the server shared the couple's details.
   */
  orderA?: number;
  orderB?: number;
  /** How the couple came to an end, when the server says it has: one of them died, or they parted. */
  ended?: 'death' | 'parted';
  /**
   * Divorce, separation or death. Only present when the server shared the couple's
   * details. The tree never draws this; a profile may.
   */
  endedHow?: 'divorce' | 'separation' | 'death';
}

export interface Family {
  id: string;
  name: string;
  nativeName?: string;
  /** The name of a family colour, 'marigold' or 'teal'. Older saved trees hold the colour itself. */
  color: string;
  admins: string[];
}

/**
 * A frame and a title around one branch, kept on the server and the same for the whole family.
 * It anchors on a couple, or on one person, and holds no details: who may see what inside does not change.
 */
export interface FamilyBlock {
  id: string;
  familyId: string;
  /** The couple's smaller id first, as the server stores it, or the one person. */
  a: string;
  b?: string;
  title: string;
}

export interface TreeData {
  version: 1;
  people: Person[];
  unions: Union[];
  families: Family[];
  /** Pairs of family ids whose admins have agreed to link. */
  links: [string, string][];
  /** The person using the app: the one the signed-in account has claimed. */
  meId: string;
  /** Titles and made blocks the family shares. A branch that is found by its surname needs no row. */
  blocks?: FamilyBlock[];
}

export type Lang = 'hi' | 'en';
