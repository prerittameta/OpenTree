-- Open Tree, phase 1: family admins can hand the role on and step down.
--
--   * An admin of a family can make another member of it an admin.
--   * An admin can step down, unless they are the last one: a family always keeps an admin.
--   * Nobody can take the role from someone else, and nobody changes the list directly.
--
-- Being an admin opens nothing to read. What a person may see follows only from how near
-- they stand to someone and the levels that person chose, and neither depends on the
-- admin list. What an admin gains is the right to edit the profiles of their family,
-- and only the groups of details they can already see.

-- Make another member of a family an admin. The caller must be an admin of that family.
-- The new admin must be a member of it, must have an account (a profile with none would
-- hand the role to whoever claims it later), and must be in the caller's tree, which
-- every member of a family they belong to is. The same refusal for all of these, and for a
-- family or a person that does not exist. Making someone an admin twice changes nothing.
create function public.make_admin(family_id uuid, person_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
begin
  if private.real_user() is null or v_me is null or family_id is null or person_id is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  -- One change at a time for one family, so that stepping down and handing over cannot cross.
  perform 1 from public.families f where f.id = make_admin.family_id for update;
  if not exists (select 1 from public.family_admins a where a.family_id = make_admin.family_id and a.person_id = v_me)
     or not exists (select 1 from public.family_members m where m.family_id = make_admin.family_id and m.person_id = make_admin.person_id)
     or not exists (select 1 from public.person_claims c where c.person_id = make_admin.person_id)
     or not (make_admin.person_id = any (array(select private.my_tree()))) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  insert into public.family_admins (family_id, person_id)
  values (make_admin.family_id, make_admin.person_id)
  on conflict do nothing;
end;
$$;

-- Stop being an admin of a family. Refused for the last admin: make someone else an
-- admin first. The same refusal for a family the caller does not look after as for one
-- that does not exist.
create function public.step_down(family_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
begin
  if private.real_user() is null or v_me is null or family_id is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  perform 1 from public.families f where f.id = step_down.family_id for update;
  if not exists (select 1 from public.family_admins a where a.family_id = step_down.family_id and a.person_id = v_me) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  -- A removed admin does not count: nobody can see them.
  if (select count(*) from public.family_admins a
       where a.family_id = step_down.family_id
         and not exists (select 1 from public.removed_people r where r.person_id = a.person_id)) < 2 then
    raise exception 'A family needs an admin. Make someone else an admin first.' using errcode = '22023';
  end if;
  delete from public.family_admins a where a.family_id = step_down.family_id and a.person_id = v_me;
end;
$$;

revoke all on function public.make_admin(uuid, uuid), public.step_down(uuid) from public, anon, authenticated;
grant execute on function public.make_admin(uuid, uuid), public.step_down(uuid) to authenticated;

-- No new tables here, so nothing to grant for reading; the call below is for any column.
select private.keep_no_statistics();
