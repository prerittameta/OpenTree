# Reminders

This page describes the dates a viewer should be reminded of. The working out is in `src/lib/reminders.ts`. Nothing on screen uses it yet, and nothing is emailed. A later screen and a scheduled email will call the same function, and will pass in only the people and marriages that viewer is allowed to see.

The date is always the viewer's own calendar date. The function does not look at a clock or a time zone. Whoever calls it says which day the window starts and which day it ends.

## What is reminded

- **A birthday**, on the day and month, for someone who has not passed away. When the year of birth is known, the reminder says the age they turn. When the year is hidden, the reminder still comes, without an age. The day they were born counts, at age 0.
- **A wedding anniversary**, for a marriage that has not ended. When the year of the wedding is known, the reminder says how many years it has been. The wedding day itself is not an anniversary. A person with two marriages is reminded of each one that is still current.
- **A death anniversary.** The usual one is the calendar day of the death (barsi). A family, or one person, can instead keep the tithi, the lunar day of the death. That reminder is labelled with it, for example "Chaitra, shukla paksha, dvitiya", or "Adhik Jyeshtha, shukla paksha, pratipada" when the death fell in the extra month. A tithi moves to a different calendar day each year. When the year of the death is known, the reminder says how many years it has been, counted from that calendar year. When the year is hidden, the reminder still comes, without a number. The day of the death itself is not an anniversary. A family is not reminded of both. The calendar day stays the default: choosing the tithi is explicit, on the person or for the whole call.

On one day, birthdays come first, then wedding anniversaries, then death anniversaries. People on the same day are ordered by name.

A relation label is repeated only when the caller already has one, on one line, such as "भाभी / Cousin’s wife". This module does not name relations itself.

## What is not reminded

- A birthday, wedding or death whose day is hidden. A month without a day is not enough, and neither is a year on its own. A tithi the viewer cannot see is left out of the input, and the calendar anniversary is used instead. When a tithi is known but the caller has not supplied a day for it inside the window, there is no death reminder that year, and the calendar anniversary is not added beside it.
- A marriage that has ended, whether by divorce, by separation or by a death. The death anniversary of the person who passed away is separate, and still comes if that date can be seen.
- A couple who were never married. Living together, or having a child together, is not a wedding anniversary.
- A birthday after a person has passed away. If they died before their birthday in that year, that year's birthday is left out, because they did not reach it. If they died on the birthday or after it, that year's birthday stays. If the viewer knows of the death but not the year, no birthday is reminded, because it is not certain they reached it. If only the year of the death is known, birthdays in earlier years stay and that year is left out.
- A birthday, or a wedding anniversary, of more than 120 years. One of exactly 120 stays. A death anniversary is not limited this way: a family may still remember someone who passed away longer ago.
- 29 February in a year that has no such day. That reminder moves to 1 March, which is the next day, and the number of years is counted as usual. In a leap year it stays on 29 February.

A window can cross from December into January. Each date is the calendar day that was asked for. Nothing is shifted because of a time zone.

## Where the tithi dates come from

A tithi is one lunar day: the Moon moving 12 degrees away from the Sun. The civil day takes the tithi current at sunrise. `src/lib/reminders.ts` still does not work that out. It uses whatever calendar days the caller passes in. `src/lib/tithi.ts` is that caller. `remindersUsingAnniversary` runs the same reminder rules, and fills in those days when the tithi has been chosen.

The positions of the Sun and the Moon, and the time of sunrise, come from [astronomy-engine](https://github.com/cosinekitty/astronomy) (Don Cross, MIT). It runs offline. No network.

The lunar month needs a sidereal zodiac. This uses the Lahiri ayanamsa of the Indian national calendar: 23°15' on 21 March 1956 at 0h UT, plus the IAU 1976 general precession in longitude. An amanta month runs from one new moon to the next and is named by the sankranti it contains, Mesha naming Chaitra through to Meena naming Phalguna. A month with no sankranti is adhik, the extra month, and it takes the name of the month that follows. A month with two sankrantis keeps the first name, and the second month is skipped that year.

**Amanta is the default.** The month ends at the new moon. This is the calendar used across much of North India, including Rajasthan. Pass `monthSystem: 'purnimanta'` for the other one, where the month ends at the full moon. The bright fortnight keeps the same month name in both. The dark fortnight is named one month later in the purnimanta calendar, so the same sunrise can be "Shravana, krishna paksha, ashtami" in amanta and "Bhadrapada, krishna paksha, ashtami" in purnimanta. It is still one calendar day. The label changes. The day does not.

Sunrise is worked out for New Delhi unless the caller passes another place. India has no daylight-saving time. The day shifts only when a tithi ends close to sunrise, so another city in India usually agrees.

A death in an adhik month is remembered in the extra month in a year that has one of the same name, and in the ordinary month of that name otherwise. An ordinary death is never moved into the extra month. A tithi that begins after one sunrise and ends before the next has no day that year, so there is no reminder rather than a guessed one.

The choice is not stored yet. Keeping it needs two columns, and that migration is not applied:

```sql
create type public.anniversary_basis as enum ('barsi', 'tithi');
create type public.lunar_month_system as enum ('amanta', 'purnimanta');

alter table public.families
  add column anniversary_basis public.anniversary_basis not null default 'barsi',
  add column lunar_month_system public.lunar_month_system not null default 'amanta';

alter table public.person_identity
  add column anniversary_basis public.anniversary_basis;
```

The family columns are the default for everyone in that family. The person column, when set, overrides the family for that death. Null means "follow the family". Existing rows stay on barsi and amanta.

## Open questions

These are not built. They need a decision before a screen or an email uses them.

- Is 1 March the right stand-in for 29 February, or would the family rather be reminded on 28 February?
- Is 120 years the right place to stop reminding a birthday when nobody has recorded a death?
- How many days ahead should an email look, and what time of day should it be sent, on the viewer's calendar?
- Should both families of a marriage be reminded, or only people who can see the wedding date?
