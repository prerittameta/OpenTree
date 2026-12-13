-- Open Tree, phase 1: what the independent reviews of the stored sibling order found.
--
--   1. set_sibling_order could be made to fail in a way that printed the stored
--      places in the error, and with them how many siblings the caller cannot see.
--   2. The time it took depended on how many children the parent has in all.
--   3. An admin who cannot see all of a parent's children could still reorder the
--      ones they see, which moved them past hidden ones and showed in other people's view.
--   4. A tree loaded in bulk gave two children born on the same date the same place,
--      so knowing one date gave away the other.
--   5. add_relative, from the first migration, refused when a relative the caller
--      cannot see has an account, or belongs to a family the caller cannot see,
--      which told the caller that such a relative or family exists.
--   6. add_step_parent, also from the first migration, refused when the step-parent
--      descends from the child through someone the caller cannot see.
--   7. Every table could be asked for Postgres's own bookkeeping columns, which
--      show which rows a recent change locked and how many rows a table holds.

-- ---------------------------------------------------------------------------
-- 1. The order of siblings is set by someone who sees every one of them
-- ---------------------------------------------------------------------------

-- Say in which order a person's children were born, eldest first. Only that person
-- or one of those children may: they are close family to every one of the children,
-- so they see them all, and whether they may do this depends on nothing hidden.
-- An admin who is neither cannot: they may not see every child.
--
-- The list must name each of the children the caller can see, once. That is all of
-- them, except a profile on hold that is waiting for the caller's own agreement
-- (section 2), which the caller is not shown and which keeps the place it has.
-- The children named share out the places they already hold between them.
-- Setting an order tells the caller nothing: they supply it.
create or replace function public.set_sibling_order(
  parent_id uuid,
  children uuid[]
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  v_mine uuid[];
  v_list uuid[];
  v_slots integer[];
  v_last integer;
begin
  -- The same refusal whether the person does not exist or is not the caller's parent or the caller.
  if v_me is null or parent_id is null
     or not (v_me = parent_id
             or exists (select 1 from public.parent_links l
                         where l.parent_id = set_sibling_order.parent_id and l.child_id = v_me and l.kind = 'birth')) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  -- Read the list as a plain list, first to last, whatever shape it was sent in.
  -- A list longer than any family is turned away before anything is locked.
  if children is null or cardinality(children) > 1000 then
    raise exception 'List each of this person''s children once, eldest first.' using errcode = '22023';
  end if;
  v_list := array(select t.c from unnest(children) with ordinality as t(c, n) order by t.n);

  -- One change at a time for the children of one parent.
  perform 1 from public.people p where p.id = set_sibling_order.parent_id for update;

  select coalesce(array_agg(l.child_id), '{}') into v_mine
    from public.parent_links l
   where l.parent_id = set_sibling_order.parent_id and l.kind = 'birth'
     and l.child_id in (select private.my_tree());

  -- The same answer for a child who is not theirs and one who does not exist.
  if array_position(v_list, null) is not null
     or cardinality(v_list) <> cardinality(v_mine)
     or not (v_list <@ v_mine)
     or (select count(distinct c) from unnest(v_list) as c) <> cardinality(v_list) then
    raise exception 'List each of this person''s children once, eldest first.' using errcode = '22023';
  end if;

  -- The children named take, in the order given, the places they already hold between
  -- them, and new places after everyone else where there are not enough. So a child
  -- the caller is not shown stays where it is, and no two children share a place.
  v_slots := array(
    select distinct s.place from public.sibling_places s
     where s.parent_id = set_sibling_order.parent_id and s.child_id = any (v_list)
     order by 1);
  select coalesce(max(s.place), 0) into v_last
    from public.sibling_places s where s.parent_id = set_sibling_order.parent_id;

  begin
    delete from public.sibling_places s
     where s.parent_id = set_sibling_order.parent_id and s.child_id = any (v_list);
    insert into public.sibling_places (child_id, parent_id, place)
    select t.c, set_sibling_order.parent_id,
           case when t.n <= cardinality(v_slots) then v_slots[t.n::integer]
                else v_last + (t.n - cardinality(v_slots))::integer end
      from unnest(v_list) with ordinality as t(c, n);
  exception
    when foreign_key_violation or unique_violation or not_null_violation or check_violation then
      -- An error about a row never carries the row back to the caller.
      raise exception 'List each of this person''s children once, eldest first.' using errcode = '22023';
  end;
end;
$$;

-- For each parent in the caller's tree, the place of each of their children among
-- those children the caller can see: 1 for the eldest, and nothing for a child whose
-- place has not been set. No two children share a number, so an equal place can never
-- stand for an equal date of birth. Children the caller cannot see are left out before
-- counting, so a gap in the numbers cannot give away a hidden brother or sister.
create or replace function public.sibling_order() returns table (parent_id uuid, child_id uuid, birth_order integer)
  language sql stable security definer set search_path = ''
as $$
  select l.parent_id,
         l.child_id,
         case when s.place is null then null
              else (row_number() over (partition by l.parent_id order by s.place nulls last, l.child_id))::integer
         end
    from public.parent_links l
    left join public.sibling_places s on s.child_id = l.child_id and s.parent_id = l.parent_id
   where l.kind = 'birth'
     and l.child_id = any (array(select private.my_tree()))
     and l.parent_id = any (array(select private.my_tree()));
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

-- Places stored before this migration may be shared by two children with the same
-- date. Give every child its own, keeping any order set by hand.
update public.sibling_places s
   set place = r.fresh
  from (select p.child_id, p.parent_id,
               (row_number() over (partition by p.parent_id order by p.place, p.child_id))::integer as fresh
          from public.sibling_places p) r
 where r.child_id = s.child_id and r.parent_id = s.parent_id and r.fresh <> s.place;

-- ---------------------------------------------------------------------------
-- 2. A profile on hold cannot be claimed, and is not shown to those it waits for
-- ---------------------------------------------------------------------------

-- When a relative is added next to someone who has an account and whom the person
-- adding cannot see, refusing would give that someone away. So the addition goes
-- through, and the new profile is put on hold for them:
--   * it cannot be claimed until they have agreed, since claiming is what would
--     make an account close family to them;
--   * until then it is not in their tree at all, so nobody can put a relative, or
--     words of their own choosing, in front of someone who was never asked.
-- Only the project owner can lift a hold, by emptying its list.
--
-- Every relative added gets one row here, with an empty list when it waits for
-- nobody, so that adding one writes the same whether or not a hold is needed.
create table public.claim_holds (
  person_id uuid primary key references public.people (id) on delete cascade,
  waits_for uuid[] not null default '{}'
);
comment on table public.claim_holds is 'For each relative added: the people with accounts whose agreement is needed before the profile can be claimed. Not readable from the browser.';

-- Closed, and it stays closed: no rule opens it and nothing is granted.
alter table public.claim_holds enable row level security;
revoke all on table public.claim_holds from public, anon, authenticated;

-- Runs before every claim, whoever makes it.
create or replace function private.lock_claimed_person() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.people p where p.id = new.person_id for update;
  if exists (select 1 from public.claim_holds h
              where h.person_id = new.person_id and cardinality(h.waits_for) > 0) then
    raise exception 'This profile cannot be claimed until its close relatives have agreed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Acting for someone needs them to be in the caller's tree, so that a profile on
-- hold cannot be acted for by the people it is waiting for.
create or replace function private.acts_for(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select s.me is not null and p_person is not null and (
           s.me = p_person
           or (p_person in (select private.my_tree())
               and not exists (select 1 from public.person_claims c where c.person_id = p_person)
               and private.can_edit(p_person)))
    from (select private.viewer() as me) s;
$$;

-- Everyone in a person's tree, as in the first migration, less the profiles on hold
-- that are waiting for that person's agreement.
create or replace function private.tree_of(p_viewer uuid) returns table (person_id uuid, near integer)
  language sql stable security definer set search_path = ''
as $$
  select t.person_id, min(t.near)
    from (
      select p.id as person_id, 0 as near from public.people p where p.id = p_viewer
      -- Close: parents and children.
      union all
      select l.parent_id, 1 from public.parent_links l where l.child_id = p_viewer and l.kind = 'birth'
      union all
      select l.child_id, 1 from public.parent_links l where l.parent_id = p_viewer and l.kind = 'birth'
      -- Close: the other half of a couple who are together, or were until one of them died.
      union all
      select u.partner_b, 1
        from public.unions u left join public.union_details d on d.union_id = u.id
       where u.partner_a = p_viewer and (d.ended_by is null or d.ended_by = 'death')
      union all
      select u.partner_a, 1
        from public.unions u left join public.union_details d on d.union_id = u.id
       where u.partner_b = p_viewer and (d.ended_by is null or d.ended_by = 'death')
      -- Close: two parents of the same child are a couple even with nothing else
      -- recorded, unless it is recorded that they have parted.
      union all
      select y.parent_id, 1
        from public.parent_links x
        join public.parent_links y on y.child_id = x.child_id
       where x.parent_id = p_viewer and x.kind = 'birth'
         and y.parent_id <> p_viewer and y.kind = 'birth'
         and not private.apart(p_viewer, y.parent_id)
      -- Close: siblings share at least one parent.
      union all
      select y.child_id, 1
        from public.parent_links x
        join public.parent_links y on y.parent_id = x.parent_id
       where x.child_id = p_viewer and x.kind = 'birth'
         and y.child_id <> p_viewer and y.kind = 'birth'
      -- Family: everyone in a family space the viewer belongs to.
      union all
      select y.person_id, 2
        from public.family_members x
        join public.family_members y on y.family_id = x.family_id
       where x.person_id = p_viewer
      -- Linked: everyone in a family linked to one of the viewer's.
      union all
      select y.person_id, 3
        from public.family_members x
        join public.family_links k on k.family_a = x.family_id or k.family_b = x.family_id
        join public.family_members y
          on y.family_id = case when k.family_a = x.family_id then k.family_b else k.family_a end
       where x.person_id = p_viewer
    ) t
   where exists (select 1 from public.people p where p.id = p_viewer)
     -- A profile on hold is not shown to the people whose agreement it is waiting for.
     and not exists (select 1 from public.claim_holds h
                      where h.person_id = t.person_id and p_viewer = any (h.waits_for))
   group by t.person_id;
$$;

-- ---------------------------------------------------------------------------
-- 3. Adding a relative no longer gives away someone the caller cannot see
-- ---------------------------------------------------------------------------

-- As in the first migration, with these changes:
--   * What the caller typed is checked in full before anyone else is looked at.
--   * A relative with an account still means a refusal when the caller can see them
--     and can see why they would gain a relative. Otherwise it no longer does: the
--     new profile is put on hold for them instead.
--   * Someone adding a relative of another person is refused whenever the new
--     profile would end up in no family the caller belongs to, whether that other
--     person is in a family the caller cannot see or in none at all.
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
  v_seen uuid[];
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
    end if;

    -- Everyone else who gains a close relative for a reason the caller can see must be
    -- without an account.
    if exists (select 1 from public.person_claims c
                where c.person_id = any (v_seen) and c.user_id is distinct from auth.uid()) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    -- Anyone else with an account must not be given away by a refusal. The new
    -- profile is put on hold for them instead, further down.
    v_holders := array(
      select c.person_id from public.person_claims c
       where c.person_id = any (v_touched) and c.user_id is distinct from auth.uid());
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
  -- Adding a relative of oneself always works; one's own families are no secret.
  if cardinality(v_families) = 0 and base_id is distinct from private.viewer() then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  v_new := private.new_person(given, surname, gender, deceased, birth_year, birth_month, birth_day, v_families);

  insert into public.claim_holds (person_id, waits_for) values (v_new, v_holders);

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
-- 4. A step-parent circle is looked for only among people the caller can see
-- ---------------------------------------------------------------------------

-- As in the first migration, except for the search for a circle. It used to follow
-- every parent link, so a refusal could say that the step-parent descends from the
-- child through someone outside the caller's tree. It now follows only links
-- between people the caller can see. A circle that runs through someone the caller
-- cannot see is therefore possible, and whatever reads the tree must not loop on it.
create or replace function public.add_step_parent(
  child_id uuid,
  step_parent_id uuid
) returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  for v_round in 1..2 loop
    if child_id is null or step_parent_id is null or child_id = step_parent_id
       or not coalesce(private.acts_for(child_id), false)
       or not coalesce(private.acts_for(step_parent_id), false)
       -- Not twice.
       or exists (select 1 from public.parent_links l
                   where l.child_id = add_step_parent.child_id and l.parent_id = add_step_parent.step_parent_id)
       -- And not in a circle: the step-parent may not be the child's own child, grandchild and so on.
       or exists (
         with recursive seen (id) as (
           select t from private.my_tree() as t
         ), below (id) as (
           select l.child_id from public.parent_links l
            where l.parent_id = add_step_parent.child_id and l.child_id in (select s.id from seen s)
           union
           select l.child_id from public.parent_links l join below b on l.parent_id = b.id
            where l.child_id in (select s.id from seen s)
         )
         select 1 from below b where b.id = add_step_parent.step_parent_id) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    if v_round = 1 then
      -- One at a time, so two requests cannot close a circle between them.
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('open_tree.add_step_parent'));
      perform 1 from public.people p
        where p.id in (add_step_parent.child_id, add_step_parent.step_parent_id) order by p.id for update;
    end if;
  end loop;
  insert into public.parent_links (child_id, parent_id, kind)
  values (add_step_parent.child_id, add_step_parent.step_parent_id, 'step');
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Reading is granted column by column
-- ---------------------------------------------------------------------------
-- Every Postgres table carries a few columns of its own bookkeeping: which change
-- last wrote or locked a row, and where the row sits in the table. A role allowed to
-- read a whole table may read those too. They are not covered by the rules: a
-- signed-in account could see that a card it can read was locked by someone else's
-- change, and so learn of relatives, couples and holds it is not shown, and could
-- count the rows of a table from where its own new row landed.
--
-- So no table is readable as a whole any more. Each ordinary column is granted by
-- name, which leaves the bookkeeping columns out. "select *" still works.
--
-- A later migration that adds a table or a column must grant reading the same way:
-- "select private.grant_reading('public.some_table')". The tests fail if one forgets.
create function private.grant_reading(p_table regclass) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_columns text;
begin
  select string_agg(format('%I', a.attname), ', ' order by a.attnum) into v_columns
    from pg_catalog.pg_attribute a
   where a.attrelid = p_table and a.attnum > 0 and not a.attisdropped;
  execute format('revoke select on table %s from authenticated', p_table);
  execute format('grant select (%s) on table %s to authenticated', v_columns, p_table);
end;
$$;
revoke all on function private.grant_reading(regclass) from public, anon, authenticated;

-- Every table a signed-in account can read today.
do $$
declare
  v_tables oid[];
  v_table oid;
begin
  select coalesce(array_agg(c.oid), '{}') into v_tables
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and pg_catalog.has_table_privilege('authenticated', c.oid, 'select');
  foreach v_table in array v_tables loop
    perform private.grant_reading(v_table::regclass);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. No statistics for the new table
-- ---------------------------------------------------------------------------

select private.keep_no_statistics();
