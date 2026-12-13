# Reminders

This page describes the dates a viewer should be reminded of. The working out is in `src/lib/reminders.ts`. Nothing on screen uses it yet, and nothing is emailed. A later screen and a scheduled email will call the same function, and will pass in only the people and marriages that viewer is allowed to see.

The date is always the viewer's own calendar date. The function does not look at a clock or a time zone. Whoever calls it says which day the window starts and which day it ends.

## What is reminded

- **A birthday**, on the day and month, for someone who has not passed away. When the year of birth is known, the reminder says the age they turn. When the year is hidden, the reminder still comes, without an age. The day they were born counts, at age 0.
- **A wedding anniversary**, for a marriage that has not ended. When the year of the wedding is known, the reminder says how many years it has been. The wedding day itself is not an anniversary. A person with two marriages is reminded of each one that is still current.
- **A death anniversary** (barsi), on the day and month of the death, starting the following year. When the year is known, the reminder says how many years it has been. When the year is hidden, the reminder still comes, without a number.

On one day, birthdays come first, then wedding anniversaries, then death anniversaries. People on the same day are ordered by name.

A relation label is repeated only when the caller already has one, on one line, such as "भाभी / Cousin’s wife". This module does not name relations itself.

## What is not reminded

- A birthday, wedding or death whose day is hidden. A month without a day is not enough, and neither is a year on its own.
- A marriage that has ended, whether by divorce, by separation or by a death. The death anniversary of the person who passed away is separate, and still comes if that date can be seen.
- A couple who were never married. Living together, or having a child together, is not a wedding anniversary.
- A birthday after a person has passed away. If they died before their birthday in that year, that year's birthday is left out, because they did not reach it. If they died on the birthday or after it, that year's birthday stays. If the viewer knows of the death but not the year, no birthday is reminded, because it is not certain they reached it. If only the year of the death is known, birthdays in earlier years stay and that year is left out.
- A birthday, or a wedding anniversary, of more than 120 years. One of exactly 120 stays. A death anniversary is not limited this way: a family may still remember someone who passed away longer ago.
- 29 February in a year that has no such day. That reminder moves to 1 March, which is the next day, and the number of years is counted as usual. In a leap year it stays on 29 February.

A window can cross from December into January. Each date is the calendar day that was asked for. Nothing is shifted because of a time zone.

## Open questions

These are not built. They need a decision before a screen or an email uses them.

- Should a death anniversary follow the Hindu calendar (the tithi), as shraddh does, instead of or as well as the day and month on the common calendar? This module uses only the common calendar.
- Is 1 March the right stand-in for 29 February, or would the family rather be reminded on 28 February?
- Is 120 years the right place to stop reminding a birthday when nobody has recorded a death?
- How many days ahead should an email look, and what time of day should it be sent, on the viewer's calendar?
- Should both families of a marriage be reminded, or only people who can see the wedding date?
