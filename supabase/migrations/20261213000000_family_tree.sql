-- Open Tree, phase 1: the family tree tables and the rules for who may read and change them.
--
-- docs/database.md explains all of this in plain words. The short version:
--   * Every table refuses everything unless a rule below allows it.
--   * Someone who is not signed in gets nothing at all.
--   * A signed-in account acts as the one person it has claimed. What it may read
--     follows src/lib/privacy.ts: how near that person stands to another
--     (self, close, family, linked) against the level set for each group of details.
--   * A person can have several marriages, in order, some of them ended; partners who
--     never married; one known parent; and step-parents. Section 2 holds these.
--   * The browser changes the tree's shape only through the functions at the end.

-- ---------------------------------------------------------------------------
-- 1. Types
-- ---------------------------------------------------------------------------

create type public.gender as enum ('m', 'f', 'o');

-- The groups of details a person can share separately, as in src/types.ts.
create type public.field_group as enum ('identity', 'about', 'heritage', 'birthday', 'personal', 'contact');

-- Who may see a group, from narrowest to widest. The order matters: it is compared.
create type public.visibility_level as enum ('me', 'close', 'family', 'linked');

-- A parent by birth, or a step-parent: someone who is a parent to the child without being one by birth.
create type public.parent_kind as enum ('birth', 'step');

-- A couple is either married or together without marrying.
create type public.union_kind as enum ('married', 'partners');

-- How a couple came to an end. Divorce is for a marriage; separation is for either kind.
create type public.union_end as enum ('divorce', 'separation', 'death');

create domain public.short_text as text check (char_length(value) <= 200);
create domain public.long_text as text check (char_length(value) <= 4000);
-- A year, a year and month, or a full date. Elders often only have a year.
create domain public.partial_date as text check (value ~ '^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$');

-- Helper functions live here, out of reach of the browser: Supabase only serves the public schema.
create schema if not exists private;

-- ---------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------

create table public.families (
  id uuid primary key default gen_random_uuid(),
  name public.short_text not null check (char_length(name) > 0),
  native_name public.short_text,
  -- The name of a family colour, such as marigold or teal.
  color public.short_text not null default 'marigold'
);
comment on table public.families is 'A family space, such as the Sharmas.';

-- A person's place in the tree. It holds nothing about them: every detail sits in a
-- person_* table with its own rule, so a card can be shown locked without its details.
create table public.people (
  id uuid primary key default gen_random_uuid()
);
comment on table public.people is 'One row per person in a tree. Details live in the person_* tables.';

create table public.family_members (
  family_id uuid not null references public.families (id) on delete cascade,
  person_id uuid not null references public.people (id) on delete cascade,
  primary key (family_id, person_id)
);
create index family_members_person on public.family_members (person_id);
comment on table public.family_members is 'Which family spaces a person belongs to.';

-- An admin is a person, and must be a member of the family they look after.
create table public.family_admins (
  family_id uuid not null,
  person_id uuid not null,
  primary key (family_id, person_id),
  foreign key (family_id, person_id) references public.family_members (family_id, person_id) on delete cascade
);
create index family_admins_person on public.family_admins (person_id);
comment on table public.family_admins is 'The members who may edit their family''s profiles.';

-- Two families whose admins have agreed to link. Stored once, smaller id first.
create table public.family_links (
  family_a uuid not null references public.families (id) on delete cascade,
  family_b uuid not null references public.families (id) on delete cascade,
  primary key (family_a, family_b),
  check (family_a < family_b)
);
create index family_links_b on public.family_links (family_b);
comment on table public.family_links is 'Pairs of families that have agreed to see each other''s shared details.';

-- A child can have one known parent, or two. Step-parents are extra rows of their own
-- kind, so a step-parent can be recorded whether or not any marriage is.
create table public.parent_links (
  child_id uuid not null references public.people (id) on delete cascade,
  parent_id uuid not null references public.people (id) on delete cascade,
  kind public.parent_kind not null default 'birth',
  primary key (child_id, parent_id),
  check (child_id <> parent_id)
);
create index parent_links_parent on public.parent_links (parent_id);
comment on table public.parent_links is 'Who is whose parent, by birth or as a step-parent. A child has at most two parents by birth.';

-- A couple: married, or together without marrying. A person can be in several, one
-- after another. Each pair is stored once, smaller id first. This table says only
-- that the two are a couple; everything else about them is in union_details.
-- The children of a couple are the people who have both partners as parents.
create table public.unions (
  id uuid primary key default gen_random_uuid(),
  partner_a uuid not null references public.people (id) on delete cascade,
  partner_b uuid not null references public.people (id) on delete cascade,
  unique (partner_a, partner_b),
  check (partner_a < partner_b)
);
create index unions_partner_b on public.unions (partner_b);
comment on table public.unions is 'Couples, married or not. Two parents of the same child also count as a couple without a row here.';

-- What is known about a couple beyond the fact that they are one. Kept apart
-- because far fewer people may read it.
create table public.union_details (
  union_id uuid primary key references public.unions (id) on delete cascade,
  kind public.union_kind not null default 'married',
  -- Where this couple comes among each partner's couples: 1 for their first, 2 for their second.
  partner_a_order smallint not null default 1 check (partner_a_order >= 1),
  partner_b_order smallint not null default 1 check (partner_b_order >= 1),
  -- The wedding, or when the two got together.
  married_on public.partial_date,
  -- Empty while the couple is together.
  ended_by public.union_end,
  ended_on public.partial_date,
  check (ended_on is null or ended_by is not null),
  check (ended_by is distinct from 'divorce' or kind = 'married')
);
comment on table public.union_details is 'Whether a couple married, in which order, when, and whether and how it ended.';

-- Which signed-in account is which person. One account, one person.
create table public.person_claims (
  person_id uuid primary key references public.people (id) on delete cascade,
  user_id uuid not null unique references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now()
);
comment on table public.person_claims is 'Which signed-in account has claimed which person.';

-- One table per group of details, so each group can have its own rule.

create table public.person_identity (
  person_id uuid primary key references public.people (id) on delete cascade,
  given public.short_text not null default '',
  surname public.short_text not null default '',
  maiden_name public.short_text,
  native_name public.short_text,
  nickname public.short_text,
  gender public.gender not null default 'o',
  -- A small square image as a data URL.
  photo text check (char_length(photo) <= 200000),
  deceased boolean not null default false,
  death_date public.partial_date
);
comment on table public.person_identity is 'Name and photo, gender, and whether the person has passed away.';

create table public.person_about (
  person_id uuid primary key references public.people (id) on delete cascade,
  occupation public.short_text,
  city public.short_text,
  bio public.long_text
);
comment on table public.person_about is 'Work, where they live and a few lines about them.';

create table public.person_heritage (
  person_id uuid primary key references public.people (id) on delete cascade,
  gotra public.short_text,
  kuldevta public.short_text,
  native_village public.short_text,
  rashi public.short_text,
  nakshatra public.short_text
);
comment on table public.person_heritage is 'Roots: gotra, kuldevta or kuldevi, native village, rashi, nakshatra.';

-- The day and month of birth. The year is kept apart because it gives away the age.
create table public.person_birthday (
  person_id uuid primary key references public.people (id) on delete cascade,
  birth_month smallint check (birth_month between 1 and 12),
  birth_day smallint check (birth_day between 1 and 31),
  check (birth_day is null or birth_month is not null)
);
comment on table public.person_birthday is 'Birthday: the day and month only.';

create table public.person_personal (
  person_id uuid primary key references public.people (id) on delete cascade,
  birth_year smallint check (birth_year between 1 and 9999),
  blood_group public.short_text
);
comment on table public.person_personal is 'Age and blood group: the year of birth and the blood group.';

create table public.person_contact (
  person_id uuid primary key references public.people (id) on delete cascade,
  phone public.short_text,
  email public.short_text,
  whatsapp public.short_text,
  instagram public.short_text,
  facebook public.short_text,
  linkedin public.short_text
);
comment on table public.person_contact is 'Contact and social: phone, email, WhatsApp and social accounts.';

-- The level a person has chosen for a group. No row means the default for that group.
create table public.person_visibility (
  person_id uuid not null references public.people (id) on delete cascade,
  field_group public.field_group not null,
  level public.visibility_level not null,
  primary key (person_id, field_group),
  -- A family always knows who its own members are.
  check (field_group <> 'identity' or level >= 'family')
);
comment on table public.person_visibility is 'Who may see each group of a person''s details, where it differs from the default.';

-- Close every table at once, before anything else is built on it, so that no table
-- is ever open, not even if this file were to stop halfway. Supabase hands new
-- tables in the public schema to the anon and authenticated roles: take that back.
-- The rules that open each table again are in section 5 and the grants in section 7.
alter table public.families enable row level security;
alter table public.people enable row level security;
alter table public.family_members enable row level security;
alter table public.family_admins enable row level security;
alter table public.family_links enable row level security;
alter table public.parent_links enable row level security;
alter table public.unions enable row level security;
alter table public.union_details enable row level security;
alter table public.person_claims enable row level security;
alter table public.person_identity enable row level security;
alter table public.person_about enable row level security;
alter table public.person_heritage enable row level security;
alter table public.person_birthday enable row level security;
alter table public.person_personal enable row level security;
alter table public.person_contact enable row level security;
alter table public.person_visibility enable row level security;

revoke all on table
  public.families, public.people, public.family_members, public.family_admins, public.family_links,
  public.parent_links, public.unions, public.union_details, public.person_claims,
  public.person_identity, public.person_about, public.person_heritage, public.person_birthday,
  public.person_personal, public.person_contact, public.person_visibility
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Keeping the data in shape
-- ---------------------------------------------------------------------------

-- Every person always has one row in each details table, empty to begin with.
create function private.create_detail_rows() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.person_identity (person_id) values (new.id);
  insert into public.person_about (person_id) values (new.id);
  insert into public.person_heritage (person_id) values (new.id);
  insert into public.person_birthday (person_id) values (new.id);
  insert into public.person_personal (person_id) values (new.id);
  insert into public.person_contact (person_id) values (new.id);
  return new;
end;
$$;

create trigger people_create_detail_rows
  after insert on public.people
  for each row execute function private.create_detail_rows();

-- Every couple always has its details row.
create function private.create_union_details() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.union_details (union_id) values (new.id);
  return new;
end;
$$;

create trigger unions_create_details
  after insert on public.unions
  for each row execute function private.create_union_details();

-- Several rules ask whether a profile has an account yet. A claim locks the person
-- first, and so do the functions that ask, so the answer cannot change under them.
create function private.lock_claimed_person() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.people p where p.id = new.person_id for update;
  return new;
end;
$$;

create trigger person_claims_lock_person
  before insert or update on public.person_claims
  for each row execute function private.lock_claimed_person();

create function private.limit_parents() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  if new.kind <> 'birth' then
    return new;
  end if;
  -- Lock the child so two parents added at once cannot both slip through.
  perform 1 from public.people p where p.id = new.child_id for update;
  if (select count(*) from public.parent_links l
       where l.child_id = new.child_id and l.kind = 'birth' and l.parent_id <> new.parent_id) >= 2 then
    raise exception 'A person can have at most two parents by birth.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger parent_links_limit
  before insert or update on public.parent_links
  for each row execute function private.limit_parents();

-- ---------------------------------------------------------------------------
-- 4. The privacy rules, mirroring src/lib/privacy.ts
-- ---------------------------------------------------------------------------
-- The rules are worked out once per request, outward from the viewer: first
-- everyone in their tree and how near each one stands, then which of them show
-- each group of details. A table's rule then only asks whether a row's person is
-- on the list, so a large tree does not mean a large sum for every row.

-- The person the signed-in account has claimed, or null.
create function private.viewer() returns uuid
  language sql stable security definer set search_path = ''
as $$
  select c.person_id from public.person_claims c where c.user_id = auth.uid();
$$;

create function private.is_deceased(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select i.deceased or i.death_date is not null from public.person_identity i where i.person_id = p_person),
    false);
$$;

-- Living and under 18, by the same sum the app uses: dates compared as YYYYMMDD numbers.
create function private.is_minor(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select not private.is_deceased(p_person) and coalesce(
    (select (to_char(current_date, 'YYYYMMDD')::integer
             - (pp.birth_year * 10000 + coalesce(b.birth_month, 0) * 100 + coalesce(b.birth_day, 0))) < 180000
       from public.person_personal pp
       left join public.person_birthday b on b.person_id = pp.person_id
      where pp.person_id = p_person and pp.birth_year is not null),
    false);
$$;

-- Have these two parted: is there a couple between them that ended by divorce or separation?
create function private.apart(p_one uuid, p_other uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.unions u
                   join public.union_details d on d.union_id = u.id
                  where u.partner_a = least(p_one, p_other) and u.partner_b = greatest(p_one, p_other)
                    and d.ended_by in ('divorce', 'separation'));
$$;

-- Everyone in a person's tree, with how near they stand: 0 self, 1 close, 2 family,
-- 3 linked. Someone with no connection is not in the list at all.
-- Only parents by birth count here; a step-parent is not close family by that alone.
create function private.tree_of(p_viewer uuid) returns table (person_id uuid, near integer)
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
   group by t.person_id;
$$;

-- How near the viewer stands to one person; 4 means no connection.
create function private.closeness(p_viewer uuid, p_person uuid) returns integer
  language sql stable security definer set search_path = ''
as $$
  select coalesce((select t.near from private.tree_of(p_viewer) t where t.person_id = p_person), 4);
$$;

-- The level in force for one group of one person: their own choice, or the default.
create function private.level(p_person uuid, p_group public.field_group) returns public.visibility_level
  language sql stable security definer set search_path = ''
as $$
  select case
           -- A family always knows who its own members are.
           when p_group = 'identity' and s.chosen < 'family' then 'family'::public.visibility_level
           else s.chosen
         end
    from (
      select coalesce(
        (select v.level from public.person_visibility v
          where v.person_id = p_person and v.field_group = p_group),
        case p_group
          when 'identity' then
            case when private.is_minor(p_person) then 'family' else 'linked' end
          when 'personal' then
            case when private.is_deceased(p_person) then 'family' else 'close' end
          when 'contact' then 'close'
          else 'family'
        end::public.visibility_level) as chosen
    ) s;
$$;

-- The widest closeness a level lets in.
create function private.reach(p_level public.visibility_level) returns integer
  language sql immutable set search_path = ''
as $$
  select case p_level when 'me' then 0 when 'close' then 1 when 'family' then 2 else 3 end;
$$;

-- Everyone in the signed-in account's tree, locked or not.
create function private.my_tree() returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select t.person_id from private.tree_of(private.viewer()) t;
$$;

-- The people whose group of details the signed-in account may see.
-- The app shows nothing on a locked card, so every group also needs the name to be visible.
create function private.visible_people(p_group public.field_group) returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select t.person_id
    from private.tree_of(private.viewer()) t
         -- The name is never narrower than the family, so only a linked viewer can be shut out by it.
   where (t.near <= 2 or t.near <= private.reach(private.level(t.person_id, 'identity')))
     and t.near <= private.reach(private.level(t.person_id, p_group));
$$;

-- The family spaces the signed-in account belongs to.
create function private.my_families() returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select m.family_id from public.family_members m where m.person_id = private.viewer();
$$;

-- The viewer's own families and the families linked to them.
create function private.visible_families() returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select f from private.my_families() f
  union
  select case when k.family_a = f then k.family_b else k.family_a end
    from private.my_families() f
    join public.family_links k on k.family_a = f or k.family_b = f;
$$;

-- The profiles the signed-in account may edit: a person edits their own profile,
-- parents edit a child's, and family admins edit their family's.
create function private.editable_people() returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select s.me from (select private.viewer() as me) s where s.me is not null
  union
  select m.person_id
    from public.family_admins a
    join public.family_members m on m.family_id = a.family_id
   where a.person_id = private.viewer()
  union
  select l.child_id
    from public.parent_links l
   where l.parent_id = private.viewer() and l.kind = 'birth' and private.is_minor(l.child_id);
$$;

-- Nobody changes a group of details they cannot see.
create function private.writable_people(p_group public.field_group) returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select e from private.editable_people() e where e in (select private.visible_people(p_group));
$$;

-- The same questions about one person, for the functions in section 6.

create function private.can_see(p_person uuid, p_group public.field_group) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select p_person is not null and p_person in (select private.visible_people(p_group));
$$;

create function private.in_my_tree(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select p_person is not null and p_person in (select private.my_tree());
$$;

create function private.can_edit(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select p_person is not null and p_person in (select private.editable_people());
$$;

create function private.can_write(p_person uuid, p_group public.field_group) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select p_person is not null and p_person in (select private.writable_people(p_group));
$$;

-- Marking someone as passed away opens their age and blood group to the family by
-- default. Only someone who can already see those may do it, so that nobody widens
-- their own view by writing. p_passed is what the new row says.
create function private.can_write_identity(p_person uuid, p_passed boolean) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select private.can_write(p_person, 'identity')
     and (not coalesce(p_passed, true) or private.is_deceased(p_person) or private.can_see(p_person, 'personal'));
$$;

-- May the signed-in account act in this person's name: they are that person, or the
-- profile has no account of its own and they may edit it.
create function private.acts_for(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select s.me is not null and p_person is not null and (
           s.me = p_person
           or (not exists (select 1 from public.person_claims c where c.person_id = p_person)
               and private.can_edit(p_person)))
    from (select private.viewer() as me) s;
$$;

-- The couples whose details the signed-in account may read: whether they married,
-- in which order, when, and whether and how it ended. Both partners must be in the
-- viewer's tree, and the viewer must be one of the two or be allowed to see the age
-- and blood group of both. So each partner's own setting guards it.
create function private.visible_union_details() returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select u.id
    from public.unions u
   where u.partner_a = any (array(select private.my_tree()))
     and u.partner_b = any (array(select private.my_tree()))
     and (private.viewer() in (u.partner_a, u.partner_b)
          or (u.partner_a = any (array(select private.visible_people('personal')))
              and u.partner_b = any (array(select private.visible_people('personal')))));
$$;

-- The couples the signed-in account may know of at all. Both must be in the viewer's
-- tree. A couple that ended by divorce or separation is shown only to those who may
-- read its details.
create function private.visible_unions() returns setof uuid
  language sql stable security definer set search_path = ''
as $$
  select u.id
    from public.unions u
    left join public.union_details d on d.union_id = u.id
   where u.partner_a = any (array(select private.my_tree()))
     and u.partner_b = any (array(select private.my_tree()))
     and (d.ended_by is null or d.ended_by = 'death'
          or u.id = any (array(select private.visible_union_details())));
$$;

create function private.can_see_union(p_union uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select p_union is not null and p_union in (select private.visible_unions());
$$;

create function private.can_see_union_details(p_union uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select p_union is not null and p_union in (select private.visible_union_details());
$$;

-- ---------------------------------------------------------------------------
-- 5. Row-level security: every table is closed, then opened rule by rule
-- ---------------------------------------------------------------------------

-- Each rule compares a row with a list worked out once for the request. Written
-- as "= any (array(...))" so that Postgres can look rows up by their key instead of
-- reading the whole table.

-- The shape of the tree: who is in it and how they are joined. A locked card is
-- exactly this and nothing more.

create policy "People in my tree" on public.people
  for select to authenticated
  using (id = any (array(select private.my_tree())));

create policy "My families and the families linked to them" on public.families
  for select to authenticated
  using (id = any (array(select private.visible_families())));

create policy "Memberships of people in my tree, in families I can see" on public.family_members
  for select to authenticated
  using (person_id = any (array(select private.my_tree())) and family_id = any (array(select private.visible_families())));

create policy "Admins of my own families" on public.family_admins
  for select to authenticated
  using (family_id = any (array(select private.my_families())));

create policy "Links that involve my own families" on public.family_links
  for select to authenticated
  using (family_a = any (array(select private.my_families())) or family_b = any (array(select private.my_families())));

-- A step-parent link says more than the shape of the tree, so it also needs both names to be visible.
create policy "Parent links between people in my tree" on public.parent_links
  for select to authenticated
  using (
    child_id = any (array(select private.my_tree())) and parent_id = any (array(select private.my_tree()))
    and (kind = 'birth'
         or (child_id = any (array(select private.visible_people('identity')))
             and parent_id = any (array(select private.visible_people('identity')))))
  );

create policy "Couples in my tree" on public.unions
  for select to authenticated
  using (id = any (array(select private.visible_unions())));

create policy "Details of couples I am part of or close to both of" on public.union_details
  for select to authenticated
  using (union_id = any (array(select private.visible_union_details())));

create policy "My own claim" on public.person_claims
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Details: each group is readable only when its level lets the viewer in, and
-- changeable only by someone who may edit the profile and can see the group.

create policy "Read name and photo when allowed" on public.person_identity
  for select to authenticated
  using (person_id = any (array(select private.visible_people('identity'))));

create policy "Edit name and photo when allowed" on public.person_identity
  for update to authenticated
  using (person_id = any (array(select private.writable_people('identity'))))
  -- The new row is checked before it is stored, so the function still reads the old
  -- row when it asks whether the person was already marked as passed away.
  with check (private.can_write_identity(person_id, deceased or death_date is not null));

create policy "Read about when allowed" on public.person_about
  for select to authenticated
  using (person_id = any (array(select private.visible_people('about'))));

create policy "Edit about when allowed" on public.person_about
  for update to authenticated
  using (person_id = any (array(select private.writable_people('about'))))
  with check (person_id = any (array(select private.writable_people('about'))));

create policy "Read roots when allowed" on public.person_heritage
  for select to authenticated
  using (person_id = any (array(select private.visible_people('heritage'))));

create policy "Edit roots when allowed" on public.person_heritage
  for update to authenticated
  using (person_id = any (array(select private.writable_people('heritage'))))
  with check (person_id = any (array(select private.writable_people('heritage'))));

create policy "Read birthday when allowed" on public.person_birthday
  for select to authenticated
  using (person_id = any (array(select private.visible_people('birthday'))));

-- The day and month decide, with the year, whether someone counts as under 18, which
-- in turn decides who sees their name. So changing them also needs sight of the year.
create policy "Edit birthday when allowed" on public.person_birthday
  for update to authenticated
  using (person_id = any (array(select private.writable_people('birthday')))
         and person_id = any (array(select private.writable_people('personal'))))
  with check (person_id = any (array(select private.writable_people('birthday')))
              and person_id = any (array(select private.writable_people('personal'))));

create policy "Read age and blood group when allowed" on public.person_personal
  for select to authenticated
  using (person_id = any (array(select private.visible_people('personal'))));

create policy "Edit age and blood group when allowed" on public.person_personal
  for update to authenticated
  using (person_id = any (array(select private.writable_people('personal'))))
  with check (person_id = any (array(select private.writable_people('personal'))));

create policy "Read contact when allowed" on public.person_contact
  for select to authenticated
  using (person_id = any (array(select private.visible_people('contact'))));

create policy "Edit contact when allowed" on public.person_contact
  for update to authenticated
  using (person_id = any (array(select private.writable_people('contact'))))
  with check (person_id = any (array(select private.writable_people('contact'))));

-- The app tells a viewer how widely a named person shares each group, so the levels
-- are readable by whoever can see the name. They are changed through set_visibility.
create policy "Levels of people whose name I can see" on public.person_visibility
  for select to authenticated
  using (person_id = any (array(select private.visible_people('identity'))));

-- ---------------------------------------------------------------------------
-- 6. Functions the browser may call
-- ---------------------------------------------------------------------------

-- Creates a person with their starting details and family memberships.
create function private.new_person(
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

  insert into public.people default values returning id into v_id;

  update public.person_identity i
     set given = btrim(p_given),
         surname = coalesce(btrim(p_surname), ''),
         gender = coalesce(p_gender, 'o'),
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

-- Start a new family tree. The account becomes its first member and admin.
-- Allowed once: an account that has already claimed a person cannot start another.
create function public.start_family(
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
     or private.viewer() is not null then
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

-- Add a new parent, partner, sibling or child of someone. Returns the new person's id.
--
-- The caller must be able to act for that person: be them, or be allowed to edit
-- their profile while it has no account of its own.
--
-- A new relative also becomes close family to others already in the tree, and
-- whoever later claims the new profile inherits that. So nobody who has an account
-- is given a close relative behind their back. Apart from the caller, none of these
-- may have an account:
--   * child: the other parent if one is named, and the children either parent
--     already has, who gain a brother or sister.
--   * sibling: the person's parents by birth, and those parents' other children.
--   * parent: the parent the person already has.
--   * partner: nobody else. Pass married = false for partners who are together without marrying.
-- The new person joins those of the same families that the caller belongs to.
-- Adding a second parent does not record a marriage between the two parents.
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
                        and private.can_see_union(u.id))
             or exists (select 1 from public.parent_links x
                          join public.parent_links y on y.child_id = x.child_id
                         where x.parent_id = base_id and x.kind = 'birth'
                           and y.parent_id = other_parent_id and y.kind = 'birth'
                           and private.in_my_tree(x.child_id))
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
      if not exists (select 1 from unnest(v_parents) as t(id) where private.in_my_tree(t.id)) then
        raise exception 'Add a parent first, then siblings can be added.' using errcode = '22023';
      end if;
      v_touched := v_touched || v_parents || array(
        select l.child_id from public.parent_links l
         where l.kind = 'birth' and l.parent_id = any (v_parents));
    elsif kind = 'parent' then
      v_touched := v_touched || v_parents;
    end if;

    -- Everyone else who gains a close relative must be without an account.
    if exists (select 1 from public.person_claims c
                where c.person_id = any (v_touched) and c.user_id is distinct from auth.uid()) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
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
     where base_id in (u.partner_a, u.partner_b) and private.can_see_union(u.id);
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

-- Record that someone already in the tree is a step-parent of a child. The caller
-- must be able to act for both of them. It changes nothing about who sees what: a
-- step-parent is not close family by this alone.
create function public.add_step_parent(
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
         with recursive below (id) as (
           select l.child_id from public.parent_links l where l.parent_id = add_step_parent.child_id
           union
           select l.child_id from public.parent_links l join below b on l.parent_id = b.id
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

-- Change what is recorded about a couple: married or not, the order among each
-- partner's couples, the dates, and whether and how it ended. Every value is
-- replaced, except an order left empty, which stays as it was.
--   * It needs someone who can read the couple's details and who may act for both
--     partners: each partner is either the one making the change or has no account
--     and a profile the caller may edit.
--   * A couple that ended by divorce or separation cannot be brought back here,
--     because that would make the two close family again.
create function public.set_union(
  target_union uuid,
  new_kind public.union_kind,
  new_married_on text default null,
  new_ended_by public.union_end default null,
  new_ended_on text default null,
  new_partner_a_order integer default null,
  new_partner_b_order integer default null
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_a uuid;
  v_b uuid;
  v_was public.union_end;
begin
  for v_round in 1..2 loop
    v_a := null;
    select u.partner_a, u.partner_b, d.ended_by into v_a, v_b, v_was
      from public.unions u join public.union_details d on d.union_id = u.id
     where u.id = target_union;
    -- The same refusal whether the couple does not exist or is not yours to change.
    if v_a is null
       or not coalesce(private.can_see_union_details(target_union), false)
       or not coalesce(private.acts_for(v_a), false)
       or not coalesce(private.acts_for(v_b), false) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    if v_round = 1 then
      perform 1 from public.people p where p.id in (v_a, v_b) order by p.id for update;
      perform 1 from public.union_details d where d.union_id = target_union for update;
    end if;
  end loop;

  if new_kind is null then
    raise exception 'Say whether the two are married or partners.' using errcode = '22023';
  end if;
  if v_was in ('divorce', 'separation') and (new_ended_by is null or new_ended_by = 'death') then
    raise exception 'A couple that has parted cannot be brought back together here.' using errcode = '22023';
  end if;

  update public.union_details d
     set kind = new_kind,
         married_on = new_married_on,
         ended_by = new_ended_by,
         ended_on = new_ended_on,
         partner_a_order = coalesce(new_partner_a_order, d.partner_a_order),
         partner_b_order = coalesce(new_partner_b_order, d.partner_b_order)
   where d.union_id = target_union;
end;
$$;

-- Choose who may see one group of a person's details. A null level goes back to the default.
--   * A person sets the levels of their own profile.
--   * Nobody else sets the levels of a profile that an account has claimed.
--   * For a profile nobody has claimed yet, whoever may edit it sets the levels of the
--     groups they can see, and only to a level that still includes themselves.
create function public.set_visibility(
  target_person uuid,
  target_group public.field_group,
  new_level public.visibility_level default null
) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  v_result public.visibility_level;
begin
  if v_me is null or target_person is null or target_group is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  if v_me <> target_person then
    for v_round in 1..2 loop
      if not coalesce(private.acts_for(target_person), false)
         or not coalesce(private.can_write(target_person, target_group), false) then
        raise exception 'You are not allowed to do this.' using errcode = '42501';
      end if;
      if v_round = 1 then
        perform 1 from public.people p where p.id = target_person for update;
      end if;
    end loop;
  end if;

  if target_group = 'identity' and new_level < 'family' then
    raise exception 'A family always knows who its own members are.' using errcode = '22023';
  end if;

  if new_level is null then
    delete from public.person_visibility v
     where v.person_id = target_person and v.field_group = target_group;
  else
    insert into public.person_visibility (person_id, field_group, level)
    values (target_person, target_group, new_level)
    on conflict (person_id, field_group) do update set level = excluded.level;
  end if;

  -- Someone setting a level for another person must still be inside it afterwards.
  if v_me <> target_person then
    v_result := private.level(target_person, target_group);
    if private.closeness(v_me, target_person) > private.reach(v_result) then
      raise exception 'Choose a level that still includes you.' using errcode = '22023';
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Privileges
-- ---------------------------------------------------------------------------
-- The tables were closed in section 2. Grant only what the rules need, and take
-- back what Supabase and Postgres hand out for new functions.

grant select on table
  public.families, public.people, public.family_members, public.family_admins, public.family_links,
  public.parent_links, public.unions, public.union_details, public.person_claims,
  public.person_identity, public.person_about, public.person_heritage, public.person_birthday,
  public.person_personal, public.person_contact, public.person_visibility
to authenticated;

-- Details are changed in place. The person a row belongs to can never be changed.
grant update (given, surname, maiden_name, native_name, nickname, gender, photo, deceased, death_date)
  on public.person_identity to authenticated;
grant update (occupation, city, bio) on public.person_about to authenticated;
grant update (gotra, kuldevta, native_village, rashi, nakshatra) on public.person_heritage to authenticated;
grant update (birth_month, birth_day) on public.person_birthday to authenticated;
grant update (birth_year, blood_group) on public.person_personal to authenticated;
grant update (phone, email, whatsapp, instagram, facebook, linkedin) on public.person_contact to authenticated;

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function
  public.start_family(text, text, text, public.gender, text),
  public.add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean),
  public.add_step_parent(uuid, uuid),
  public.set_union(uuid, public.union_kind, text, public.union_end, text, integer, integer),
  public.set_visibility(uuid, public.field_group, public.visibility_level)
from public, anon, authenticated;

grant execute on function
  public.start_family(text, text, text, public.gender, text),
  public.add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean),
  public.add_step_parent(uuid, uuid),
  public.set_union(uuid, public.union_kind, text, public.union_end, text, integer, integer),
  public.set_visibility(uuid, public.field_group, public.visibility_level)
to authenticated;

-- The rules above call these while checking each row, so a signed-in account must be
-- able to run them. Each answers only about the caller's own access.
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function
  private.my_tree(),
  private.visible_people(public.field_group),
  private.writable_people(public.field_group),
  private.can_write_identity(uuid, boolean),
  private.my_families(),
  private.visible_families(),
  private.visible_unions(),
  private.visible_union_details()
to authenticated;

-- Later tables in the public schema start closed as well, so a migration that
-- forgets its rules exposes nothing. A later function must still take its own
-- access back from "public", as above: Postgres hands that out everywhere and it
-- cannot be switched off for one schema. The tests fail if one forgets.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. No statistics about the contents
-- ---------------------------------------------------------------------------
-- Postgres keeps a summary of the values in each column to plan queries, and a
-- signed-in account can ask for a planned row count ("how many rows would match
-- this phone number?"), which is answered from that summary without looking at
-- the rules. Keeping no summary means such a question says nothing about rows the
-- asker may not read. Rows are looked up by id through an index, so nothing is lost.
--
-- A later migration that adds a table or a column to the public schema must end
-- with "select private.keep_no_statistics();". The tests fail if one forgets.
create function private.keep_no_statistics() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_column record;
begin
  for v_column in
    select c.relname, a.attname, pg_catalog.pg_get_userbyid(c.relowner) = current_user as mine
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and a.attnum > 0 and not a.attisdropped
       and a.attstattarget is distinct from 0
  loop
    if v_column.mine then
      execute format('alter table public.%I alter column %I set statistics 0', v_column.relname, v_column.attname);
    else
      -- A table made by another role cannot be changed from here. Say so rather than pass over it.
      raise warning 'Statistics are still kept for public.%.%, which belongs to another role.', v_column.relname, v_column.attname;
    end if;
  end loop;
end;
$$;
revoke all on function private.keep_no_statistics() from public, anon, authenticated;

select private.keep_no_statistics();
