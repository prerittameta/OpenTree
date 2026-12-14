-- Open Tree, home slice 2: the changes thread and "Last change".
--
--   * A new closed table, tree_events, remembers THAT something changed, never what. It holds
--     references only: a family, a person who is the subject, a person who is the actor, the
--     group of details that changed, a couple, a time. No value, no name, no text of any kind.
--   * Rows are written by triggers, and only when a signed-in profile acts. A script the project
--     owner runs, with no account behind it, writes nothing. A person who has not claimed a
--     profile yet writes nothing either.
--   * Changing who may see a group of details is not logged.
--   * Nothing is filled in for the past: a tree reads "No changes recorded yet" until the first
--     new edit.
--   * The only way to read the table is my_activity(). It answers per viewer, from the same
--     rules as everything else, at the moment of asking:
--       - the subject is in the viewer's tree (so a removed person's events are out of sight
--         until they are brought back, and a profile on hold is out of sight of those it waits for);
--       - the family of the event is one of the viewer's own;
--       - for a change to details, the viewer may read that group of that person now;
--       - for a change to a couple, the viewer may read the couple's details now.
--     "Last change" is simply the newest row my_activity() hands back. It is worked out for each
--     viewer and is not stored anywhere, least of all as a column of a family.
--   * The actor is named only where the viewer may read the actor's name.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

create type public.activity_kind as enum (
  'person_added',
  'details_changed',
  'couple_changed',
  'admin_made',
  'admin_stepped_down',
  'person_removed',
  'person_restored'
);

-- One row per family the event belongs to: the families the subject was in when it happened
-- (for a couple, the families of either partner; for an admin, the family looked after).
create table public.tree_events (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  kind public.activity_kind not null,
  subject_id uuid not null references public.people (id) on delete cascade,
  -- The signed-in profile that acted. Null only if that profile was later deleted.
  actor_id uuid references public.people (id) on delete set null,
  -- Only for a change to details: which group, never what it held.
  field_group public.field_group,
  -- Only for a change to a couple. The subject is then the first of the two partners.
  union_id uuid references public.unions (id) on delete cascade,
  at timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  check ((kind = 'details_changed') = (field_group is not null)),
  check ((kind = 'couple_changed') = (union_id is not null))
);
create index tree_events_family on public.tree_events (family_id, at desc);
create index tree_events_subject on public.tree_events (subject_id);
create index tree_events_actor on public.tree_events (actor_id);
create index tree_events_union on public.tree_events (union_id) where union_id is not null;
comment on table public.tree_events is 'That something changed, with who, where and when, and never what. Not readable from the browser: my_activity() answers for it.';

-- Closed, and it stays closed: no rule opens it and nothing is granted.
alter table public.tree_events enable row level security;
revoke all on table public.tree_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Writing: triggers, out of reach of the browser
-- ---------------------------------------------------------------------------

-- The profile the signed-in account has claimed, or null: also for an account with no profile
-- yet and a script with no account. It asks the same question as private.viewer(), so whatever
-- a token may change, it is logged as that profile, even a token from before the account stopped
-- being a guest. Unlike private.viewer() it still answers for a person who was removed, who
-- brings themselves back.
create function private.acting_person() returns uuid
  language sql stable security definer set search_path = ''
as $$
  select c.person_id from public.person_claims c where c.user_id = auth.uid();
$$;

-- Writes one row for each of the given families, if a signed-in profile is acting.
create function private.log_event(
  p_kind public.activity_kind,
  p_subject uuid,
  p_families uuid[],
  p_group public.field_group default null,
  p_union uuid default null
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.acting_person();
  -- Whole milliseconds, which is what a browser can send back as the page cursor without losing a digit.
  v_at timestamptz := date_trunc('milliseconds', clock_timestamp());
begin
  if v_actor is null or p_subject is null then
    return;
  end if;
  insert into public.tree_events (family_id, kind, subject_id, actor_id, field_group, union_id, at)
  select f, p_kind, p_subject, v_actor, p_group, p_union, v_at
    from unnest(coalesce(p_families, '{}')) as t(f)
   -- A family being deleted takes its admins with it: there is nothing left to point at.
   where exists (select 1 from public.families x where x.id = t.f);
end;
$$;

-- A group of a person's details changed. Called only for a row whose values really differ.
-- A person who has just been added has no family yet while their first details are written,
-- so those writes are not logged: the person being added is.
create function private.log_details_change() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform private.log_event(
    'details_changed', new.person_id,
    array(select m.family_id from public.family_members m where m.person_id = new.person_id),
    tg_argv[0]::public.field_group);
  return null;
end;
$$;

create trigger person_identity_log after update on public.person_identity
  for each row when (old.* is distinct from new.*) execute function private.log_details_change('identity');
create trigger person_about_log after update on public.person_about
  for each row when (old.* is distinct from new.*) execute function private.log_details_change('about');
create trigger person_heritage_log after update on public.person_heritage
  for each row when (old.* is distinct from new.*) execute function private.log_details_change('heritage');
create trigger person_birthday_log after update on public.person_birthday
  for each row when (old.* is distinct from new.*) execute function private.log_details_change('birthday');
create trigger person_personal_log after update on public.person_personal
  for each row when (old.* is distinct from new.*) execute function private.log_details_change('personal');
create trigger person_contact_log after update on public.person_contact
  for each row when (old.* is distinct from new.*) execute function private.log_details_change('contact');

-- Gender is kept on the person's own row and is shown with the name, so a change to it is a
-- change to name and photo.
create function private.log_gender_change() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform private.log_event(
    'details_changed', new.id,
    array(select m.family_id from public.family_members m where m.person_id = new.id),
    'identity');
  return null;
end;
$$;

create trigger people_log_gender after update of gender on public.people
  for each row when (old.gender is distinct from new.gender) execute function private.log_gender_change();

-- A person was put into a family: for a new relative, that is the moment they are added.
create function private.log_person_added() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform private.log_event('person_added', new.person_id, array[new.family_id]);
  return null;
end;
$$;

create trigger family_members_log after insert on public.family_members
  for each row execute function private.log_person_added();

-- The families of either partner of a couple.
create function private.couple_families(p_a uuid, p_b uuid) returns uuid[]
  language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(distinct m.family_id), '{}') from public.family_members m where m.person_id in (p_a, p_b);
$$;

-- A couple was recorded.
create function private.log_couple_formed() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform private.log_event('couple_changed', new.partner_a, private.couple_families(new.partner_a, new.partner_b), null, new.id);
  return null;
end;
$$;

create trigger unions_log after insert on public.unions
  for each row execute function private.log_couple_formed();

-- What is known about a couple changed. A couple recorded in the same transaction by the same
-- profile has just been logged, so it is not logged twice.
create function private.log_couple_changed() returns trigger
  language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := private.acting_person();
  u public.unions;
begin
  if v_actor is null then
    return null;
  end if;
  if exists (select 1 from public.tree_events e
              where e.kind = 'couple_changed' and e.union_id = new.union_id
                and e.actor_id = v_actor and e.at >= date_trunc('milliseconds', now())) then
    return null;
  end if;
  select * into u from public.unions x where x.id = new.union_id;
  if found then
    perform private.log_event('couple_changed', u.partner_a, private.couple_families(u.partner_a, u.partner_b), null, u.id);
  end if;
  return null;
end;
$$;

create trigger union_details_log after update on public.union_details
  for each row when (old.* is distinct from new.*) execute function private.log_couple_changed();

-- A family admin was made, or stepped down. The role dropped when someone claims a profile, and
-- the role given to the first member of a new family, are not choices anyone made as an admin,
-- so they are not logged: stepping down is logged only when the one stepping down is the one acting.
create function private.log_admin_made() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform private.log_event('admin_made', new.person_id, array[new.family_id]);
  return null;
end;
$$;

create trigger family_admins_log_made after insert on public.family_admins
  for each row execute function private.log_admin_made();

create function private.log_admin_stepped_down() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if old.person_id is not distinct from private.acting_person()
     and exists (select 1 from public.people p where p.id = old.person_id) then
    perform private.log_event('admin_stepped_down', old.person_id, array[old.family_id]);
  end if;
  return null;
end;
$$;

create trigger family_admins_log_stepped_down after delete on public.family_admins
  for each row execute function private.log_admin_stepped_down();

-- A person was removed, or brought back.
create function private.log_person_removed() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform private.log_event(
    'person_removed', new.person_id,
    array(select m.family_id from public.family_members m where m.person_id = new.person_id));
  return null;
end;
$$;

create trigger removed_people_log_removed after insert on public.removed_people
  for each row execute function private.log_person_removed();

create function private.log_person_restored() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.people p where p.id = old.person_id) then
    perform private.log_event(
      'person_restored', old.person_id,
      array(select m.family_id from public.family_members m where m.person_id = old.person_id));
  end if;
  return null;
end;
$$;

create trigger removed_people_log_restored after delete on public.removed_people
  for each row execute function private.log_person_restored();

-- ---------------------------------------------------------------------------
-- 3. Reading: my_activity, the one way in
-- ---------------------------------------------------------------------------

-- The changes the signed-in account may know of, newest first, in pages.
--   page_size  how many to return, between 1 and 100 (20 if not given). Changes made at the very
--              same moment as the last one on the page are returned too, so that asking for the
--              next page with before = the last time shown never skips one.
--   before     only changes made before this time, for the next page.
-- A change made to several of the viewer's families at once is one row, with those families.
-- For a change to a couple, subject_id and with_id are its two partners. actor_id is null
-- unless the viewer may read the actor's name. Every row is checked as described at the top.
create function public.my_activity(page_size integer default 20, before timestamptz default null)
  returns table (
    kind public.activity_kind,
    subject_id uuid,
    with_id uuid,
    actor_id uuid,
    field_group public.field_group,
    family_ids uuid[],
    at timestamptz
  )
  language sql stable security definer set search_path = ''
as $$
  with ctx as (
    select array(select private.my_families()) as families,
           array(select private.my_tree()) as tree,
           array(select private.visible_union_details()) as unions
     where private.real_user() is not null and private.viewer() is not null
  ),
  seen as (
    select g.field_group, array(select private.visible_people(g.field_group)) as people
      from ctx, unnest(enum_range(null::public.field_group)) as g(field_group)
  ),
  allowed as (
    select e.family_id, e.kind, e.subject_id, e.actor_id, e.field_group, e.union_id, e.at
      from public.tree_events e, ctx
     where e.family_id = any (ctx.families)
       and e.subject_id = any (ctx.tree)
       and case e.kind
             when 'details_changed' then
               exists (select 1 from seen s where s.field_group = e.field_group and e.subject_id = any (s.people))
             when 'couple_changed' then
               e.union_id = any (ctx.unions)
             else true
           end
  ),
  grouped as (
    select a.kind, a.subject_id, a.actor_id, a.field_group, a.union_id, a.at,
           array_agg(a.family_id order by a.family_id) as family_ids
      from allowed a
     group by a.kind, a.subject_id, a.actor_id, a.field_group, a.union_id, a.at
  ),
  page as (
    select g.at
      from grouped g
     where g.at < coalesce(my_activity.before, 'infinity'::timestamptz)
     order by g.at desc
     limit least(greatest(coalesce(my_activity.page_size, 20), 1), 100)
  )
  select g.kind,
         g.subject_id,
         (select u.partner_b from public.unions u where u.id = g.union_id),
         case when exists (select 1 from seen s where s.field_group = 'identity' and g.actor_id = any (s.people))
              then g.actor_id end,
         g.field_group,
         g.family_ids,
         g.at
    from grouped g
   where g.at < coalesce(my_activity.before, 'infinity'::timestamptz)
     and g.at >= (select min(p.at) from page p)
   order by g.at desc, g.kind, g.subject_id, g.field_group, g.union_id;
$$;

-- ---------------------------------------------------------------------------
-- 4. Privileges
-- ---------------------------------------------------------------------------

revoke all on function
  private.acting_person(),
  private.log_event(public.activity_kind, uuid, uuid[], public.field_group, uuid),
  private.log_details_change(),
  private.log_gender_change(),
  private.log_person_added(),
  private.couple_families(uuid, uuid),
  private.log_couple_formed(),
  private.log_couple_changed(),
  private.log_admin_made(),
  private.log_admin_stepped_down(),
  private.log_person_removed(),
  private.log_person_restored()
from public, anon, authenticated;

revoke all on function public.my_activity(integer, timestamptz) from public, anon, authenticated;
grant execute on function public.my_activity(integer, timestamptz) to authenticated;

-- The table is closed, so there is nothing to grant for reading; the call below is for its columns.
select private.keep_no_statistics();
