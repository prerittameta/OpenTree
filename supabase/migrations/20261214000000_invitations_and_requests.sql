-- Open Tree, phase 1: invitations, claiming a profile, and asking before linking.
--
-- docs/database.md explains all of this in plain words. The short version:
--   * Someone who may act for a profile with no account makes an invitation: a code
--     that works once and runs out after seven days. Whoever redeems it while signed
--     in claims that profile.
--   * A claim makes the new account close family to the profile's parents, children,
--     partner and brothers and sisters. So every one of those who already has an
--     account must agree first, except the person who made the invitation. One
--     refusal ends the claim.
--   * A profile on hold is released only by the account it waits for, who agrees or
--     refuses. Nobody else can answer for them. (The project owner, with the secret key,
--     can still change the list.)
--   * Where the rules refused because another account must act (a second parent, a new
--     brother or sister, a change to a marriage between two accounts), there is now a
--     request that the other person accepts or declines. Nothing changes for them until
--     they accept.
--
-- Everything new is closed to the browser as a table. It is reached only through
-- the functions in section 6, and those answer in the same way whether or not people
-- the caller cannot see exist.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

-- A code that lets one account claim one profile. Only a hash of the code is kept, so
-- nobody who reads the table, the project owner included, can use the codes in it.
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people (id) on delete cascade,
  created_by uuid not null references public.people (id) on delete cascade,
  code_hash bytea not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- A newer invitation for the same profile ends the older one.
  replaced_at timestamptz,
  used_at timestamptz,
  used_by uuid references auth.users (id) on delete set null
);
create index invitations_person on public.invitations (person_id);
comment on table public.invitations is 'Single-use codes that let an account claim a profile. Only a hash of each code is kept. Not readable from the browser.';

-- An account that has redeemed an invitation and waits for the close relatives who
-- already have accounts to agree.
create table public.claim_attempts (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid unique references public.invitations (id) on delete set null,
  person_id uuid references public.people (id) on delete set null,
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'waiting' check (state in ('waiting', 'claimed', 'declined', 'cancelled')),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index claim_attempts_one_waiting_account on public.claim_attempts (user_id) where state = 'waiting';
create unique index claim_attempts_one_waiting_profile on public.claim_attempts (person_id) where state = 'waiting';
create index claim_attempts_person on public.claim_attempts (person_id);
comment on table public.claim_attempts is 'An account waiting to claim a profile. Not readable from the browser.';

-- A question put to one person with an account, who accepts or declines.
--   hold      a relative was added next to them and is hidden from them until they agree
--   relative  the same, where the person adding asked them on purpose
--   claim     an account wants to claim a profile that would make it close family to them
--   union     a change to a marriage between two accounts
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('hold', 'relative', 'claim', 'union')),
  asked_person uuid not null references public.people (id) on delete cascade,
  about_person uuid references public.people (id) on delete set null,
  sent_by uuid references public.people (id) on delete set null,
  attempt_id uuid references public.claim_attempts (id) on delete cascade,
  union_id uuid references public.unions (id) on delete cascade,
  -- What is needed to carry the request out, or to undo it.
  payload jsonb,
  state text not null default 'open' check (state in ('open', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index requests_asked on public.requests (asked_person);
create index requests_about on public.requests (about_person);
create index requests_attempt on public.requests (attempt_id);
create unique index requests_one_claim_each on public.requests (attempt_id, asked_person) where kind = 'claim';
create unique index requests_one_hold_each on public.requests (about_person, asked_person) where kind in ('hold', 'relative');
comment on table public.requests is 'Questions put to a person with an account. Not readable from the browser.';

-- A person who has been removed: hidden from everyone, not deleted. Their children, parents
-- and marriages stay as they were. The functions that remove and restore are in the third
-- file of this change; the table is here because claiming has to know about it.
create table public.removed_people (
  person_id uuid primary key references public.people (id) on delete cascade,
  removed_by uuid references public.people (id) on delete set null,
  removed_at timestamptz not null default now()
);
comment on table public.removed_people is 'People who have been removed from the tree and are hidden from everyone. Not readable from the browser.';

-- Who added each relative. Every relative added already has a row in claim_holds.
alter table public.claim_holds add column added_by uuid references public.people (id) on delete set null;

-- Closed, and they stay closed: no rule opens them and nothing is granted.
alter table public.invitations enable row level security;
alter table public.claim_attempts enable row level security;
alter table public.requests enable row level security;
alter table public.removed_people enable row level security;
revoke all on table public.invitations, public.claim_attempts, public.requests, public.removed_people from public, anon, authenticated;

-- Holds that already exist each become a request to the person they wait for.
insert into public.requests (kind, asked_person, about_person)
select 'hold', w, h.person_id
  from public.claim_holds h, unnest(h.waits_for) as w
 where exists (select 1 from public.people p where p.id = w);

-- ---------------------------------------------------------------------------
-- 2. Helpers, out of reach of the browser
-- ---------------------------------------------------------------------------

-- The signed-in account, unless it is a guest sign-in: a guest cannot claim anything.
create function private.real_user() returns uuid
  language sql stable security definer set search_path = ''
as $$
  select case when coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then null else auth.uid() end;
$$;

-- Has this person been removed?
create function private.is_removed(p_person uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.removed_people r where r.person_id = p_person);
$$;

-- The hash of an invitation code, written however it was typed: with or without the
-- dashes, in any case. Null for anything that cannot be a code.
create function private.code_hash(p_code text) returns bytea
  language sql immutable set search_path = ''
as $$
  select case when length(s.hex) = 32 then pg_catalog.sha256(pg_catalog.convert_to(s.hex, 'UTF8')) end
    from (select lower(regexp_replace(coalesce(p_code, ''), '[^0-9a-fA-F]', '', 'g')) as hex) s;
$$;

-- Runs before every claim, whoever makes it: as before, and a removed person cannot be claimed.
create or replace function private.lock_claimed_person() returns trigger
  language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.people p where p.id = new.person_id for update;
  if private.is_removed(new.person_id) then
    raise exception 'This profile cannot be claimed.' using errcode = '42501';
  end if;
  if exists (select 1 from public.claim_holds h
              where h.person_id = new.person_id and cardinality(h.waits_for) > 0) then
    raise exception 'This profile cannot be claimed until its close relatives have agreed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- How a profile stands to the person asked about it, in one word, from the raw links.
create function private.relation_of(p_asked uuid, p_about uuid) returns text
  language sql stable security definer set search_path = ''
as $$
  select case
    when p_about is null then null
    when exists (select 1 from public.parent_links l where l.child_id = p_about and l.parent_id = p_asked and l.kind = 'birth') then 'child'
    when exists (select 1 from public.parent_links l where l.child_id = p_asked and l.parent_id = p_about and l.kind = 'birth') then 'parent'
    when exists (select 1 from public.unions u where u.partner_a = least(p_asked, p_about) and u.partner_b = greatest(p_asked, p_about)) then 'partner'
    when exists (select 1 from public.parent_links x join public.parent_links y on y.child_id = x.child_id
                  where x.parent_id = p_asked and y.parent_id = p_about and x.kind = 'birth' and y.kind = 'birth') then 'partner'
    when exists (select 1 from public.parent_links x join public.parent_links y on y.parent_id = x.parent_id
                  where x.child_id = p_asked and y.child_id = p_about and x.kind = 'birth' and y.kind = 'birth') then 'sibling'
    else 'relative'
  end;
$$;

-- Takes back what a request to add a relative put in place, when the person asked
-- says no or the person asking withdraws it: the links it made, and the new profile
-- itself if nothing else has been attached to it since.
create function private.undo_relative(p_about uuid, p_payload jsonb) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_link jsonb;
begin
  update public.claim_attempts a set state = 'declined', ended_at = now()
   where a.person_id = p_about and a.state = 'waiting';
  update public.requests q set state = 'withdrawn', answered_at = now()
   where q.state = 'open'
     and (q.about_person = p_about
          or q.attempt_id in (select a.id from public.claim_attempts a where a.person_id = p_about));

  -- A profile that has an account is never taken apart.
  if exists (select 1 from public.person_claims c where c.person_id = p_about) then
    return;
  end if;

  for v_link in select x.value from jsonb_array_elements(coalesce(p_payload -> 'links', '[]'::jsonb)) x loop
    delete from public.parent_links l
     where l.child_id = (v_link ->> 0)::uuid and l.parent_id = (v_link ->> 1)::uuid;
  end loop;
  delete from public.unions u where u.id = (p_payload ->> 'union')::uuid;

  -- Nothing is deleted from a person who has been removed: they may be brought back.
  if not exists (select 1 from public.parent_links l where l.child_id = p_about or l.parent_id = p_about)
     and not exists (select 1 from public.unions u where p_about in (u.partner_a, u.partner_b))
     and not private.is_removed(p_about) then
    delete from public.people p where p.id = p_about;
  end if;
end;
$$;

-- Moves a waiting claim as far as it can go.
--   * It ends if the profile has gone, or the profile or the account has been given
--     someone else in the meantime.
--   * It ends if any close relative, or anyone the profile is held for, said no.
--   * Each close relative with an account who has not been asked yet is asked now,
--     except those the profile is still on hold for: they are asked once they have
--     released the hold. The one who made the invitation is not asked.
--   * It succeeds, and the account claims the profile, when the hold is gone and
--     everyone who had to be asked has agreed.
-- Called after every answer, so a relative who gets an account while the claim waits
-- is asked as well.
create function private.settle_claim(p_attempt uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  a public.claim_attempts;
  v_inviter uuid;
  v_holders uuid[];
  v_close uuid[];
  v_locked uuid[] := '{}';
  v_needed uuid[];
begin
  select * into a from public.claim_attempts t where t.id = p_attempt and t.state = 'waiting' for update;
  if not found then
    return;
  end if;

  -- The profile and its close relatives, removed ones too, are locked in a fixed order and
  -- looked at again, so that two claims on relatives of each other cannot both go through
  -- without having asked the other.
  if a.person_id is not null then
    loop
      v_close := array(select c.person_id from private.tree_of_core(a.person_id, false) c where c.near <= 1);
      exit when v_close <@ v_locked;
      perform 1 from public.people p where p.id = any (v_close) order by p.id for update;
      v_locked := v_locked || v_close;
    end loop;
  end if;

  if a.person_id is null or private.is_removed(a.person_id)
     or exists (select 1 from public.person_claims c where c.person_id = a.person_id or c.user_id = a.user_id) then
    update public.claim_attempts t set state = 'cancelled', ended_at = now() where t.id = a.id;
    update public.requests q set state = 'withdrawn', answered_at = now() where q.attempt_id = a.id and q.state = 'open';
    return;
  end if;

  select i.created_by into v_inviter from public.invitations i where i.id = a.invitation_id;
  v_holders := coalesce((select h.waits_for from public.claim_holds h where h.person_id = a.person_id), '{}');
  -- Everyone close who has an account must agree, one who has been removed included: they
  -- are asked, and the claim waits until they are back to answer.
  v_needed := array(select c.person_id from public.person_claims c
                     where c.person_id = any (v_close) and c.person_id <> a.person_id
                       and c.person_id is distinct from v_inviter);

  insert into public.requests (kind, asked_person, about_person, sent_by, attempt_id)
  select 'claim', r, a.person_id, v_inviter, a.id
    from unnest(v_needed) r
   where r <> all (v_holders)
  on conflict (attempt_id, asked_person) where kind = 'claim' do nothing;

  if exists (select 1 from public.requests q where q.attempt_id = a.id and q.state = 'declined')
     or exists (select 1 from public.requests q
                 where q.about_person = a.person_id and q.kind in ('hold', 'relative') and q.state = 'declined') then
    update public.claim_attempts t set state = 'declined', ended_at = now() where t.id = a.id;
    update public.requests q set state = 'withdrawn', answered_at = now() where q.attempt_id = a.id and q.state = 'open';
    return;
  end if;

  if cardinality(v_holders) > 0 then
    return;
  end if;
  if exists (select 1 from unnest(v_needed) r
              where not exists (select 1 from public.requests q
                                 where q.attempt_id = a.id and q.kind = 'claim' and q.asked_person = r and q.state = 'accepted')) then
    return;
  end if;

  -- The role of admin is not handed on with a profile: whoever claims it starts without it.
  delete from public.family_admins f where f.person_id = a.person_id;
  insert into public.person_claims (person_id, user_id) values (a.person_id, a.user_id);
  update public.claim_attempts t set state = 'claimed', ended_at = now() where t.id = a.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Adding a relative, or asking first
-- ---------------------------------------------------------------------------

-- add_relative from the previous migration, with two changes:
--   * every person who gains a close relative and has an account, whether the caller
--     can see them or not, is now also sent a request, so that they can release the hold;
--   * with p_ask set, a person the caller can see who has an account is not a reason
--     to refuse. The new profile is put on hold for them too, and they are asked.
-- With p_ask not set it refuses exactly as before. With p_ask set it refuses when
-- nobody the caller can see needs asking, which says nothing about people the caller
-- cannot see: they are put on hold in both cases.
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
  married boolean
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
    if kind = 'parent' and cardinality(v_parents) >= 2 then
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
  language sql security definer set search_path = ''
as $$
  select private.add_relative_core(false, base_id, kind, given, surname, gender, other_parent_id, deceased, birth_year, birth_month, birth_day, married);
$$;

-- The same as add_relative, for when a person the caller can see has an account and
-- add_relative refuses for that reason. The new profile is added, on hold for each
-- person with an account who would gain a close relative, and each of those the
-- caller can see is asked. Nothing changes for them until they accept: until then the
-- new profile is not in their tree. If one of them says no, the links this made are
-- taken back, and the new profile with them if nothing else was attached to it.
-- Returns the new person's id. See my_sent_requests for how it is going.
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
  married boolean default true
) returns uuid
  language sql security definer set search_path = ''
as $$
  select private.add_relative_core(true, base_id, kind, given, surname, gender, other_parent_id, deceased, birth_year, birth_month, birth_day, married);
$$;

-- ---------------------------------------------------------------------------
-- 4. Invitations
-- ---------------------------------------------------------------------------

-- Make an invitation for a profile that has no account. The caller must be able to act
-- for it: allowed to edit it while no account has claimed it. The code is returned
-- here, once; only a hash of it is kept. An invitation lasts seven days and works once.
-- A new one for the same profile ends the one before it.
-- It is made whether or not the profile is on hold or has relatives with accounts; what
-- those need comes when it is used.
create function public.create_invitation(profile_id uuid)
  returns table (invitation_id uuid, code text, expires_at timestamptz)
  language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := private.viewer();
  v_hex text;
  v_expires timestamptz := now() + interval '7 days';
  v_id uuid;
begin
  for v_round in 1..2 loop
    -- The same refusal whether the profile does not exist, is not in the caller's tree,
    -- is not theirs to act for, or already has an account.
    if private.real_user() is null or v_me is null or profile_id is null or profile_id = v_me
       or not coalesce(private.acts_for(profile_id), false) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    if v_round = 1 then
      perform 1 from public.people p where p.id = create_invitation.profile_id for update;
    end if;
  end loop;

  update public.invitations i set replaced_at = now()
   where i.person_id = create_invitation.profile_id and i.used_at is null and i.replaced_at is null;

  v_hex := replace(gen_random_uuid()::text, '-', '');
  insert into public.invitations (person_id, created_by, code_hash, expires_at)
  values (create_invitation.profile_id, v_me, private.code_hash(v_hex), v_expires)
  returning id into v_id;

  invitation_id := v_id;
  code := substr(v_hex, 1, 8) || '-' || substr(v_hex, 9, 8) || '-' || substr(v_hex, 17, 8) || '-' || substr(v_hex, 25, 8);
  expires_at := v_expires;
  return next;
end;
$$;

-- The invitations the caller made, or may act for, and whether each is still open.
-- The codes are not here: they were shown once, when made.
create function public.my_invitations()
  returns table (invitation_id uuid, profile_id uuid, created_at timestamptz, expires_at timestamptz, state text)
  language sql stable security definer set search_path = ''
as $$
  select i.id, i.person_id, i.created_at, i.expires_at,
         case when i.used_at is not null then 'used'
              when i.replaced_at is not null then 'replaced'
              when i.expires_at <= now() then 'expired'
              else 'open' end
    from public.invitations i
   where private.viewer() is not null
     and i.person_id = any (array(select private.my_tree()))
     and (i.created_by = private.viewer() or private.acts_for(i.person_id))
   order by i.created_at desc, i.id;
$$;

-- Whom a code is for, shown before it is used: the profile's name and who made it.
-- Whoever holds the code is trusted with the name: the person who made it chose to
-- hand it over. An invitation that cannot be used is refused, always the same way.
create function public.preview_invitation(code text)
  returns table (profile_given text, profile_surname text, invited_by_given text, expires_at timestamptz)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_hash bytea := private.code_hash(code);
begin
  if private.real_user() is null or private.viewer() is not null or v_hash is null then
    raise exception 'This invitation cannot be used.' using errcode = '42501';
  end if;
  return query
    select n.given::text, n.surname::text, m.given::text, i.expires_at
      from public.invitations i
      join public.person_identity n on n.person_id = i.person_id
      join public.person_identity m on m.person_id = i.created_by
     where i.code_hash = v_hash
       and i.used_at is null and i.replaced_at is null and i.expires_at > now()
       and not private.is_removed(i.person_id) and not private.is_removed(i.created_by)
       and not exists (select 1 from public.person_claims c where c.person_id = i.person_id)
       and not exists (select 1 from public.claim_attempts a where a.state = 'waiting' and a.person_id = i.person_id);
  if not found then
    raise exception 'This invitation cannot be used.' using errcode = '42501';
  end if;
end;
$$;

-- Use an invitation. The account claims the profile, once everyone who has to agree
-- has agreed: the close relatives who already have accounts, except the one who made
-- the invitation. Returns 'claimed' when that is now, and 'waiting' when someone has to
-- be asked first. my_claim shows how a waiting claim goes.
-- Refused, always the same way, when the code is wrong, used, replaced or out of time,
-- when the profile has an account or another account is waiting for it, and when the
-- caller is a guest, already has a profile, or is already waiting for one.
create function public.redeem_invitation(code text)
  returns table (status text, profile_id uuid)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.real_user();
  v_hash bytea := private.code_hash(code);
  i public.invitations;
  v_attempt uuid;
begin
  -- An account that has claimed anyone, even someone now removed, is not a new account.
  if v_user is null or v_hash is null
     or exists (select 1 from public.person_claims c where c.user_id = v_user) then
    raise exception 'This invitation cannot be used.' using errcode = '42501';
  end if;
  select * into i from public.invitations n where n.code_hash = v_hash for update;
  if not found
     or i.used_at is not null or i.replaced_at is not null or i.expires_at <= now()
     or private.is_removed(i.person_id) or private.is_removed(i.created_by)
     or exists (select 1 from public.person_claims c where c.person_id = i.person_id)
     or exists (select 1 from public.claim_attempts a
                 where a.state = 'waiting' and (a.user_id = v_user or a.person_id = i.person_id)) then
    raise exception 'This invitation cannot be used.' using errcode = '42501';
  end if;

  update public.invitations n set used_at = now(), used_by = v_user where n.id = i.id;
  begin
    insert into public.claim_attempts (invitation_id, person_id, user_id)
    values (i.id, i.person_id, v_user)
    returning id into v_attempt;
  exception when unique_violation then
    -- Two uses at once: the same refusal, with nothing of the table in it.
    raise exception 'This invitation cannot be used.' using errcode = '42501';
  end;
  perform private.settle_claim(v_attempt);

  return query select a.state, a.person_id from public.claim_attempts a where a.id = v_attempt;
end;
$$;

-- How the caller's own claim is going: waiting, claimed, declined or cancelled.
-- It says nothing about who has been asked.
create function public.my_claim()
  returns table (state text, profile_id uuid, started_at timestamptz, ended_at timestamptz)
  language sql stable security definer set search_path = ''
as $$
  select a.state, a.person_id, a.started_at, a.ended_at
    from public.claim_attempts a
   where private.real_user() is not null and a.user_id = private.real_user()
   order by a.started_at desc, a.id
   limit 1;
$$;

-- Give up a waiting claim. The relatives who were asked are not asked any more.
create function public.cancel_claim() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt uuid;
begin
  select a.id into v_attempt from public.claim_attempts a
   where private.real_user() is not null and a.user_id = private.real_user() and a.state = 'waiting' for update;
  if not found then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  update public.claim_attempts a set state = 'cancelled', ended_at = now() where a.id = v_attempt;
  update public.requests q set state = 'withdrawn', answered_at = now() where q.attempt_id = v_attempt and q.state = 'open';
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Changing a marriage between two accounts, by asking
-- ---------------------------------------------------------------------------

-- The same arguments as set_union, for a couple of whom the caller is one partner and
-- the other partner has an account. set_union refuses that; this asks the other
-- partner instead. Nothing changes until they accept, and they can see exactly what
-- is proposed. A divorced or separated couple still cannot be brought back together,
-- and a death cannot be recorded for someone who has an account. A newer request for the
-- same couple from the same person replaces the older one. Returns the request's id.
create function public.ask_to_change_union(
  target_union uuid,
  new_kind public.union_kind,
  new_married_on text default null,
  new_ended_by public.union_end default null,
  new_ended_on text default null,
  new_partner_a_order integer default null,
  new_partner_b_order integer default null
) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  v_a uuid;
  v_b uuid;
  v_other uuid;
  v_was public.union_end;
  v_id uuid;
begin
  for v_round in 1..2 loop
    v_a := null;
    select u.partner_a, u.partner_b, d.ended_by into v_a, v_b, v_was
      from public.unions u join public.union_details d on d.union_id = u.id
     where u.id = target_union;
    -- The same refusal whether the couple does not exist or is not the caller's.
    if private.real_user() is null or v_me is null or v_a is null or v_me not in (v_a, v_b)
       or not coalesce(private.can_see_union_details(target_union), false) then
      raise exception 'You are not allowed to do this.' using errcode = '42501';
    end if;
    if v_round = 1 then
      perform 1 from public.people p where p.id in (v_a, v_b) order by p.id for update;
      perform 1 from public.union_details d where d.union_id = target_union for update;
    end if;
  end loop;

  v_other := case when v_me = v_a then v_b else v_a end;
  if not exists (select 1 from public.person_claims c where c.person_id = v_other) then
    raise exception 'Nobody needs to be asked here. Change it directly.' using errcode = '22023';
  end if;
  if new_kind is null then
    raise exception 'Say whether the two are married or partners.' using errcode = '22023';
  end if;
  if v_was in ('divorce', 'separation') and (new_ended_by is null or new_ended_by = 'death') then
    raise exception 'A couple that has parted cannot be brought back together here.' using errcode = '22023';
  end if;
  if new_ended_by = 'death' then
    raise exception 'A death cannot be recorded for someone who has an account.' using errcode = '22023';
  end if;
  if new_ended_on is not null and new_ended_by is null then
    raise exception 'Say how it ended, or leave the date out.' using errcode = '22023';
  end if;
  if new_ended_by = 'divorce' and new_kind <> 'married' then
    raise exception 'Only a marriage can end in a divorce.' using errcode = '22023';
  end if;
  if new_partner_a_order < 1 or new_partner_b_order < 1 then
    raise exception 'Count marriages from 1.' using errcode = '22023';
  end if;
  -- The dates must be dates; this raises if they are not.
  perform new_married_on::public.partial_date, new_ended_on::public.partial_date;

  update public.requests q set state = 'withdrawn', answered_at = now()
   where q.kind = 'union' and q.union_id = target_union and q.sent_by = v_me and q.state = 'open';
  insert into public.requests (kind, asked_person, sent_by, union_id, payload)
  values ('union', v_other, v_me, target_union, jsonb_build_object(
    'new_kind', new_kind, 'new_married_on', new_married_on, 'new_ended_by', new_ended_by,
    'new_ended_on', new_ended_on, 'new_partner_a_order', new_partner_a_order, 'new_partner_b_order', new_partner_b_order))
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Answering and reading requests
-- ---------------------------------------------------------------------------

-- Accept or decline a request addressed to the caller. Only the person it is
-- addressed to may answer, and only once. The same refusal for a request that is not
-- theirs, one already answered, and one that does not exist.
--   * A hold or a request to add a relative: accepting releases the hold for the caller,
--     so the new profile appears in their tree. Declining leaves it hidden from them;
--     where it was asked on purpose it also takes back what was added.
--   * A claim: accepting is the caller's agreement that the account may claim the
--     profile. One refusal ends the claim.
--   * A change to a marriage: accepting carries it out.
create function public.answer_request(request_id uuid, accept boolean) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  q public.requests;
  v_attempt uuid;
  v_a uuid;
  v_b uuid;
  v_was public.union_end;
  v_new_kind public.union_kind;
  v_new_by public.union_end;
begin
  if private.real_user() is null or v_me is null or request_id is null or accept is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  select * into q from public.requests r
   where r.id = answer_request.request_id and r.asked_person = v_me and r.state = 'open' for update;
  if not found then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;

  if q.kind in ('hold', 'relative') then
    if q.about_person is null then
      update public.requests r set state = 'withdrawn', answered_at = now() where r.id = q.id;
      return;
    end if;
    perform 1 from public.people p where p.id = q.about_person for update;
    update public.requests r
       set state = case when accept then 'accepted' else 'declined' end, answered_at = now()
     where r.id = q.id;
    if accept then
      update public.claim_holds h set waits_for = array_remove(h.waits_for, v_me) where h.person_id = q.about_person;
    elsif q.kind = 'relative' then
      perform private.undo_relative(q.about_person, q.payload);
    end if;
    for v_attempt in
      select a.id from public.claim_attempts a where a.person_id = q.about_person and a.state = 'waiting'
    loop
      perform private.settle_claim(v_attempt);
    end loop;

  elsif q.kind = 'claim' then
    select a.id into v_attempt from public.claim_attempts a where a.id = q.attempt_id and a.state = 'waiting' for update;
    if not found then
      update public.requests r set state = 'withdrawn', answered_at = now() where r.id = q.id;
      return;
    end if;
    update public.requests r
       set state = case when accept then 'accepted' else 'declined' end, answered_at = now()
     where r.id = q.id;
    perform private.settle_claim(v_attempt);

  else
    -- A change to a marriage. Checked again now, because things may have moved since it was asked.
    perform 1 from public.people p where p.id in (v_me, q.sent_by) order by p.id for update;
    select u.partner_a, u.partner_b, d.ended_by into v_a, v_b, v_was
      from public.unions u join public.union_details d on d.union_id = u.id
     where u.id = q.union_id for update of d;
    if v_a is null or q.sent_by is null or not (v_me in (v_a, v_b) and q.sent_by in (v_a, v_b)) then
      update public.requests r set state = 'withdrawn', answered_at = now() where r.id = q.id;
      return;
    end if;
    update public.requests r
       set state = case when accept then 'accepted' else 'declined' end, answered_at = now()
     where r.id = q.id;
    if accept then
      v_new_kind := (q.payload ->> 'new_kind')::public.union_kind;
      v_new_by := (q.payload ->> 'new_ended_by')::public.union_end;
      if v_was in ('divorce', 'separation') and (v_new_by is null or v_new_by = 'death') then
        raise exception 'A couple that has parted cannot be brought back together here.' using errcode = '22023';
      end if;
      update public.union_details d
         set kind = v_new_kind,
             married_on = (q.payload ->> 'new_married_on')::public.partial_date,
             ended_by = v_new_by,
             ended_on = (q.payload ->> 'new_ended_on')::public.partial_date,
             partner_a_order = coalesce((q.payload ->> 'new_partner_a_order')::integer, d.partner_a_order),
             partner_b_order = coalesce((q.payload ->> 'new_partner_b_order')::integer, d.partner_b_order)
       where d.union_id = q.union_id;
    end if;
  end if;
end;
$$;

-- Take back a request the caller made. For a request to add a relative this also takes
-- back what was added, as if the person asked had declined. The same refusal for a
-- request that is not the caller's, one already answered, and one that does not exist.
create function public.withdraw_request(request_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  q public.requests;
begin
  if private.real_user() is null or v_me is null or request_id is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  select * into q from public.requests r
   where r.id = withdraw_request.request_id and r.sent_by = v_me and r.kind in ('relative', 'union')
     and r.state = 'open' and r.asked_person = any (array(select private.my_tree()))
     for update;
  if not found then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  if q.kind = 'relative' and q.about_person is not null then
    perform 1 from public.people p where p.id = q.about_person for update;
    perform private.undo_relative(q.about_person, q.payload);
  end if;
  update public.requests r set state = 'withdrawn', answered_at = now() where r.id = q.id;
end;
$$;

-- The requests addressed to the caller: the open ones, and those answered in the last
-- 30 days. For a request to add a relative, the profile is not named while it is hidden
-- from the caller: they see how it stands to them (child, parent, partner, sibling) and,
-- where they can see them, who added it. Once they accept, the profile is in their tree.
create function public.my_requests()
  returns table (request_id uuid, kind text, state text, relation text, profile_id uuid, union_id uuid,
                 asked_by uuid, detail jsonb, created_at timestamptz)
  language sql stable security definer set search_path = ''
as $$
  select q.id, q.kind, q.state,
         case when q.kind = 'union' then 'partner' else private.relation_of(q.asked_person, q.about_person) end,
         case when q.about_person = any (array(select private.my_tree())) then q.about_person end,
         q.union_id,
         case when q.sent_by = any (array(select private.my_tree())) then q.sent_by end,
         case when q.kind = 'union' then q.payload end,
         q.created_at
    from public.requests q
   where private.viewer() is not null
     and q.asked_person = private.viewer()
     and not private.is_removed(q.about_person)
     and (q.state = 'open' or q.answered_at > now() - interval '30 days')
   order by q.created_at desc, q.id;
$$;

-- The requests the caller made to people they can see, and how each is going.
-- A hold put on a relative for someone the caller cannot see is not here.
create function public.my_sent_requests()
  returns table (request_id uuid, kind text, state text, asked_person uuid, profile_id uuid, union_id uuid, created_at timestamptz)
  language sql stable security definer set search_path = ''
as $$
  select q.id, q.kind, q.state, q.asked_person,
         case when q.about_person = any (array(select private.my_tree())) then q.about_person end,
         q.union_id, q.created_at
    from public.requests q
   where private.viewer() is not null
     and q.sent_by = private.viewer()
     and q.kind in ('relative', 'union')
     and not private.is_removed(q.about_person)
     and q.asked_person = any (array(select private.my_tree()))
   order by q.created_at desc, q.id;
$$;

-- ---------------------------------------------------------------------------
-- 7. Privileges, and no statistics for the new tables
-- ---------------------------------------------------------------------------
-- The new tables stay closed, so there is no private.grant_reading call here: nothing
-- reads them but the functions above.

revoke all on function
  private.real_user(),
  private.is_removed(uuid),
  private.code_hash(text),
  private.relation_of(uuid, uuid),
  private.undo_relative(uuid, jsonb),
  private.settle_claim(uuid),
  private.add_relative_core(boolean, uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean)
from public, anon, authenticated;

revoke all on function
  public.ask_to_add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean),
  public.create_invitation(uuid),
  public.my_invitations(),
  public.preview_invitation(text),
  public.redeem_invitation(text),
  public.my_claim(),
  public.cancel_claim(),
  public.ask_to_change_union(uuid, public.union_kind, text, public.union_end, text, integer, integer),
  public.answer_request(uuid, boolean),
  public.withdraw_request(uuid),
  public.my_requests(),
  public.my_sent_requests()
from public, anon, authenticated;

grant execute on function
  public.ask_to_add_relative(uuid, text, text, text, public.gender, uuid, boolean, integer, integer, integer, boolean),
  public.create_invitation(uuid),
  public.my_invitations(),
  public.preview_invitation(text),
  public.redeem_invitation(text),
  public.my_claim(),
  public.cancel_claim(),
  public.ask_to_change_union(uuid, public.union_kind, text, public.union_end, text, integer, integer),
  public.answer_request(uuid, boolean),
  public.withdraw_request(uuid),
  public.my_requests(),
  public.my_sent_requests()
to authenticated;

select private.keep_no_statistics();
