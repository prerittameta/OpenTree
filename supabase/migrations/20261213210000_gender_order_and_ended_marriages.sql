-- Open Tree, phase 1: two decisions by the project owner, made after the first
-- migration. docs/database.md records them.
--
--   1. Gender, and which of two siblings is the elder, are visible to anyone who can
--      see a card at all, locked or not, so that relation names (niece, nephew, the
--      elder or younger uncle) stay correct. The year of birth stays as private as before.
--   2. Someone who shares a family space with both partners can see that a marriage
--      ended, but not how. Whether it was a divorce or a separation stays with the two
--      partners and the people both let see their age and blood group. A marriage that
--      ended because a partner died is not private: whoever can see that the person
--      has passed away can see it. A divorced or separated couple still stop being
--      close family to each other; nothing here changes who is close to whom.

-- ---------------------------------------------------------------------------
-- 1. Gender moves from the name and photo to the card itself
-- ---------------------------------------------------------------------------

alter table public.people add column gender public.gender not null default 'o';
update public.people p set gender = i.gender from public.person_identity i where i.person_id = p.id;
alter table public.person_identity drop column gender;

comment on table public.people is 'One row per person in a tree: an id and a gender. Every other detail lives in the person_* tables.';
comment on table public.person_identity is 'Name and photo, and whether the person has passed away.';

-- Gender is read by everyone who can see the card, and changed by whoever may
-- change the name. Nothing else on the card can be changed.
create policy "Change gender when the name is mine to change" on public.people
  for update to authenticated
  using (id = any (array(select private.writable_people('identity'))))
  with check (id = any (array(select private.writable_people('identity'))));

grant update (gender) on public.people to authenticated;

-- Creates a person with their starting details and family memberships.
create or replace function private.new_person(
  p_given text,
  p_surname text,
  p_gender public.gender,
  p_deceased boolean,
  p_birth_year integer,
  p_birth_month integer,
  p_birth_day integer,
  p_families uuid[]
) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if coalesce(btrim(p_given), '') = '' then
    raise exception 'Add a first name to continue.' using errcode = '22023';
  end if;
  if p_birth_year is null and (p_birth_month is not null or p_birth_day is not null) then
    raise exception 'A birthday needs its year here.' using errcode = '22023';
  end if;

  insert into public.people (gender) values (coalesce(p_gender, 'o')) returning id into v_id;

  update public.person_identity i
     set given = btrim(p_given),
         surname = coalesce(btrim(p_surname), ''),
         deceased = coalesce(p_deceased, false)
   where i.person_id = v_id;
  update public.person_personal pp set birth_year = p_birth_year where pp.person_id = v_id;
  update public.person_birthday b
     set birth_month = p_birth_month, birth_day = p_birth_day
   where b.person_id = v_id;

  insert into public.family_members (family_id, person_id)
  select distinct f, v_id from unnest(p_families) as f;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Which sibling is the elder
-- ---------------------------------------------------------------------------

-- For each parent in the caller's tree, the place of each of their children among
-- those children the caller can see: 1 for the eldest, the same number for two born
-- on the same recorded date, and nothing for a child with no year of birth.
--
-- It is worked out from the dates of birth but gives none of them away: only the
-- order. Children the caller cannot see are left out before counting, so a gap in
-- the numbers cannot give away a hidden brother or sister.
create function public.sibling_order() returns table (parent_id uuid, child_id uuid, birth_order integer)
  language sql stable security definer set search_path = ''
as $$
  select l.parent_id,
         l.child_id,
         case when b.born is null then null
              else (dense_rank() over (partition by l.parent_id order by b.born nulls last))::integer
         end
    from public.parent_links l
    left join lateral (
      -- The same number the app sorts by: the date as YYYYMMDD, with 00 for a part that is not known.
      select pp.birth_year * 10000 + coalesce(bd.birth_month, 0) * 100 + coalesce(bd.birth_day, 0) as born
        from public.person_personal pp
        left join public.person_birthday bd on bd.person_id = pp.person_id
       where pp.person_id = l.child_id
    ) b on true
   where l.kind = 'birth'
     and l.child_id = any (array(select private.my_tree()))
     and l.parent_id = any (array(select private.my_tree()));
$$;

-- ---------------------------------------------------------------------------
-- 3. That a marriage ended
-- ---------------------------------------------------------------------------

-- The couples the signed-in account may know of at all. Both must be in the viewer's
-- tree. A couple that ended by divorce or separation is shown to those who may read
-- its details and, now, to anyone in a family space that both partners belong to.
create or replace function private.visible_unions() returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select u.id
    from public.unions u
    left join public.union_details d on d.union_id = u.id
   where u.partner_a = any (array(select private.my_tree()))
     and u.partner_b = any (array(select private.my_tree()))
     and (d.ended_by is null or d.ended_by = 'death'
          or u.id = any (array(select private.visible_union_details()))
          or exists (select 1
                       from public.family_members x
                       join public.family_members y on y.family_id = x.family_id
                      where x.person_id = u.partner_a and y.person_id = u.partner_b
                        and x.family_id = any (array(select private.my_families()))));
$$;

-- The couples the caller may know to have ended, and whether a death ended them.
--   * Ended by divorce or separation: everyone who can see the couple, which is the
--     family space both belong to and those who may read its details. They learn
--     that it ended. Which of the two it was is only in union_details.
--   * Ended by a death: whoever can see that one of the two has passed away, and
--     those who may read the couple's details.
create function public.ended_unions() returns table (union_id uuid, by_death boolean)
  language sql stable security definer set search_path = ''
as $$
  select u.id, d.ended_by = 'death'
    from public.unions u
    join public.union_details d on d.union_id = u.id
   where d.ended_by is not null
     and u.id = any (array(select private.visible_unions()))
     and (d.ended_by <> 'death'
          or u.id = any (array(select private.visible_union_details()))
          or (private.is_deceased(u.partner_a)
              and u.partner_a = any (array(select private.visible_people('identity'))))
          or (private.is_deceased(u.partner_b)
              and u.partner_b = any (array(select private.visible_people('identity')))));
$$;

-- ---------------------------------------------------------------------------
-- 4. Privileges, and no statistics for the new column
-- ---------------------------------------------------------------------------

revoke all on function public.sibling_order(), public.ended_unions() from public, anon, authenticated;
grant execute on function public.sibling_order(), public.ended_unions() to authenticated;

select private.keep_no_statistics();
