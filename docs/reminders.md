# Reminders

This page describes the dates a viewer should be reminded of. The working out is in `src/lib/reminders.ts`. Nothing on screen uses it yet, and nothing is emailed. A later screen and a scheduled email will call the same function, and will pass in only the people and marriages that viewer is allowed to see.

The date is always the viewer's own calendar date. The function does not look at a clock or a time zone. Whoever calls it says which day the window starts and which day it ends.

## What is reminded

- **A birthday**, on the day and month, for someone who has not passed away. When the year of birth is known, the reminder says the age they turn. When the year is hidden, the reminder still comes, without an age. The day they were born counts, at age 0.
- **A wedding anniversary**, for a marriage that has not ended. When the year of the wedding is known, the reminder says how many years it has been. The wedding day itself is not an anniversary. A person with two marriages is reminded of each one that is still current.
- **A death anniversary.** When the viewer can see the tithi, the lunar day of the death, the reminder falls on that tithi and is labelled with it, for example "Chaitra, shukla paksha, dvitiya". A tithi moves to a different calendar day each year. This module does not work out which day: whoever calls it also passes the calendar dates on which that tithi falls in the window, and the reminder uses those. When the year of the death is known, the reminder says how many years it has been, counted from that calendar year. When the year is hidden, the reminder still comes, without a number. The day of the death itself is not an anniversary. When no tithi is known, the reminder stays on the day and month of the death (barsi), as before, starting the following year. A family is not reminded of both.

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

A tithi is one lunar day: the Moon moving 12 degrees away from the Sun. Which calendar day that happens on changes every year, and it takes an ephemeris to say so. `src/lib/reminders.ts` does not carry that table. The job that sends the emails should work the days out and pass them in.

For that job, use [astronomy-engine](https://github.com/cosinekitty/astronomy) (the `astronomy-engine` package). It is a well-known astronomy library, it runs offline in ordinary JavaScript with no extra install and no network, and its licence is MIT. The elongation of the Moon from the Sun is enough to name the tithi and the paksha. The job still has to decide which lunar month it is, because families differ on whether the month ends at the new moon or the full moon. That choice is not made here. The package is not a dependency of this project yet.

## Open questions

These are not built. They need a decision before a screen or an email uses them.

- Is 1 March the right stand-in for 29 February, or would the family rather be reminded on 28 February?
- Is 120 years the right place to stop reminding a birthday when nobody has recorded a death?
- How many days ahead should an email look, and what time of day should it be sent, on the viewer's calendar?
- Should both families of a marriage be reminded, or only people who can see the wedding date?
