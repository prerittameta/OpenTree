/**
 * Upcoming dates worth a reminder, worked out from only what one viewer can see.
 * No clock, no time zone and no network: the caller passes the viewer's own
 * calendar dates. Screens and a later email job both call this.
 */

/** A calendar date in pieces. Leave out any piece the viewer cannot see. */
export type DateParts = {
  year?: number;
  month?: number;
  day?: number;
};

/** The bright half or the dark half of a lunar month. */
export type Paksha = 'shukla' | 'krishna';

/**
 * A lunar day. Present only when the viewer can see it.
 * `index` 1 is pratipada and 15 is purnima in the bright half, or amavasya in the dark half.
 */
export type Tithi = {
  /** Lunar month, such as "Chaitra". */
  month: string;
  paksha: Paksha;
  index: number;
  /**
   * The extra lunar month (adhik maas). Omitted on an ordinary month.
   * In a year that has both, an adhik death is remembered in the extra month.
   */
  adhik?: boolean;
};

/** A death the viewer can see, on the common calendar, on the lunar calendar, or both. */
export type DeathDate = DateParts & {
  tithi?: Tithi;
  /**
   * barsi keeps the calendar day of the death. tithi keeps the lunar day.
   * Omit it and the caller decides. The calendar day is the default.
   */
  basis?: 'barsi' | 'tithi';
};

/** One person, with only the birthday and death the viewer is allowed to know. */
export type ReminderPerson = {
  id: string;
  name: string;
  birthday?: DateParts;
  /**
   * Present when the viewer can see that this person has passed away.
   * The date may be only partly known. A tithi the viewer cannot see is left off.
   */
  death?: DeathDate;
  /** Already named for this viewer, one line, such as "भाभी / Cousin’s wife". */
  relation?: string;
};

export type UnionKind = 'marriage' | 'partnership';

/** A couple. Only a marriage that has not ended has an anniversary. */
export type ReminderUnion = {
  id: string;
  kind: UnionKind;
  partners: [string, string];
  start?: DateParts;
  ended?: boolean;
};

/** Calendar days, supplied by the caller, on which one tithi falls. */
export type TithiDates = {
  tithi: Tithi;
  /** YYYY-MM-DD on the viewer's calendar. Days outside the window are ignored. */
  dates: string[];
};

export type RemindersInput = {
  people: ReminderPerson[];
  unions: ReminderUnion[];
  /** First day of the window, the viewer's calendar, as YYYY-MM-DD. */
  from: string;
  /** Last day of the window, included, as YYYY-MM-DD. */
  to: string;
  /**
   * Where each tithi falls in this window. This module does not compute the lunar calendar.
   * Used only for a death anniversary whose tithi the viewer can see.
   */
  tithiDates?: TithiDates[];
};

export type ReminderKind = 'birthday' | 'wedding' | 'death';

export type ReminderPersonRef = {
  id: string;
  name: string;
  relation?: string;
};

export type Reminder = {
  /** The day to remind, YYYY-MM-DD, on the viewer's calendar. */
  date: string;
  kind: ReminderKind;
  /** One person, or both partners of a marriage, in the order they were given. */
  people: ReminderPersonRef[];
  /**
   * The age, the years of marriage, or the years since the death.
   * Left out when that year was hidden.
   */
  years?: number;
  /** Set for a wedding anniversary. */
  unionId?: string;
  /**
   * Set when a death anniversary is kept on its tithi rather than the calendar day.
   * One line, such as "Chaitra, shukla paksha, dvitiya".
   */
  tithi?: string;
};

const KIND_ORDER: Record<ReminderKind, number> = { birthday: 0, wedding: 1, death: 2 };

const TITHI_NAME = [
  '',
  'pratipada',
  'dvitiya',
  'tritiya',
  'chaturthi',
  'panchami',
  'shashthi',
  'saptami',
  'ashtami',
  'navami',
  'dashami',
  'ekadashi',
  'dwadashi',
  'trayodashi',
  'chaturdashi',
] as const;

/** The name a reminder shows for a tithi, such as "Chaitra, shukla paksha, dvitiya". */
export function tithiLabel(tithi: Tithi): string {
  const day = tithi.index === 15 ? (tithi.paksha === 'shukla' ? 'purnima' : 'amavasya') : TITHI_NAME[tithi.index];
  const month = `${tithi.adhik ? 'Adhik ' : ''}${tithi.month.trim()}`;
  return `${month}, ${tithi.paksha} paksha, ${day}`;
}

/** A birthday or a marriage older than this is left out. A death anniversary is not. */
export const MAX_LIVING_YEARS = 120;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

type Ymd = { y: number; m: number; d: number };

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month] ?? 0;
}

/** A month and day that can fall on a real calendar, with 29 February allowed. */
function monthDay(parts?: DateParts): { month: number; day: number } | null {
  if (!parts || parts.month == null || parts.day == null) return null;
  const { month, day } = parts;
  if (!Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1) return null;
  const longest = month === 2 ? 29 : daysInMonth(2023, month);
  if (day > longest) return null;
  return { month, day };
}

function knownYear(parts?: DateParts): number | null {
  if (!parts || parts.year == null || !Number.isInteger(parts.year)) return null;
  if (parts.year < 1 || parts.year > 9999) return null;
  return parts.year;
}

function parseDate(value: string): Ymd | null {
  const match = DATE.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

function iso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * The day this month and day falls in a given year.
 * 29 February falls on 1 March in a year that has no 29 February.
 */
function occurrence(year: number, month: number, day: number): string | null {
  if (month === 2 && day === 29 && !isLeap(year)) return iso(year, 3, 1);
  if (day > daysInMonth(year, month)) return null;
  return iso(year, month, day);
}

function datesInWindow(month: number, day: number, from: Ymd, to: Ymd): string[] {
  const found: string[] = [];
  for (let year = from.y; year <= to.y; year++) {
    const date = occurrence(year, month, day);
    if (date && date >= iso(from.y, from.m, from.d) && date <= iso(to.y, to.m, to.d)) found.push(date);
  }
  return found;
}

function ref(person: ReminderPerson): ReminderPersonRef {
  const relation = person.relation?.trim();
  return relation ? { id: person.id, name: person.name, relation } : { id: person.id, name: person.name };
}

function fullDate(parts?: DateParts): string | null {
  const md = monthDay(parts);
  const year = knownYear(parts);
  if (!md || year == null) return null;
  return occurrence(year, md.month, md.day);
}

/**
 * Whether a birthday in this year should be kept, given what is known of a death.
 * A person we know has passed away has no birthday after the death.
 * When the death is only partly known, the birthday is kept only when it is
 * certainly on or before the death.
 */
function birthdayStillHeld(date: string, person: ReminderPerson): boolean {
  if (!person.death) return true;
  const deathOn = fullDate(person.death);
  if (deathOn) return date <= deathOn;
  const deathYear = knownYear(person.death);
  if (deathYear != null) return Number(date.slice(0, 4)) < deathYear;
  return false;
}

function sameTithi(a: Tithi, b: Tithi): boolean {
  return (
    a.month.trim().toLowerCase() === b.month.trim().toLowerCase() &&
    a.paksha === b.paksha &&
    a.index === b.index &&
    !!a.adhik === !!b.adhik
  );
}

function knownTithi(tithi?: Tithi): Tithi | null {
  if (!tithi) return null;
  if (tithi.paksha !== 'shukla' && tithi.paksha !== 'krishna') return null;
  if (!Number.isInteger(tithi.index) || tithi.index < 1 || tithi.index > 15) return null;
  if (!tithi.month.trim()) return null;
  return tithi;
}

/** Supplied days for this tithi that fall inside the window, each once, earliest first. */
function suppliedTithiDates(tithi: Tithi, list: TithiDates[] | undefined, from: string, to: string): string[] {
  const found = new Set<string>();
  for (const entry of list ?? []) {
    if (!sameTithi(entry.tithi, tithi)) continue;
    for (const raw of entry.dates) {
      const parsed = parseDate(raw);
      if (!parsed) continue;
      const date = iso(parsed.y, parsed.m, parsed.d);
      if (date >= from && date <= to) found.add(date);
    }
  }
  return [...found].sort();
}

function yearsSince(date: string, year: number | null, earliest: number): number | undefined | null {
  if (year == null) return undefined;
  const years = Number(date.slice(0, 4)) - year;
  if (years < earliest || years > MAX_LIVING_YEARS) return null;
  return years;
}

/**
 * Reminders inside the window, earliest day first.
 * On one day, birthdays come before wedding anniversaries, then death anniversaries,
 * and people are ordered by name.
 */
export function upcomingReminders(input: RemindersInput): Reminder[] {
  const from = parseDate(input.from);
  const to = parseDate(input.to);
  if (!from || !to || input.from > input.to) return [];

  const byId = new Map(input.people.map((person) => [person.id, person]));
  const reminders: Reminder[] = [];

  for (const person of input.people) {
    const birthday = monthDay(person.birthday);
    if (birthday) {
      const birthYear = knownYear(person.birthday);
      for (const date of datesInWindow(birthday.month, birthday.day, from, to)) {
        if (!birthdayStillHeld(date, person)) continue;
        const years = yearsSince(date, birthYear, 0);
        if (years === null) continue;
        reminders.push({ date, kind: 'birthday', people: [ref(person)], ...(years !== undefined ? { years } : {}) });
      }
    }

    const tithi = knownTithi(person.death?.tithi);
    if (tithi) {
      const deathYear = knownYear(person.death);
      const label = tithiLabel(tithi);
      for (const date of suppliedTithiDates(tithi, input.tithiDates, input.from, input.to)) {
        if (deathYear == null) {
          reminders.push({ date, kind: 'death', people: [ref(person)], tithi: label });
          continue;
        }
        const years = Number(date.slice(0, 4)) - deathYear;
        if (years < 1) continue;
        reminders.push({ date, kind: 'death', people: [ref(person)], years, tithi: label });
      }
    } else {
      const death = monthDay(person.death);
      if (death) {
        const deathYear = knownYear(person.death);
        for (const date of datesInWindow(death.month, death.day, from, to)) {
          if (deathYear == null) {
            reminders.push({ date, kind: 'death', people: [ref(person)] });
            continue;
          }
          const years = Number(date.slice(0, 4)) - deathYear;
          if (years < 1) continue;
          reminders.push({ date, kind: 'death', people: [ref(person)], years });
        }
      }
    }
  }

  for (const union of input.unions) {
    if (union.kind !== 'marriage' || union.ended) continue;
    const start = monthDay(union.start);
    if (!start) continue;
    const [a, b] = union.partners;
    const first = byId.get(a);
    const second = byId.get(b);
    if (!first || !second) continue;
    const startYear = knownYear(union.start);
    for (const date of datesInWindow(start.month, start.day, from, to)) {
      const years = yearsSince(date, startYear, 1);
      if (years === null) continue;
      reminders.push({
        date,
        kind: 'wedding',
        people: [ref(first), ref(second)],
        unionId: union.id,
        ...(years !== undefined ? { years } : {}),
      });
    }
  }

  reminders.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    return a.people.map((person) => person.name).join('\u0000').localeCompare(b.people.map((person) => person.name).join('\u0000'));
  });
  return reminders;
}
