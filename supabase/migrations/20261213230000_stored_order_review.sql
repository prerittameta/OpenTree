-- Open Tree, phase 1: what the independent review of the stored sibling order found.
--
--   1. set_sibling_order could be made to fail in a way that printed the stored
--      places in the error, and with them how many siblings the caller cannot see.
--   2. The time it took depended on how many children the parent has in all.
--   3. An admin who cannot see all of a parent's children could still reorder the
--      ones they see, which moved them past hidden ones and showed in other people's view.
--   4. A tree loaded in bulk gave two children born on the same date the same place,
--      so knowing one date gave away the other.
--   5. add_relative, from the first migration, refused when a relative the caller
--      cannot see has an account, which told the caller that such a relative exists.

-- ---------------------------------------------------------------------------
-- 1. The order of siblings is set by someone who sees every one of them
-- ---------------------------------------------------------------------------

-- Say in which order a person's children were born, eldest first. Only that person
-- or one of those children may: they are close family to every one of the children,
-- so they see them all, and whether they may do this depends on nothing hidden.
-- An admin who is neither cannot: they may not see every child.
--
-- The list must name each of the children once. Setting an order tells the caller
-- nothing: they supply it.
create or replace function public.set_sibling_order(
  parent_id uuid,
  children uuid[]
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  v_all uuid[];
  v_list uuid[];
begin
  -- The same refusal whether the person does not exist or is not the caller's parent or the caller.
  if v_me is null or parent_id is null
     or not (v_me = parent_id
             or exists (select 1 from public.parent_links l
                         where l.parent_id = set_sibling_order.parent_id and l.child_id = v_me and l.kind = 'birth')) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  -- One change at a time for the children of one parent.
  perform 1 from public.people p where p.id = set_sibling_order.parent_id for update;

  select coalesce(array_agg(l.child_id), '{}') into v_all
    from public.parent_links l
   where l.parent_id = set_sibling_order.parent_id and l.kind = 'birth';

  -- Read the list as a plain list, first to last, whatever shape it was sent in.
  v_list := array(select t.c from unnest(children) with ordinality as t(c, n) order by t.n);

  -- The same answer for a child who is not theirs and one who does not exist.
  if children is null
     or array_position(v_list, null) is not null
     or cardinality(v_list) <> cardinality(v_all)
     or not (v_list <@ v_all)
     or (select count(distinct c) from unnest(v_list) as c) <> cardinality(v_list) then
    raise exception 'List each of this person''s children once, eldest first.' using errcode = '22023';
  end if;

  begin
    delete from public.sibling_places s where s.parent_id = set_sibling_order.parent_id;
    insert into public.sibling_places (child_id, parent_id, place)
    select t.c, set_sibling_order.parent_id, t.n::integer
      from unnest(v_list) with ordinality as t(c, n);
  exception when others then
    -- Whatever went wrong, the answer never carries a stored row.
    raise exception 'List each of this person''s children once, eldest first.' using errcode = '22023';
  end;
end;
$$;

-- For the project owner only, when a tree is loaded in bulk: place every parent's
-- children by their dates of birth, as the app sorts them. Two children with the
-- same recorded date get different places, in no meaningful order, so that a shared
-- place cannot give one date away to someone who knows the other. A child with no
-- year of birth gets no place.
create or replace function private.order_siblings_by_birth() returns void
  language sql security definer set search_path = ''
as $$
  delete from public.sibling_places;
  insert into public.sibling_places (child_id, parent_id, place)
  select l.child_id, l.parent_id,
         (row_number() over (
            partition by l.parent_id
            order by pp.birth_year * 10000 + coalesce(bd.birth_month, 0) * 100 + coalesce(bd.birth_day, 0),
                     l.child_id))::integer
    from public.parent_links l
    join public.person_personal pp on pp.person_id = l.child_id
    left join public.person_birthday bd on bd.person_id = l.child_id
   where l.kind = 'birth' and pp.birth_year is not null;
$$;

-- ---------------------------------------------------------------------------
-- 2. A profile on hold cannot be claimed
-- ---------------------------------------------------------------------------

-- When a relative is added next to someone who has an account and whom the person
-- adding cannot see, refusing would give that someone away. So the addition goes
-- through, and the new profile is put on hold: it cannot be claimed until the
-- people it waits for have agreed. Claiming is what would make an account close
-- family to them. Only the project owner can lift a hold, by removing its row.
create table public.claim_holds (
  person_id uuid not null references public.people (id) on delete cascade,
  waits_for uuid not null references public.people (id) on delete cascade,
  primary key (person_id, waits_for)
);
create index claim_holds_waits_for on public.claim_holds (waits_for);
comment on table public.claim_holds is 'Profiles that may not be claimed until someone with an account has agreed. Not readable from the browser.';

-- Closed, and it stays closed: no rule opens it and nothing is granted.
alter table public.claim_holds enable row level security;
revoke all on table public.claim_holds from public, anon, authenticated;

-- Runs before every claim, whoever makes it.
create or replace function private.lock_claimed_person() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.people p where p.id = new.person_id for update;
  if exists (select 1 from public.claim_holds h where h.person_id = new.person_id) then
    raise exception 'This profile cannot be claimed until its close relatives have agreed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Adding a relative no longer gives away someone the caller cannot see
-- ---------------------------------------------------------------------------

-- As in the first migration, with these changes:
--   * What the caller typed is checked first.
--   * A relative with an account whom the caller can see still means a refusal. One
--     the caller cannot see no longer does: the new profile is put on hold instead.
--   * The caller's tree and the couples they can see are worked out once, not once
--     for each person looked at, so the time taken does not count hidden people.
create or replace function public.add_relative(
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
  married boolean default true
) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_families uuid[];
  v_parents uuid[];
  v_touched uuid[];
  v_locked uuid[] := '{}';
  v_wanted uuid[];
  v_holders uuid[];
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
    -- What the caller typed is checked before anyone else is looked at, so that a
    -- request that could never succeed says nothing about the people around.
    if coalesce(btrim(given), '') = '' then
      raise exception 'Add a first name to continue.' using errcode = '22023';
    end if;
    if birth_year is null and (birth_month is not null or birth_day is not null) then
      raise exception 'A birthday needs its year here.' using errcode = '22023';
    end if;

    select coalesce(array_agg(l.parent_id), '{}') into v_parents
      from public.parent_links l where l.child_id = base_id and l.kind = 'birth';
    v_touched := array[base_id];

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
      end if;
      -- The children the parents already have gain a brother or sister.
      v_touched := v_touched || array(
        select l.child_id from public.parent_links l
         where l.kind = 'birth' and l.parent_id in (base_id, other_parent_id));
    elsif kind = 'sibling' then
      -- A parent outside the caller's tree is not given away: it is as if there were none.
      if not exists (select 1 from unnest(v_parents) as t(id) where t.id in (select private.my_tree())) then
        raise exception 'Add a parent first, then siblings can be added.' using errcode = '22023';
      end if;
      v_touched := v_touched || v_parents || array(
        select l.child_id from public.parent_links l
         where l.kind = 'birth' and l.parent_id = any (v_parents));
    elsif kind = 'parent' then
      v_touched := v_touched || v_parents;
    end if;

    -- Everyone else who gains a close relative, and whom the caller can see, must be
    -- without an account.
    if exists (select 1 from public.person_claims c
                where c.person_id = any (v_touched) and c.user_id is distinct from auth.uid()
                  and c.person_id in (select private.my_tree())) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    -- Someone with an account whom the caller cannot see must not be given away by a
    -- refusal. The new profile is put on hold for them instead, further down.
    v_holders := array(
      select c.person_id from public.person_claims c
       where c.person_id = any (v_touched) and c.user_id is distinct from auth.uid()
         and c.person_id not in (select private.my_tree()));
    if kind = 'parent' and cardinality(v_parents) >= 2 then
      raise exception 'A person can have at most two parents by birth.' using errcode = '22023';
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
  if cardinality(v_wanted) > 0 and cardinality(v_families) = 0 then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  v_new := private.new_person(given, surname, gender, deceased, birth_year, birth_month, birth_day, v_families);

  insert into public.claim_holds (person_id, waits_for)
  select v_new, h from unnest(v_holders) as h;

  if kind = 'child' then
    insert into public.parent_links (child_id, parent_id) values (v_new, base_id);
    if other_parent_id is not null then
      insert into public.parent_links (child_id, parent_id) values (v_new, other_parent_id);
    end if;
  elsif kind = 'sibling' then
    insert into public.parent_links (child_id, parent_id)
    select v_new, p from unnest(v_parents) as p;
  elsif kind = 'partner' then
    -- The new couple comes after the ones the caller can see this person already has.
    select count(*) into v_earlier
      from public.unions u
     where base_id in (u.partner_a, u.partner_b) and u.id in (select private.visible_unions());
    insert into public.unions (partner_a, partner_b)
    values (least(base_id, v_new), greatest(base_id, v_new))
    returning id into v_union;
    update public.union_details d
       set kind = case when coalesce(married, true) then 'married' else 'partners' end::public.union_kind,
           partner_a_order = case when base_id < v_new then v_earlier + 1 else 1 end,
           partner_b_order = case when base_id < v_new then 1 else v_earlier + 1 end
     where d.union_id = v_union;
  else
    insert into public.parent_links (child_id, parent_id) values (base_id, v_new);
  end if;

  return v_new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. No statistics for the new table
-- ---------------------------------------------------------------------------

select private.keep_no_statistics();
