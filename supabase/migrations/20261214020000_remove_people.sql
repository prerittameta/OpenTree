-- Open Tree, phase 1: removing a person, softly.
--
--   * Whoever added a person, or an admin of one of their families, may remove a person
--     who has no account. The person is hidden from everyone, not deleted, and the same
--     people may bring them back.
--   * A person who has an account can be removed only by themselves, and brings
--     themselves back.
--   * Their children, parents and marriages stay as they were. A child keeps the
--     remaining parent. Nothing is deleted.
--   * A family always keeps an admin who can be seen: the last one cannot be removed.
--
-- Hiding is done where everything else is: a removed person is left out of everyone's
-- tree, and every rule reads from the tree. So no table, no function and no count shows
-- them, and an account that was removed sees nothing until it brings itself back.

-- ---------------------------------------------------------------------------
-- 1. Hidden from everyone
-- ---------------------------------------------------------------------------

-- The person the signed-in account has claimed, or null: also null for an account whose
-- person has been removed, which then acts as an account with no profile.
create or replace function private.viewer() returns uuid
  language sql stable security definer set search_path = ''
as $$
  select c.person_id
    from public.person_claims c
   where c.user_id = auth.uid()
     and not exists (select 1 from public.removed_people r where r.person_id = c.person_id);
$$;

-- Everyone in a person's tree, as in the previous migrations. With p_hide_removed, less the
-- people who have been removed, and a removed person has no tree of their own either; the
-- claim code asks without it, because a removed person is still someone's close relative.
create function private.tree_of_core(p_viewer uuid, p_hide_removed boolean) returns table (person_id uuid, near integer)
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
     -- A removed person is shown to nobody, and sees nobody.
     and (not p_hide_removed
          or not exists (select 1 from public.removed_people r
                          where r.person_id = t.person_id or r.person_id = p_viewer))
   group by t.person_id;
$$;

-- A person's tree as the rules see it: removed people are left out.
create or replace function private.tree_of(p_viewer uuid) returns table (person_id uuid, near integer)
  language sql stable security definer set search_path = ''
as $$
  select c.person_id, c.near from private.tree_of_core(p_viewer, true) c;
$$;

-- Who looks after a family is shown only for people who can be seen.
drop policy "Admins of my own families" on public.family_admins;
create policy "Admins of my own families" on public.family_admins
  for select to authenticated
  using (family_id = any (array(select private.my_families()))
         and person_id = any (array(select private.my_tree())));

-- An account that has claimed someone cannot start another tree, even when that person
-- has been removed.
create or replace function public.start_family(
  family_name text,
  given text,
  surname text default '',
  gender public.gender default 'o',
  family_native_name text default null
) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_family uuid;
  v_person uuid;
begin
  if v_user is null
     or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     or exists (select 1 from public.person_claims c where c.user_id = v_user) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  insert into public.families (name, native_name)
  values (btrim(family_name), nullif(btrim(family_native_name), ''))
  returning id into v_family;

  v_person := private.new_person(given, surname, gender, false, null, null, null, array[v_family]);
  insert into public.family_admins (family_id, person_id) values (v_family, v_person);
  insert into public.person_claims (person_id, user_id) values (v_person, v_user);
  return v_person;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Removing, restoring, and what can be restored
-- ---------------------------------------------------------------------------

-- Remove a person: hide them from everyone. Allowed for:
--   * the person themselves, if they have an account;
--   * whoever added them, or an admin of one of their families, if they have none.
-- The caller must be able to see the person. The same refusal whether the person does not
-- exist, is out of the caller's sight, is already removed, has an account that is not the
-- caller's, or is not the caller's to remove. The one other refusal is for an admin who is
-- the last one of a family the caller belongs to: make someone else an admin first.
-- Nothing else changes: links and couples stay. A claim waiting for the person ends.
create function public.remove_person(person_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
begin
  for v_round in 1..2 loop
    if private.real_user() is null or v_me is null or person_id is null
       or not (person_id = any (array(select private.my_tree())))
       or not (
         person_id = v_me
         or (not exists (select 1 from public.person_claims c where c.person_id = remove_person.person_id)
             and (exists (select 1 from public.claim_holds h
                           where h.person_id = remove_person.person_id and h.added_by = v_me)
                  or exists (select 1 from public.family_admins a
                               join public.family_members m on m.family_id = a.family_id
                              where a.person_id = v_me and m.person_id = remove_person.person_id)))) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    if v_round = 1 then
      perform 1 from public.people p where p.id = remove_person.person_id for update;
    end if;
  end loop;

  -- A family keeps an admin who can be seen. Only the families the caller belongs to are
  -- looked at, so the answer says nothing about families the caller cannot see.
  perform 1 from public.families f
   where f.id in (select a.family_id from public.family_admins a where a.person_id = remove_person.person_id)
     and f.id = any (array(select private.my_families()))
   order by f.id for update;
  if exists (select 1 from public.family_admins a
              where a.person_id = remove_person.person_id
                and a.family_id = any (array(select private.my_families()))
                and not exists (select 1 from public.family_admins b
                                 where b.family_id = a.family_id and b.person_id <> a.person_id
                                   and not exists (select 1 from public.removed_people r where r.person_id = b.person_id))) then
    raise exception 'A family needs an admin. Make someone else an admin first.' using errcode = '22023';
  end if;

  insert into public.removed_people (person_id, removed_by) values (remove_person.person_id, v_me);

  update public.claim_attempts a set state = 'cancelled', ended_at = now()
   where a.person_id = remove_person.person_id and a.state = 'waiting';
  update public.requests q set state = 'withdrawn', answered_at = now()
   where q.state = 'open'
     and q.attempt_id in (select a.id from public.claim_attempts a where a.person_id = remove_person.person_id);
end;
$$;

-- Bring a removed person back. The same people may: the person themselves if they have an
-- account, otherwise whoever added them or an admin of one of their families. A removed
-- person is out of everyone's sight, so this cannot ask whether the caller can see them: it
-- asks whether the caller added them or looks after one of their families. The same refusal
-- for a person who was never removed, who does not exist, or who is not the caller's to restore.
create function public.restore_person(person_id uuid) returns void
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
  delete from public.removed_people r where r.person_id = restore_person.person_id;
end;
$$;

-- The removed people the caller may bring back, with their names: themselves, and those
-- they added or look after. They know these names already.
create function public.my_removed()
  returns table (profile_id uuid, given text, surname text, removed_at timestamptz)
  language sql stable security definer set search_path = ''
as $$
  select r.person_id, i.given::text, i.surname::text, r.removed_at
    from public.removed_people r
    join public.person_identity i on i.person_id = r.person_id
   where private.real_user() is not null
     and (exists (select 1 from public.person_claims c where c.person_id = r.person_id and c.user_id = private.real_user())
          or (private.viewer() is not null
              and not exists (select 1 from public.person_claims c where c.person_id = r.person_id)
              and (exists (select 1 from public.claim_holds h where h.person_id = r.person_id and h.added_by = private.viewer())
                   or exists (select 1 from public.family_admins a
                                join public.family_members m on m.family_id = a.family_id
                               where a.person_id = private.viewer() and m.person_id = r.person_id))))
   order by r.removed_at desc, r.person_id;
$$;

revoke all on function private.tree_of_core(uuid, boolean) from public, anon, authenticated;
revoke all on function public.remove_person(uuid), public.restore_person(uuid), public.my_removed() from public, anon, authenticated;
grant execute on function public.remove_person(uuid), public.restore_person(uuid), public.my_removed() to authenticated;

-- No new tables here, so nothing to grant for reading.
select private.keep_no_statistics();
