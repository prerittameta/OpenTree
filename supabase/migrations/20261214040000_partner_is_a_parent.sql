-- Open Tree: adding a partner can also make them a parent, and removed people stop counting as parents.
--
--   1. Adding a partner records only the couple. A person whose child has one parent by
--      birth can now name that child as the new partner's child too (parent_of). Each one
--      named must be the person's own child with exactly one parent by birth, and the new
--      links go through the same hold / ask path as any other relative: a child with an
--      account is refused by add_relative and asked by ask_to_add_relative.
--   2. "At most two parents by birth" counted people who had been removed. A removed person
--      no longer counts, in add_relative and in the rule on parent_links itself.
--   3. restore_person refuses when bringing someone back would give a child three parents
--      by birth, so the rule above cannot be got round by restoring.

-- ---------------------------------------------------------------------------
-- 1. Removed people do not count as parents
-- ---------------------------------------------------------------------------

create or replace function private.limit_parents() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind <> 'birth' then
    return new;
  end if;
  -- Lock the child so two parents added at once cannot both slip through.
  perform 1 from public.people p where p.id = new.child_id for update;
  -- A removed person is not counted, whether they are the new parent or one of the others.
  if private.is_removed(new.parent_id) then
    return new;
  end if;
  if (select count(*) from public.parent_links l
       where l.child_id = new.child_id and l.kind = 'birth' and l.parent_id <> new.parent_id
         and not private.is_removed(l.parent_id)) >= 2 then
    raise exception 'A person can have at most two parents by birth.' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Bring a removed person back, unless that would give a child three parents by birth.
-- Otherwise as before.
create or replace function public.restore_person(person_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.real_user();
  v_me uuid := private.viewer();
  v_ok boolean;
begin
  if v_user is null or person_id is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  perform 1 from public.people p where p.id = restore_person.person_id for update;
  v_ok := exists (select 1 from public.removed_people r where r.person_id = restore_person.person_id)
          and (exists (select 1 from public.person_claims c
                        where c.person_id = restore_person.person_id and c.user_id = v_user)
               or (v_me is not null
                   and not exists (select 1 from public.person_claims c where c.person_id = restore_person.person_id)
                   and (exists (select 1 from public.claim_holds h
                                 where h.person_id = restore_person.person_id and h.added_by = v_me)
                        or exists (select 1 from public.family_admins a
                                     join public.family_members m on m.family_id = a.family_id
                                    where a.person_id = v_me and m.person_id = restore_person.person_id))));
  if not coalesce(v_ok, false) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  -- Only for someone the caller may bring back, so this says nothing to anyone else.
  perform 1 from public.people p
   where p.id in (select l.child_id from public.parent_links l
                   where l.parent_id = restore_person.person_id and l.kind = 'birth')
   order by p.id for update;
  if exists (select 1 from public.parent_links l
              where l.parent_id = restore_person.person_id and l.kind = 'birth'
                and (select count(*) from public.parent_links m
                      where m.child_id = l.child_id and m.kind = 'birth' and m.parent_id <> restore_person.person_id
                        and not private.is_removed(m.parent_id)) >= 2) then
    raise exception 'Bringing this person back would give someone three parents by birth.' using errcode = '22023';
  end if;

  delete from public.removed_people r where r.person_id = restore_person.person_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Adding a relative, with parent_of for a partner
-- ---------------------------------------------------------------------------

drop function public.add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean);
drop function public.ask_to_add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean);
drop function private.add_relative_core(boolean, uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean);

-- As in the previous migration, with:
--   * parent_of, for a partner: children of base_id who have no other parent by birth (a
--     removed one does not count). The new partner becomes their parent by birth as well.
--     Every one must be base_id's own child, in the caller's tree, with exactly one parent;
--     otherwise the whole call is refused in one plain message, so it says nothing about
--     children the caller cannot see. A child with an account is a person who gains a close
--     relative, as with any other relative: refused by add_relative, asked by
--     ask_to_add_relative, and the new profile waits for them either way.
--   * the limit of two parents by birth does not count people who were removed.
create function private.add_relative_core(
  p_ask boolean,
  base_id uuid,
  kind text,
  given text,
  surname text,
  gender public.gender,
  other_parent_id uuid,
  deceased boolean,
  birth_year integer,
  birth_month integer,
  birth_day integer,
  married boolean,
  parent_of uuid[]
) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_families uuid[];
  v_parents uuid[];
  v_touched uuid[];
  v_seen uuid[];
  v_locked uuid[] := '{}';
  v_wanted uuid[];
  v_holders uuid[];
  v_asked uuid[];
  v_kids uuid[];
  v_tree uuid[];
  v_links jsonb := '[]'::jsonb;
  v_new uuid;
  v_union uuid;
  v_earlier integer;
begin
  -- Everything is checked, the people involved are locked, and then everything is
  -- checked again, until the people involved stop changing. So nothing can change
  -- between the last check and the write.
  loop
    -- The same refusal whether the person does not exist or is not yours to act for.
    if base_id is null or not coalesce(private.acts_for(base_id), false) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    if kind is null or kind not in ('parent', 'partner', 'sibling', 'child') then
      raise exception 'Choose parent, partner, sibling or child.' using errcode = '22023';
    end if;
    if other_parent_id is not null and kind <> 'child' then
      raise exception 'Another parent can only be named for a child.' using errcode = '22023';
    end if;
    -- The children, if any, are read as a plain list of distinct people.
    v_kids := '{}';
    if parent_of is not null and cardinality(parent_of) > 0 then
      if kind <> 'partner' then
        raise exception 'Children can only be named when adding a partner.' using errcode = '22023';
      end if;
      if cardinality(parent_of) > 200 or exists (select 1 from unnest(parent_of) as t(id) where t.id is null) then
        raise exception 'These children cannot be given another parent here.' using errcode = '22023';
      end if;
      v_kids := array(select distinct t.id from unnest(parent_of) as t(id) order by t.id);
    end if;
    -- What the caller typed is checked before anyone else is looked at, so that a
    -- request that could never succeed says nothing about the people around.
    if coalesce(btrim(given), '') = '' then
      raise exception 'Add a first name to continue.' using errcode = '22023';
    end if;
    if char_length(given) > 200 or char_length(surname) > 200 then
      raise exception 'That name is too long.' using errcode = '22023';
    end if;
    if birth_year is null and (birth_month is not null or birth_day is not null) then
      raise exception 'A birthday needs its year here.' using errcode = '22023';
    end if;
    if birth_year not between 1 and 9999
       or birth_month not between 1 and 12
       or birth_day not between 1 and 31
       or (birth_day is not null and birth_month is null) then
      raise exception 'Write the date of birth as a year, or a year, month and day.' using errcode = '22023';
    end if;

    select coalesce(array_agg(l.parent_id), '{}') into v_parents
      from public.parent_links l where l.child_id = base_id and l.kind = 'birth';
    -- v_touched: everyone who gains a close relative. v_seen: those of them for whom
    -- the caller can see why, because every person on the way is in the caller's tree.
    v_touched := array[base_id];
    v_seen := array[base_id];

    if kind = 'child' then
      if other_parent_id is not null then
        -- The other parent must be someone in your tree who is, or was, this person's
        -- partner, or already has a child with them that you can see. The answer is the
        -- same for someone who does not exist. Without this, naming any two people as
        -- parents of one child would make them close family.
        if other_parent_id = base_id
           or not private.in_my_tree(other_parent_id)
           or not (
             exists (select 1 from public.unions u
                      where u.partner_a = least(base_id, other_parent_id)
                        and u.partner_b = greatest(base_id, other_parent_id)
                        and u.id in (select private.visible_unions()))
             or exists (select 1 from public.parent_links x
                          join public.parent_links y on y.child_id = x.child_id
                         where x.parent_id = base_id and x.kind = 'birth'
                           and y.parent_id = other_parent_id and y.kind = 'birth'
                           and x.child_id in (select private.my_tree()))
           ) then
          raise exception 'The other parent must be a partner of this person.' using errcode = '22023';
        end if;
        v_touched := v_touched || other_parent_id;
        v_seen := v_seen || other_parent_id;
      end if;
      -- The children the parents already have gain a brother or sister.
      v_touched := v_touched || array(
        select l.child_id from public.parent_links l
         where l.kind = 'birth' and l.parent_id in (base_id, other_parent_id));
      v_seen := v_seen || array(
        select l.child_id from public.parent_links l
         where l.kind = 'birth' and l.parent_id in (base_id, other_parent_id)
           and l.child_id in (select private.my_tree()));
    elsif kind = 'sibling' then
      -- A parent outside the caller's tree is not given away: it is as if there were none.
      if not exists (select 1 from unnest(v_parents) as t(id) where t.id in (select private.my_tree())) then
        raise exception 'Add a parent first, then siblings can be added.' using errcode = '22023';
      end if;
      v_touched := v_touched || v_parents || array(
        select l.child_id from public.parent_links l
         where l.kind = 'birth' and l.parent_id = any (v_parents));
      -- A child of a parent the caller cannot see is not counted as seen, even when the
      -- caller can see the child: refusing because of them would give that parent away.
      v_seen := v_seen
        || array(select t.id from unnest(v_parents) as t(id) where t.id in (select private.my_tree()))
        || array(
             select l.child_id from public.parent_links l
              where l.kind = 'birth' and l.parent_id = any (v_parents)
                and l.parent_id in (select private.my_tree())
                and l.child_id in (select private.my_tree()));
    elsif kind = 'parent' then
      v_touched := v_touched || v_parents;
      v_seen := v_seen || array(select t.id from unnest(v_parents) as t(id) where t.id in (select private.my_tree()));
    elsif kind = 'partner' and cardinality(v_kids) > 0 then
      -- Each child must be the person's own, be in the caller's tree, and have no other
      -- parent by birth. A parent who was removed does not count, but one the caller cannot
      -- see does, as it does when a third parent is added. One message for every reason.
      v_tree := array(select private.my_tree());
      if exists (
        select 1 from unnest(v_kids) as k(id)
         where not (k.id = any (v_tree))
            or not exists (select 1 from public.parent_links l
                            where l.child_id = k.id and l.parent_id = base_id and l.kind = 'birth')
            or (select count(*) from public.parent_links l
                 where l.child_id = k.id and l.kind = 'birth' and not private.is_removed(l.parent_id)) <> 1
      ) then
        raise exception 'These children cannot be given another parent here.' using errcode = '22023';
      end if;
      -- Each child gains a close relative, and so does a parent of theirs who was removed.
      v_touched := v_touched || v_kids || array(
        select l.parent_id from public.parent_links l where l.kind = 'birth' and l.child_id = any (v_kids));
      v_seen := v_seen || v_kids;
    end if;

    -- Everyone else who gains a close relative has an account or not. Those the caller
    -- can see, with an account, are a reason to refuse, or to ask.
    v_asked := array(
      select c.person_id from public.person_claims c
       where c.person_id = any (v_seen) and c.user_id is distinct from auth.uid());
    if cardinality(v_asked) > 0 and not p_ask then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    -- All of them, seen or not, are put on hold for: the new profile waits for each
    -- until they agree.
    v_holders := array(
      select c.person_id from public.person_claims c
       where c.person_id = any (v_touched) and c.user_id is distinct from auth.uid());
    if kind = 'parent'
       and (select count(*) from unnest(v_parents) as t(id) where not private.is_removed(t.id)) >= 2 then
      raise exception 'A person can have at most two parents by birth.' using errcode = '22023';
    end if;
    if p_ask and cardinality(v_asked) = 0 then
      raise exception 'Nobody needs to be asked here. Add them directly.' using errcode = '22023';
    end if;

    exit when v_touched <@ v_locked;
    perform 1 from public.people p where p.id = any (v_touched) order by p.id for update;
    v_locked := v_locked || v_touched;
  end loop;

  -- The families of the people the new person belongs with, as far as the caller is
  -- in them too: nobody places a profile in a family they have no part in, and
  -- nobody leaves one outside every family where no one could see or edit it.
  select coalesce(array_agg(distinct m.family_id), '{}') into v_wanted
    from public.family_members m
   where m.person_id = base_id or (kind = 'child' and m.person_id = other_parent_id);
  select coalesce(array_agg(f), '{}') into v_families
    from unnest(v_wanted) as f where f in (select private.my_families());
  -- Adding a relative of oneself always works; one's own families are no secret.
  if cardinality(v_families) = 0 and base_id is distinct from private.viewer() then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  v_new := private.new_person(given, surname, gender, deceased, birth_year, birth_month, birth_day, v_families);

  insert into public.claim_holds (person_id, waits_for, added_by) values (v_new, v_holders, private.viewer());

  if kind = 'child' then
    insert into public.parent_links (child_id, parent_id) values (v_new, base_id);
    v_links := jsonb_build_array(jsonb_build_array(v_new, base_id));
    if other_parent_id is not null then
      insert into public.parent_links (child_id, parent_id) values (v_new, other_parent_id);
      v_links := v_links || jsonb_build_array(jsonb_build_array(v_new, other_parent_id));
    end if;
  elsif kind = 'sibling' then
    insert into public.parent_links (child_id, parent_id)
    select v_new, p from unnest(v_parents) as p;
    select coalesce(jsonb_agg(jsonb_build_array(v_new, p)), '[]'::jsonb) into v_links from unnest(v_parents) as p;
  elsif kind = 'partner' then
    -- The new couple comes after the ones the caller can see this person already has.
    select count(*) into v_earlier
      from public.unions u
     where base_id in (u.partner_a, u.partner_b) and u.id in (select private.visible_unions());
    insert into public.unions (partner_a, partner_b)
    values (least(base_id, v_new), greatest(base_id, v_new))
    returning id into v_union;
    -- The partner is also the parent, by birth, of the children named.
    insert into public.parent_links (child_id, parent_id)
    select k, v_new from unnest(v_kids) as k;
    v_links := coalesce((select jsonb_agg(jsonb_build_array(k, v_new)) from unnest(v_kids) as k), '[]'::jsonb);
    update public.union_details d
       set kind = case when coalesce(married, true) then 'married' else 'partners' end::public.union_kind,
           partner_a_order = case when base_id < v_new then v_earlier + 1 else 1 end,
           partner_b_order = case when base_id < v_new then 1 else v_earlier + 1 end
     where d.union_id = v_union;
  else
    insert into public.parent_links (child_id, parent_id) values (base_id, v_new);
    v_links := jsonb_build_array(jsonb_build_array(base_id, v_new));
  end if;

  -- One request for each person the profile waits for. Only those the caller asked
  -- on purpose are the caller's to see; the others are not, so that the caller learns
  -- nothing about people outside their tree.
  insert into public.requests (kind, asked_person, about_person, sent_by, payload)
  select case when h = any (v_asked) then 'relative' else 'hold' end,
         h, v_new, private.viewer(),
         case when h = any (v_asked) then jsonb_build_object('links', v_links, 'union', v_union) end
    from unnest(v_holders) as h;

  return v_new;
end;
$$;

create function public.add_relative(
  base_id uuid,
  kind text,
  given text,
  surname text default '',
  gender public.gender default 'o',
  other_parent_id uuid default null,
  deceased boolean default false,
  birth_year integer default null,
  birth_month integer default null,
  birth_day integer default null,
  married boolean default true,
  parent_of uuid[] default null
) returns uuid
  language sql security definer set search_path = ''
as $$
  select private.add_relative_core(false, base_id, kind, given, surname, gender, other_parent_id, deceased, birth_year, birth_month, birth_day, married, parent_of);
$$;

-- The same as add_relative, for when a person the caller can see has an account and
-- add_relative refuses for that reason: see 20261214000000_invitations_and_requests.sql.
-- parent_of is read the same way.
create function public.ask_to_add_relative(
  base_id uuid,
  kind text,
  given text,
  surname text default '',
  gender public.gender default 'o',
  other_parent_id uuid default null,
  deceased boolean default false,
  birth_year integer default null,
  birth_month integer default null,
  birth_day integer default null,
  married boolean default true,
  parent_of uuid[] default null
) returns uuid
  language sql security definer set search_path = ''
as $$
  select private.add_relative_core(true, base_id, kind, given, surname, gender, other_parent_id, deceased, birth_year, birth_month, birth_day, married, parent_of);
$$;

-- ---------------------------------------------------------------------------
-- 3. Privileges
-- ---------------------------------------------------------------------------

revoke all on function
  private.add_relative_core(boolean, uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean, uuid[]),
  private.limit_parents()
from public, anon, authenticated;

revoke all on function
  public.add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean, uuid[]),
  public.ask_to_add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean, uuid[]),
  public.restore_person(uuid)
from public, anon, authenticated;

grant execute on function
  public.add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean, uuid[]),
  public.ask_to_add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean, uuid[]),
  public.restore_person(uuid)
to authenticated;

-- No new tables or columns here, so nothing to grant for reading.
select private.keep_no_statistics();
