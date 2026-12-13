-- Open Tree, phase 1: which sibling is the elder becomes a fact of its own.
--
-- The second migration worked the order of a parent's children out from their dates
-- of birth each time it was asked. An independent review showed what that allows:
-- someone who may change one child's date of birth can move it about, ask for the
-- order again, and so find another child's hidden date in about sixteen steps.
--
-- From here on the order is stored. It is set on purpose, by whoever may edit the
-- parent's profile, and nothing recalculates it when a date changes. Reading it is
-- unchanged: anyone who can see the cards can see which sibling is the elder.

-- ---------------------------------------------------------------------------
-- 1. Where the order is kept
-- ---------------------------------------------------------------------------

-- The place of a child among one parent's children: a smaller number is an elder
-- child. The numbers themselves are never shown, because a gap between two of them
-- would give away a brother or sister the viewer cannot see. sibling_order() turns
-- them into 1, 2, 3 among the children the viewer can see.
create table public.sibling_places (
  child_id uuid not null,
  parent_id uuid not null,
  place integer not null,
  primary key (child_id, parent_id),
  foreign key (child_id, parent_id) references public.parent_links (child_id, parent_id) on delete cascade
);
create index sibling_places_parent on public.sibling_places (parent_id);
comment on table public.sibling_places is 'The place of each child among a parent''s children. Read only through sibling_order().';

-- Closed, and it stays closed: no rule opens it and nothing is granted.
alter table public.sibling_places enable row level security;
revoke all on table public.sibling_places from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reading the order
-- ---------------------------------------------------------------------------

-- For each parent in the caller's tree, the place of each of their children among
-- those children the caller can see: 1 for the eldest, and nothing for a child whose
-- place has not been set. Children the caller cannot see are left out before
-- counting, so a gap in the numbers cannot give away a hidden brother or sister.
create or replace function public.sibling_order() returns table (parent_id uuid, child_id uuid, birth_order integer)
  language sql stable security definer set search_path = ''
as $$
  select l.parent_id,
         l.child_id,
         case when s.place is null then null
              else (dense_rank() over (partition by l.parent_id order by s.place nulls last))::integer
         end
    from public.parent_links l
    left join public.sibling_places s on s.child_id = l.child_id and s.parent_id = l.parent_id
   where l.kind = 'birth'
     and l.child_id = any (array(select private.my_tree()))
     and l.parent_id = any (array(select private.my_tree()));
$$;

-- ---------------------------------------------------------------------------
-- 3. Setting the order
-- ---------------------------------------------------------------------------

-- Say in which order a person's children were born, eldest first. The caller must
-- be allowed to edit that person's profile: the parent themselves, or an admin of
-- their family. The list must name each of that person's children the caller can
-- see, once.
--
-- Setting an order tells the caller nothing: they supply it. A child the caller
-- cannot see keeps the place it has.
create function public.set_sibling_order(
  parent_id uuid,
  children uuid[]
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_visible uuid[];
  v_slots integer[];
  v_last integer;
  v_count integer;
begin
  -- The same refusal whether the person does not exist or is not yours to edit.
  if parent_id is null or not coalesce(private.can_edit(parent_id), false) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  -- One change at a time for the children of one parent.
  perform 1 from public.people p where p.id = set_sibling_order.parent_id for update;

  select coalesce(array_agg(l.child_id), '{}') into v_visible
    from public.parent_links l
   where l.parent_id = set_sibling_order.parent_id and l.kind = 'birth' and private.in_my_tree(l.child_id);

  v_count := coalesce(cardinality(children), 0);
  -- The same answer for a child who is not theirs, one the caller cannot see, and one who does not exist.
  if children is null
     or array_position(children, null) is not null
     or v_count <> cardinality(v_visible)
     or not (children <@ v_visible)
     or (select count(distinct c) from unnest(children) as c) <> v_count then
    raise exception 'List each of this person''s children once, eldest first.' using errcode = '22023';
  end if;

  -- The children named take, in the order given, the places they already hold between
  -- them, and new places after everyone else where there are not enough. So a child the
  -- caller cannot see stays where it is.
  select coalesce(array_agg(distinct s.place order by s.place), '{}') into v_slots
    from public.sibling_places s
   where s.parent_id = set_sibling_order.parent_id and s.child_id = any (children);
  select coalesce(max(s.place), 0) into v_last
    from public.sibling_places s where s.parent_id = set_sibling_order.parent_id;

  for i in 1..v_count loop
    insert into public.sibling_places (child_id, parent_id, place)
    values (children[i], set_sibling_order.parent_id,
            case when i <= cardinality(v_slots) then v_slots[i] else v_last + i - cardinality(v_slots) end)
    on conflict on constraint sibling_places_pkey do update set place = excluded.place;
  end loop;
end;
$$;

-- For the project owner only, when a tree is loaded in bulk: place every parent's
-- children by their dates of birth, as the app sorts them. A child with no year of
-- birth gets no place. No signed-in account can call this.
create function private.order_siblings_by_birth() returns void
  language sql security definer set search_path = ''
as $$
  delete from public.sibling_places;
  insert into public.sibling_places (child_id, parent_id, place)
  select l.child_id, l.parent_id,
         (dense_rank() over (
            partition by l.parent_id
            order by pp.birth_year * 10000 + coalesce(bd.birth_month, 0) * 100 + coalesce(bd.birth_day, 0)))::integer
    from public.parent_links l
    join public.person_personal pp on pp.person_id = l.child_id
    left join public.person_birthday bd on bd.person_id = l.child_id
   where l.kind = 'birth' and pp.birth_year is not null;
$$;

-- Whatever is in the tree now keeps the order it has shown so far.
select private.order_siblings_by_birth();

-- ---------------------------------------------------------------------------
-- 4. Privileges, and no statistics for the new table
-- ---------------------------------------------------------------------------

revoke all on function private.order_siblings_by_birth() from public, anon, authenticated;
revoke all on function public.set_sibling_order(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.set_sibling_order(uuid, uuid[]) to authenticated;

select private.keep_no_statistics();
