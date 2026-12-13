import { describe, expect, it } from 'vitest';
import { tithiLabel, upcomingReminders, type Reminder, type ReminderPerson, type ReminderUnion, type RemindersInput, type Tithi } from './reminders';

function ask(partial: Partial<RemindersInput> & Pick<RemindersInput, 'from' | 'to'>): Reminder[] {
  return upcomingReminders({ people: [], unions: [], ...partial });
}

const meera: ReminderPerson = {
  id: 'meera',
  name: 'Meera',
  birthday: { year: 1990, month: 8, day: 15 },
  relation: 'बहन / Sister',
};

describe('birthdays', () => {
  it('gives the age when the year is known', () => {
    const [one] = ask({ people: [meera], from: '2026-08-01', to: '2026-08-31' });
    expect(one).toEqual({
      date: '2026-08-15',
      kind: 'birthday',
      people: [{ id: 'meera', name: 'Meera', relation: 'बहन / Sister' }],
      years: 36,
    });
  });

  it('reminds without an age when the year is hidden', () => {
    const [one] = ask({
      people: [{ ...meera, birthday: { month: 8, day: 15 } }],
      from: '2026-08-15',
      to: '2026-08-15',
    });
    expect(one.years).toBeUndefined();
    expect(one.date).toBe('2026-08-15');
  });

  it('gives nothing when the day or the month is hidden', () => {
    expect(ask({ people: [{ ...meera, birthday: { year: 1990, month: 8 } }], from: '2026-01-01', to: '2026-12-31' })).toEqual([]);
    expect(ask({ people: [{ ...meera, birthday: { year: 1990, day: 15 } }], from: '2026-01-01', to: '2026-12-31' })).toEqual([]);
    expect(ask({ people: [{ ...meera, birthday: { year: 1990 } }], from: '2026-01-01', to: '2026-12-31' })).toEqual([]);
  });

  it('includes the first and last day of the window, and a birthday at age 0', () => {
    const baby: ReminderPerson = { id: 'baby', name: 'Aarav', birthday: { year: 2026, month: 1, day: 1 } };
    expect(ask({ people: [baby], from: '2026-01-01', to: '2026-01-01' })).toMatchObject([{ date: '2026-01-01', years: 0 }]);
    expect(ask({ people: [meera], from: '2026-08-15', to: '2026-08-15' })).toHaveLength(1);
    expect(ask({ people: [meera], from: '2026-08-16', to: '2026-08-20' })).toEqual([]);
  });

  it('lists both birthdays when the window covers more than a year', () => {
    const dates = ask({ people: [meera], from: '2026-08-01', to: '2027-08-31' }).map((item) => item.date);
    expect(dates).toEqual(['2026-08-15', '2027-08-15']);
  });
});

describe('29 February', () => {
  const leapling: ReminderPerson = { id: 'leap', name: 'Kabir', birthday: { year: 2000, month: 2, day: 29 } };

  it('keeps 29 February in a leap year', () => {
    expect(ask({ people: [leapling], from: '2028-02-01', to: '2028-03-02' })).toMatchObject([
      { date: '2028-02-29', years: 28 },
    ]);
  });

  it('moves it to 1 March in a year that has no 29 February', () => {
    expect(ask({ people: [leapling], from: '2026-02-28', to: '2026-02-28' })).toEqual([]);
    expect(ask({ people: [leapling], from: '2026-02-28', to: '2026-03-01' })).toMatchObject([
      { date: '2026-03-01', years: 26 },
    ]);
  });

  it('does the same for a wedding and a death anniversary', () => {
    const union: ReminderUnion = {
      id: 'u',
      kind: 'marriage',
      partners: ['leap', 'meera'],
      start: { year: 2016, month: 2, day: 29 },
    };
    const died: ReminderPerson = { id: 'nani', name: 'Nani', death: { year: 2016, month: 2, day: 29 } };
    const groom: ReminderPerson = { id: 'leap', name: 'Kabir' };
    const found = ask({
      people: [groom, meera, died],
      unions: [union],
      from: '2027-03-01',
      to: '2027-03-01',
    });
    expect(found.map((item) => item.kind).sort()).toEqual(['death', 'wedding']);
    expect(found.every((item) => item.date === '2027-03-01')).toBe(true);
  });
});

describe('year boundaries and the viewer’s calendar', () => {
  it('crosses 31 December without shifting the day', () => {
    const people: ReminderPerson[] = [
      { id: 'a', name: 'Anil', birthday: { year: 1980, month: 12, day: 31 } },
      { id: 'b', name: 'Bina', birthday: { year: 1981, month: 1, day: 1 } },
    ];
    const found = ask({ people, from: '2026-12-31', to: '2027-01-01' });
    expect(found.map((item) => [item.date, item.people[0].name, item.years])).toEqual([
      ['2026-12-31', 'Anil', 46],
      ['2027-01-01', 'Bina', 46],
    ]);
  });

  it('uses the date strings as given, so a time zone cannot move the day', () => {
    const found = ask({
      people: [{ id: 'a', name: 'Anil', birthday: { month: 1, day: 1 } }],
      from: '2026-01-01',
      to: '2026-01-01',
    });
    expect(found).toMatchObject([{ date: '2026-01-01' }]);
  });

  it('returns nothing for a window that ends before it starts, or a date that is not real', () => {
    expect(ask({ people: [meera], from: '2026-08-20', to: '2026-08-01' })).toEqual([]);
    expect(ask({ people: [meera], from: '2026-02-31', to: '2026-03-01' })).toEqual([]);
    expect(ask({ people: [{ ...meera, birthday: { year: 1990, month: 4, day: 31 } }], from: '2026-01-01', to: '2026-12-31' })).toEqual([]);
  });
});

describe('age over 120', () => {
  it('leaves out a birthday that would be over 120, and keeps one of exactly 120', () => {
    const elder: ReminderPerson = { id: 'e', name: 'Elder', birthday: { year: 1900, month: 5, day: 1 } };
    expect(ask({ people: [elder], from: '2020-05-01', to: '2020-05-01' })).toMatchObject([{ years: 120 }]);
    expect(ask({ people: [elder], from: '2021-05-01', to: '2021-05-01' })).toEqual([]);
  });

  it('still reminds a birthday with no year, and still reminds a death anniversary past 120 years', () => {
    const ancestor: ReminderPerson = {
      id: 'anc',
      name: 'Ancestor',
      birthday: { month: 5, day: 1 },
      death: { year: 1900, month: 6, day: 2 },
    };
    const found = ask({ people: [ancestor], from: '2026-05-01', to: '2026-06-02' });
    expect(found.map((item) => item.kind)).toEqual(['death']);
    expect(found[0].years).toBe(126);
  });

  it('leaves out a wedding anniversary of more than 120 years', () => {
    const union: ReminderUnion = {
      id: 'old',
      kind: 'marriage',
      partners: ['a', 'b'],
      start: { year: 1900, month: 1, day: 2 },
    };
    const people: ReminderPerson[] = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ];
    expect(ask({ people, unions: [union], from: '2020-01-02', to: '2020-01-02' })).toMatchObject([{ years: 120 }]);
    expect(ask({ people, unions: [union], from: '2021-01-02', to: '2021-01-02' })).toEqual([]);
  });
});

describe('a death and the birthday in the same year', () => {
  const base: ReminderPerson = {
    id: 'ram',
    name: 'Ram',
    birthday: { year: 1950, month: 6, day: 15 },
    relation: 'दादा / Grandfather',
  };

  it('has no birthday once the death is before it, and starts the death anniversary the next year', () => {
    const person: ReminderPerson = { ...base, death: { year: 2020, month: 3, day: 1 } };
    const yearOfDeath = ask({ people: [person], from: '2020-01-01', to: '2020-12-31' });
    expect(yearOfDeath).toEqual([]);
    const next = ask({ people: [person], from: '2021-01-01', to: '2021-12-31' });
    expect(next).toEqual([
      {
        date: '2021-03-01',
        kind: 'death',
        people: [{ id: 'ram', name: 'Ram', relation: 'दादा / Grandfather' }],
        years: 1,
      },
    ]);
  });

  it('keeps the birthday when the death is later that year, and not on the day of the death itself', () => {
    const person: ReminderPerson = { ...base, death: { year: 2020, month: 11, day: 2 } };
    const found = ask({ people: [person], from: '2020-01-01', to: '2020-12-31' });
    expect(found).toMatchObject([{ date: '2020-06-15', kind: 'birthday', years: 70 }]);
    expect(ask({ people: [person], from: '2019-06-15', to: '2019-06-15' })).toMatchObject([{ kind: 'birthday', years: 69 }]);
  });

  it('keeps the birthday when the death is on the same day', () => {
    const person: ReminderPerson = { ...base, death: { year: 2020, month: 6, day: 15 } };
    expect(ask({ people: [person], from: '2020-06-15', to: '2020-06-15' })).toMatchObject([
      { kind: 'birthday', years: 70 },
    ]);
    expect(ask({ people: [person], from: '2021-06-15', to: '2021-06-15' })).toMatchObject([
      { kind: 'death', years: 1 },
    ]);
  });

  it('drops later birthdays when the death year is known but the day is not', () => {
    const person: ReminderPerson = { ...base, death: { year: 2020 } };
    expect(ask({ people: [person], from: '2019-06-15', to: '2020-06-15' })).toMatchObject([
      { date: '2019-06-15', kind: 'birthday' },
    ]);
  });

  it('drops birthdays when the viewer knows of the death but not its year', () => {
    const person: ReminderPerson = { ...base, death: { month: 3, day: 1 } };
    const found = ask({ people: [person], from: '2026-01-01', to: '2026-12-31' });
    expect(found.every((item) => item.kind === 'death')).toBe(true);
    expect(found[0].years).toBeUndefined();
  });
});

describe('marriages', () => {
  const wife: ReminderPerson = { id: 'w', name: 'Meera', relation: 'भाभी / Cousin’s wife' };
  const husband: ReminderPerson = { id: 'h', name: 'Arjun', relation: 'चचेरा भाई / Cousin' };

  function marriage(extra: Partial<ReminderUnion> = {}): ReminderUnion {
    return { id: 'm1', kind: 'marriage', partners: ['h', 'w'], start: { year: 2010, month: 2, day: 10 }, ...extra };
  }

  it('counts the years of a current marriage and keeps both relation labels', () => {
    const [one] = ask({ people: [wife, husband], unions: [marriage()], from: '2026-02-10', to: '2026-02-10' });
    expect(one).toEqual({
      date: '2026-02-10',
      kind: 'wedding',
      people: [
        { id: 'h', name: 'Arjun', relation: 'चचेरा भाई / Cousin' },
        { id: 'w', name: 'Meera', relation: 'भाभी / Cousin’s wife' },
      ],
      years: 16,
      unionId: 'm1',
    });
  });

  it('does not count the wedding day itself as an anniversary', () => {
    expect(ask({ people: [wife, husband], unions: [marriage()], from: '2010-02-10', to: '2010-02-10' })).toEqual([]);
  });

  it('reminds without a number of years when the year is hidden, and not at all when the day is hidden', () => {
    const hiddenYear = ask({
      people: [wife, husband],
      unions: [marriage({ start: { month: 2, day: 10 } })],
      from: '2026-02-10',
      to: '2026-02-10',
    });
    expect(hiddenYear[0].years).toBeUndefined();
    expect(
      ask({
        people: [wife, husband],
        unions: [marriage({ start: { year: 2010, month: 2 } })],
        from: '2026-01-01',
        to: '2026-12-31',
      }),
    ).toEqual([]);
  });

  it('gives an ended marriage no anniversary, including one that ended in a death', () => {
    expect(ask({ people: [wife, husband], unions: [marriage({ ended: true })], from: '2026-01-01', to: '2026-12-31' })).toEqual([]);
  });

  it('gives a partnership no wedding anniversary', () => {
    expect(
      ask({
        people: [wife, husband],
        unions: [marriage({ kind: 'partnership' })],
        from: '2026-01-01',
        to: '2026-12-31',
      }),
    ).toEqual([]);
  });

  it('reminds each current marriage when a person has two', () => {
    const secondWife: ReminderPerson = { id: 's', name: 'Sita' };
    const unions: ReminderUnion[] = [
      marriage({ id: 'ended', ended: true, start: { year: 2000, month: 1, day: 5 } }),
      marriage({ id: 'now', partners: ['h', 's'], start: { year: 2015, month: 4, day: 4 } }),
    ];
    const found = ask({ people: [wife, husband, secondWife], unions, from: '2026-01-01', to: '2026-12-31' });
    expect(found).toMatchObject([{ date: '2026-04-04', kind: 'wedding', unionId: 'now', years: 11 }]);
  });

  it('reminds two current marriages separately', () => {
    const other: ReminderPerson = { id: 'o', name: 'Other' };
    const unions: ReminderUnion[] = [
      marriage({ id: 'one', start: { year: 2010, month: 3, day: 1 } }),
      marriage({ id: 'two', partners: ['h', 'o'], start: { year: 2012, month: 3, day: 1 } }),
    ];
    const found = ask({ people: [wife, husband, other], unions, from: '2026-03-01', to: '2026-03-01' });
    expect(found.map((item) => item.unionId)).toEqual(['one', 'two']);
    expect(found.map((item) => item.years)).toEqual([16, 14]);
  });

  it('skips a marriage whose partner is not in the list', () => {
    expect(ask({ people: [husband], unions: [marriage()], from: '2026-02-10', to: '2026-02-10' })).toEqual([]);
  });
});

describe('a death anniversary on its tithi', () => {
  const chaitra: Tithi = { month: 'Chaitra', paksha: 'shukla', index: 2 };
  const nani: ReminderPerson = {
    id: 'nani',
    name: 'Nani',
    relation: 'नानी / Grandmother',
    death: { year: 2016, month: 2, day: 29, tithi: chaitra },
  };

  it('reminds on the supplied dates, including across a year boundary, and names the tithi', () => {
    const found = ask({
      people: [nani],
      from: '2026-12-01',
      to: '2027-01-31',
      tithiDates: [{ tithi: { month: ' chaitra ', paksha: 'shukla', index: 2 }, dates: ['2026-12-20', '2027-01-18', '2027-02-16'] }],
    });
    expect(tithiLabel(chaitra)).toBe('Chaitra, shukla paksha, dvitiya');
    expect(found).toEqual([
      {
        date: '2026-12-20',
        kind: 'death',
        people: [{ id: 'nani', name: 'Nani', relation: 'नानी / Grandmother' }],
        years: 10,
        tithi: 'Chaitra, shukla paksha, dvitiya',
      },
      {
        date: '2027-01-18',
        kind: 'death',
        people: [{ id: 'nani', name: 'Nani', relation: 'नानी / Grandmother' }],
        years: 11,
        tithi: 'Chaitra, shukla paksha, dvitiya',
      },
    ]);
  });

  it('does not also remind on the calendar anniversary when a tithi is known', () => {
    const found = ask({
      people: [nani],
      from: '2026-02-01',
      to: '2026-03-10',
      tithiDates: [{ tithi: chaitra, dates: ['2026-03-10'] }],
    });
    expect(found.map((item) => item.date)).toEqual(['2026-03-10']);
    expect(found[0].tithi).toBe('Chaitra, shukla paksha, dvitiya');
  });

  it('keeps the calendar anniversary when no tithi was recorded', () => {
    const found = ask({
      people: [{ ...nani, death: { year: 2016, month: 2, day: 29 } }],
      from: '2026-03-01',
      to: '2026-03-01',
      tithiDates: [{ tithi: chaitra, dates: ['2026-03-10'] }],
    });
    expect(found).toMatchObject([{ date: '2026-03-01', kind: 'death', years: 10 }]);
    expect(found[0].tithi).toBeUndefined();
  });

  it('treats a hidden tithi as absent, so the calendar day is used', () => {
    const found = ask({
      people: [{ ...nani, death: { year: 2016, month: 2, day: 29 } }],
      from: '2027-03-01',
      to: '2027-03-01',
    });
    expect(found).toMatchObject([{ date: '2027-03-01', years: 11 }]);
    expect(found[0].tithi).toBeUndefined();
  });

  it('leaves 29 February on 1 March when there is no tithi', () => {
    const found = ask({
      people: [{ id: 'leap', name: 'Kabir', death: { year: 2016, month: 2, day: 29 } }],
      from: '2026-03-01',
      to: '2026-03-01',
    });
    expect(found).toMatchObject([{ date: '2026-03-01', kind: 'death', years: 10 }]);
  });

  it('omits the number of years when the year of the death is hidden', () => {
    const found = ask({
      people: [{ ...nani, death: { month: 2, day: 29, tithi: chaitra } }],
      from: '2026-12-20',
      to: '2026-12-20',
      tithiDates: [{ tithi: chaitra, dates: ['2026-12-20'] }],
    });
    expect(found).toHaveLength(1);
    expect(found[0].years).toBeUndefined();
    expect(found[0].tithi).toBe('Chaitra, shukla paksha, dvitiya');
  });
});

describe('order', () => {
  it('sorts by day, then birthday, wedding, death, then by name', () => {
    const people: ReminderPerson[] = [
      { id: 'z', name: 'Zara', death: { year: 2000, month: 5, day: 1 } },
      { id: 'a', name: 'Asha', birthday: { month: 5, day: 1 } },
      { id: 'b', name: 'Bina', birthday: { month: 5, day: 1 } },
      { id: 'm', name: 'Mohan', birthday: { month: 4, day: 2 } },
    ];
    const unions: ReminderUnion[] = [
      { id: 'u', kind: 'marriage', partners: ['a', 'm'], start: { year: 2001, month: 5, day: 1 } },
    ];
    const found = ask({ people, unions, from: '2026-04-01', to: '2026-05-02' });
    expect(found.map((item) => [item.date, item.kind, item.people.map((person) => person.name).join(' & ')])).toEqual([
      ['2026-04-02', 'birthday', 'Mohan'],
      ['2026-05-01', 'birthday', 'Asha'],
      ['2026-05-01', 'birthday', 'Bina'],
      ['2026-05-01', 'wedding', 'Asha & Mohan'],
      ['2026-05-01', 'death', 'Zara'],
    ]);
  });
});
