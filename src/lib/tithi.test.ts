import { describe, expect, it } from 'vitest';
import { tithiLabel, upcomingReminders, type ReminderPerson } from './reminders';
import { remindersUsingAnniversary, tithiAnniversary, tithiOn } from './tithi';

/**
 * Published sunrise tithis for New Delhi.
 * The festival names are the days whose panchang tithi is that sunrise,
 * not a celebration that is kept the evening before.
 * Drik Panchang (New Delhi) gives 12 December 2026 as Margashirsha, shukla tritiya.
 * Adhik Jyeshtha 2026 runs from 17 May to 15 June. Adhik Shravana 2023 begins on 18 July.
 */
const PUBLISHED: { date: string; amanta: string; purnimanta: string }[] = [
  { date: '2024-11-01', amanta: 'Ashwina, krishna paksha, amavasya', purnimanta: 'Kartika, krishna paksha, amavasya' },
  { date: '2024-11-02', amanta: 'Kartika, shukla paksha, pratipada', purnimanta: 'Kartika, shukla paksha, pratipada' },
  { date: '2025-03-14', amanta: 'Phalguna, shukla paksha, purnima', purnimanta: 'Phalguna, shukla paksha, purnima' },
  { date: '2025-04-06', amanta: 'Chaitra, shukla paksha, navami', purnimanta: 'Chaitra, shukla paksha, navami' },
  { date: '2024-08-19', amanta: 'Shravana, shukla paksha, purnima', purnimanta: 'Shravana, shukla paksha, purnima' },
  { date: '2024-08-26', amanta: 'Shravana, krishna paksha, ashtami', purnimanta: 'Bhadrapada, krishna paksha, ashtami' },
  { date: '2024-09-07', amanta: 'Bhadrapada, shukla paksha, chaturthi', purnimanta: 'Bhadrapada, shukla paksha, chaturthi' },
  { date: '2026-12-12', amanta: 'Margashirsha, shukla paksha, tritiya', purnimanta: 'Margashirsha, shukla paksha, tritiya' },
  { date: '2026-05-17', amanta: 'Adhik Jyeshtha, shukla paksha, pratipada', purnimanta: 'Adhik Jyeshtha, shukla paksha, pratipada' },
  { date: '2023-07-18', amanta: 'Adhik Shravana, shukla paksha, pratipada', purnimanta: 'Adhik Shravana, shukla paksha, pratipada' },
];

describe('tithi at sunrise, New Delhi', () => {
  it('matches published panchang dates, including a month boundary and a leap month', () => {
    for (const row of PUBLISHED) {
      expect(tithiLabel(tithiOn(row.date, 'amanta')!), `${row.date} amanta`).toBe(row.amanta);
      expect(tithiLabel(tithiOn(row.date, 'purnimanta')!), `${row.date} purnimanta`).toBe(row.purnimanta);
    }
  });

  it('rejects a day that does not exist', () => {
    expect(tithiOn('2025-02-29')).toBeNull();
    expect(tithiOn('not-a-date')).toBeNull();
  });
});

describe('the anniversary of a death', () => {
  it('brings an amavasya back on the next amavasya of that month, in either system', () => {
    expect(tithiAnniversary('2024-11-01', 2025, 'amanta')).toBe('2025-10-21');
    expect(tithiAnniversary('2024-11-01', 2025, 'purnimanta')).toBe('2025-10-21');
    expect(tithiLabel(tithiOn('2025-10-21', 'amanta')!)).toBe('Ashwina, krishna paksha, amavasya');
    expect(tithiLabel(tithiOn('2025-10-21', 'purnimanta')!)).toBe('Kartika, krishna paksha, amavasya');
  });

  it('does not use the next month for a death on the last day of this one', () => {
    const boundary = tithiAnniversary('2024-11-02', 2025, 'amanta');
    expect(boundary).not.toBe('2025-10-21');
    expect(tithiLabel(tithiOn(boundary!, 'amanta')!)).toBe('Kartika, shukla paksha, pratipada');
  });

  it('keeps an adhik death in the extra month when the year has one, and an ordinary death out of it', () => {
    expect(tithiAnniversary('2018-05-16', 2026)).toBe('2026-05-17');
    expect(tithiLabel(tithiOn('2026-05-17')!)).toBe('Adhik Jyeshtha, shukla paksha, pratipada');
    expect(tithiAnniversary('2018-06-15', 2026)).toBe('2026-06-16');
    expect(tithiLabel(tithiOn('2026-06-16')!)).toBe('Jyeshtha, shukla paksha, dvitiya');
  });

  it('has no day when that tithi never reaches sunrise, and does not guess one', () => {
    expect(tithiOn('2018-06-14')).toMatchObject({ month: 'Jyeshtha', paksha: 'shukla', index: 1 });
    expect(tithiAnniversary('2018-06-14', 2026)).toBeNull();
  });
});

describe('choosing barsi or tithi', () => {
  const died: ReminderPerson = {
    id: 'nani',
    name: 'Nani',
    death: { year: 2024, month: 11, day: 1 },
  };

  it('stays on the calendar day unless someone has chosen the tithi', () => {
    const found = remindersUsingAnniversary({ people: [died], unions: [], from: '2025-10-01', to: '2025-11-05' });
    expect(found.map((item) => item.date)).toEqual(['2025-11-01']);
    expect(found[0].tithi).toBeUndefined();
    expect(upcomingReminders({ people: [died], unions: [], from: '2025-10-01', to: '2025-11-05' })).toEqual(found);
  });

  it('uses the lunar day when the family has chosen tithi, and amanta unless told otherwise', () => {
    const found = remindersUsingAnniversary(
      { people: [died], unions: [], from: '2025-10-01', to: '2025-11-05' },
      { basis: 'tithi' },
    );
    expect(found).toMatchObject([{ date: '2025-10-21', years: 1, tithi: 'Ashwina, krishna paksha, amavasya' }]);
    const north = remindersUsingAnniversary(
      { people: [died], unions: [], from: '2025-10-21', to: '2025-10-21' },
      { basis: 'tithi', monthSystem: 'purnimanta' },
    );
    expect(north[0].tithi).toBe('Kartika, krishna paksha, amavasya');
  });

  it('lets one person stay on the calendar day when the family has chosen tithi', () => {
    const found = remindersUsingAnniversary(
      { people: [{ ...died, death: { ...died.death, basis: 'barsi' } }], unions: [], from: '2025-10-01', to: '2025-11-05' },
      { basis: 'tithi' },
    );
    expect(found.map((item) => item.date)).toEqual(['2025-11-01']);
    expect(found[0].tithi).toBeUndefined();
  });

  it('does not replace a tithi the caller already supplied while the family is still on barsi', () => {
    const recorded: ReminderPerson = { ...died, death: { ...died.death, tithi: { month: 'Chaitra', paksha: 'shukla', index: 2 } } };
    const found = remindersUsingAnniversary({
      people: [recorded],
      unions: [],
      from: '2025-03-10',
      to: '2025-03-10',
      tithiDates: [{ tithi: { month: 'Chaitra', paksha: 'shukla', index: 2 }, dates: ['2025-03-10'] }],
    });
    expect(found).toMatchObject([{ date: '2025-03-10', tithi: 'Chaitra, shukla paksha, dvitiya' }]);
  });
});
