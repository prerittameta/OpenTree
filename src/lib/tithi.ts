/**
 * The lunar day of a death, and the calendar day it falls on in another year.
 *
 * A tithi is the Moon moving 12 degrees away from the Sun. The tithi of a
 * civil day is the one current at sunrise, which is how a panchang names the day.
 * Positions and sunrise come from astronomy-engine (Don Cross, MIT).
 * The lunar month uses the Lahiri sidereal zodiac: 23°15' on 21 March 1956,
 * 0h UT, plus the IAU 1976 general precession in longitude
 * (Lieske, Lederle, Fricke and Morando, 1977). That is the ayanamsa of the
 * Indian national calendar. Amanta months end at the new moon. Purnimanta
 * months end at the full moon. Amanta is the default.
 *
 * Nothing here is stored. A family still on the calendar anniversary is left there.
 */
import { Body, EclipticGeoMoon, Observer, SearchMoonPhase, SearchRiseSet, SunPosition, type AstroTime } from 'astronomy-engine';
import { upcomingReminders, type Reminder, type ReminderPerson, type RemindersInput, type Tithi, type TithiDates } from './reminders';

export type MonthSystem = 'amanta' | 'purnimanta';

export type Place = {
  /** Degrees north. */
  latitude: number;
  /** Degrees east. */
  longitude: number;
  /** Metres above sea level. Sunrise barely moves with this. */
  elevation?: number;
};

/**
 * New Delhi, the place the published checks were made for.
 * A family elsewhere can pass its own place: the day changes only when a
 * tithi ends close to sunrise.
 */
export const NEW_DELHI: Place = {
  latitude: 28 + 38 / 60 + 8 / 3600,
  longitude: 77 + 13 / 60 + 28 / 3600,
  elevation: 212,
};

/** India has no daylight-saving time. The civil day is this offset from UTC. */
const INDIA_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

const J2000_JD = 2451545;
/** 21 March 1956, 0h UT. Lahiri's ayanamsa is 23°15' here. */
const LAHIRI_EPOCH_JD = 2435553.5;
const LAHIRI_AT_EPOCH = 23.25;

/**
 * Sidereal sign entered during an amanta month, and the month it names.
 * Mesha names Chaitra, Vrishabha names Vaishakha, and so on to Meena, which names Phalguna.
 */
const MONTH_OF_RASHI = [
  'Chaitra',
  'Vaishakha',
  'Jyeshtha',
  'Ashadha',
  'Shravana',
  'Bhadrapada',
  'Ashwina',
  'Kartika',
  'Margashirsha',
  'Pausha',
  'Magha',
  'Phalguna',
] as const;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function norm(degrees: number): number {
  const wrapped = degrees % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

/** IAU 1976 general precession in longitude, in degrees, from J2000. */
function precession(julianDay: number): number {
  const centuries = (julianDay - J2000_JD) / 36525;
  return (5029.0966 * centuries + 1.11113 * centuries * centuries - 0.000006 * centuries ** 3) / 3600;
}

function lahiri(time: AstroTime): number {
  return LAHIRI_AT_EPOCH - precession(LAHIRI_EPOCH_JD) + precession(time.ut + J2000_JD);
}

function siderealSun(time: AstroTime): number {
  return norm(SunPosition(time).elon - lahiri(time));
}

function elongation(time: AstroTime): number {
  return norm(EclipticGeoMoon(time).lon - SunPosition(time).elon);
}

function observerOf(place: Place): Observer {
  return new Observer(place.latitude, place.longitude, place.elevation ?? 0);
}

function civilDate(time: AstroTime): string {
  return new Date(time.date.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);
}

function parseIso(value: string): { y: number; m: number; d: number } | null {
  const match = DATE.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

function addDays(iso: string, days: number): string {
  const parts = parseIso(iso);
  if (!parts) return iso;
  return new Date(Date.UTC(parts.y, parts.m - 1, parts.d) + days * 86400000).toISOString().slice(0, 10);
}

function sunriseOn(iso: string, place: Place): AstroTime | null {
  const parts = parseIso(iso);
  if (!parts) return null;
  const start = new Date(Date.UTC(parts.y, parts.m - 1, parts.d) - 18 * 3600000);
  const rise = SearchRiseSet(Body.Sun, observerOf(place), +1, start, 2);
  if (!rise || civilDate(rise) !== iso) return null;
  return rise;
}

function nextNewMoon(after: AstroTime): AstroTime | null {
  return SearchMoonPhase(0, after, 40);
}

function previousNewMoon(before: AstroTime): AstroTime | null {
  return SearchMoonPhase(0, before, -40);
}

/** Sidereal signs the Sun enters strictly after `start` and up to `end`. */
function sankrantis(start: AstroTime, end: AstroTime): number[] {
  const found: number[] = [];
  let from = start;
  let lon = siderealSun(from);
  for (let guard = 0; guard < 3; guard++) {
    const want = ((Math.floor(lon / 30 + 1e-9) + 1) * 30) % 360;
    let lo = from;
    let hi = from.AddDays(33);
    for (let step = 0; step < 40; step++) {
      const mid = lo.AddDays((hi.ut - lo.ut) / 2);
      if (norm(siderealSun(mid) - lon) < norm(want - lon) - 1e-9) lo = mid;
      else hi = mid;
    }
    if (hi.ut > end.ut + 1e-6) break;
    if (hi.ut > start.ut + 1e-6) found.push(Math.round(norm(siderealSun(hi)) / 30) % 12);
    from = hi.AddDays(0.05);
    lon = siderealSun(from);
  }
  return found;
}

/**
 * The amanta month that runs from one new moon to the next.
 * A month with no sankranti is adhik and takes the next month's name.
 * A month with two sankrantis keeps the first name; the second month is skipped that year.
 */
function amantaMonth(start: AstroTime, end: AstroTime): { month: string; adhik: boolean } | null {
  const entered = sankrantis(start, end);
  if (entered.length > 0) return { month: MONTH_OF_RASHI[entered[0]], adhik: false };
  const following = nextNewMoon(end.AddDays(0.1));
  if (!following) return null;
  const nextEntered = sankrantis(end, following);
  if (nextEntered.length === 0) return null;
  return { month: MONTH_OF_RASHI[nextEntered[0]], adhik: true };
}

function asTithi(time: AstroTime, system: MonthSystem): Tithi | null {
  const raw = Math.floor(elongation(time) / 12) % 30;
  const paksha = raw < 15 ? 'shukla' : 'krishna';
  const index = raw < 15 ? raw + 1 : raw - 14;
  const next = nextNewMoon(time.AddDays(1 / 86400));
  const prev = previousNewMoon(time);
  if (!next || !prev) return null;
  let named = amantaMonth(prev, next);
  if (!named) return null;
  if (paksha === 'krishna' && system === 'purnimanta') {
    const after = nextNewMoon(next.AddDays(0.1));
    if (!after) return null;
    const shifted = amantaMonth(next, after);
    if (!shifted) return null;
    named = shifted;
  }
  return { month: named.month, paksha, index, ...(named.adhik ? { adhik: true } : {}) };
}

/** The tithi current at sunrise on this civil day, in India. Null when the date is not a real day. */
export function tithiOn(isoDate: string, system: MonthSystem = 'amanta', place: Place = NEW_DELHI): Tithi | null {
  const rise = sunriseOn(isoDate, place);
  if (!rise) return null;
  return asTithi(rise, system);
}

function sameDay(a: Tithi, b: Tithi): boolean {
  return a.month === b.month && a.paksha === b.paksha && a.index === b.index && !!a.adhik === !!b.adhik;
}

/**
 * The calendar day in `year` on which the death's tithi comes round.
 * When the death was in an adhik month and this year has no extra month of that name,
 * the ordinary month is used. When this year has both, an adhik death stays in the
 * extra month and an ordinary death stays in the ordinary one.
 * A tithi that never touches sunrise this year (it ends between two sunrises) has no day.
 */
export function tithiAnniversary(deathIso: string, year: number, system: MonthSystem = 'amanta', place: Place = NEW_DELHI): string | null {
  const death = tithiOn(deathIso, system, place);
  if (!death || !Number.isInteger(year) || year < 1 || year > 9999) return null;
  const start = `${String(year).padStart(4, '0')}-01-01`;
  const end = `${String(year).padStart(4, '0')}-12-31`;
  const exact = matchingDays(death, start, end, system, place);
  if (exact.length > 0) return exact[0];
  if (!death.adhik) return null;
  const ordinary = matchingDays({ ...death, adhik: undefined }, start, end, system, place);
  return ordinary[0] ?? null;
}

function matchingDays(wanted: Tithi, from: string, to: string, system: MonthSystem, place: Place): string[] {
  const found: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const day = tithiOn(date, system, place);
    if (day && sameDay(day, wanted)) found.push(date);
  }
  return found;
}

function fullDeath(person: ReminderPerson): string | null {
  const death = person.death;
  if (!death || death.year == null || death.month == null || death.day == null) return null;
  const iso = `${String(death.year).padStart(4, '0')}-${String(death.month).padStart(2, '0')}-${String(death.day).padStart(2, '0')}`;
  return parseIso(iso) ? iso : null;
}

function withoutTithi(person: ReminderPerson): ReminderPerson {
  if (!person.death?.tithi && !person.death?.basis) return person;
  const death = { ...person.death };
  delete death.tithi;
  delete death.basis;
  return { ...person, death };
}

type Choice = 'barsi' | 'tithi' | 'recorded';

function choiceFor(person: ReminderPerson, family: 'barsi' | 'tithi'): Choice {
  if (person.death?.basis === 'barsi') return 'barsi';
  if (person.death?.basis === 'tithi') return 'tithi';
  if (family === 'tithi') return 'tithi';
  if (person.death?.tithi) return 'recorded';
  return 'barsi';
}

export type AnniversaryOptions = {
  /** Default barsi: the calendar day, unless this person has chosen otherwise. */
  basis?: 'barsi' | 'tithi';
  /** Default amanta. Purnimanta names the dark fortnight one month later. */
  monthSystem?: MonthSystem;
  place?: Place;
};

/**
 * The same reminders as `upcomingReminders`, with lunar anniversaries filled in
 * for whoever has chosen them. A family left on barsi is unchanged, including
 * a tithi that was already written on one person: that still comes from the
 * dates the caller supplied, not from a new calculation.
 */
export function remindersUsingAnniversary(input: RemindersInput, options: AnniversaryOptions = {}): Reminder[] {
  const family = options.basis ?? 'barsi';
  const system = options.monthSystem ?? 'amanta';
  const place = options.place ?? NEW_DELHI;
  const people: ReminderPerson[] = [];
  const extra: TithiDates[] = [];

  for (const person of input.people) {
    const choice = choiceFor(person, family);
    if (choice === 'recorded') {
      people.push(person);
      continue;
    }
    if (choice === 'barsi') {
      people.push(withoutTithi(person));
      continue;
    }
    const iso = fullDeath(person);
    const lunar = iso ? tithiOn(iso, system, place) : null;
    if (!iso || !lunar) {
      people.push(person.death?.basis === 'tithi' ? withoutTithi(person) : person);
      continue;
    }
    let dates = matchingDays(lunar, input.from, input.to, system, place);
    let tithi = lunar;
    if (dates.length === 0 && lunar.adhik) {
      tithi = { month: lunar.month, paksha: lunar.paksha, index: lunar.index };
      dates = matchingDays(tithi, input.from, input.to, system, place);
    }
    people.push({ ...person, death: { ...person.death, tithi } });
    extra.push({ tithi, dates });
  }

  return upcomingReminders({ ...input, people, tithiDates: [...(input.tithiDates ?? []), ...extra] });
}
