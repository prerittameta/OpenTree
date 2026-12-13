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
}

export interface Union {
  id: string;
  a: string;
  b: string;
  marriedOn?: string;
}

export interface Family {
  id: string;
  name: string;
  nativeName?: string;
  /** The name of a family colour, 'marigold' or 'teal'. Older saved trees hold the colour itself. */
  color: string;
  admins: string[];
}

export interface TreeData {
  version: 1;
  people: Person[];
  unions: Union[];
  families: Family[];
  /** Pairs of family ids whose admins have agreed to link. */
  links: [string, string][];
  /** The person this browser belongs to. */
  meId: string;
}

export type Lang = 'hi' | 'en';
