-- Open Tree: time and place of birth.
--
-- Two optional details on every profile, kept in person_birthday beside the day and
-- month. The table's rule decides who reads and who changes a row, so these two are read
-- by exactly the people who may read the day and month of birth, at every level, and are
-- changed by exactly the people who may change them. Nothing else about the rules moves.
--
-- Why with the day and month, not with the year (person_personal): the app shows the
-- birthday to the family and the age only to close family. A time of day and a town say
-- nothing about age, and they belong with the day they happened on, which is the part a
-- family shares. Putting them with the year would hide them from the people who already
-- know the day.
--
--   birth_time   a clock time, with no time zone. It is the time on the clock where the
--                person was born, which is what a horoscope asks for; a zone would
--                suggest it can be turned into another place's time, and it cannot
--                without knowing the place and the year. The database checks it is a
--                time of day, and not 24:00. The app writes it as 05:30.
--   birth_place  short text, the same limit of 200 characters as a city.

alter table public.person_birthday
  add column birth_time time(0) without time zone check (birth_time < time '24:00'),
  add column birth_place public.short_text;

comment on table public.person_birthday is 'Birthday: the day and month of birth, and the time and place.';

grant update (birth_time, birth_place) on public.person_birthday to authenticated;

-- Reading is granted column by column: take it back and grant it again, now with the two new columns.
select private.grant_reading('public.person_birthday');

select private.keep_no_statistics();
