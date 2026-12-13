-- Open Tree, phase 1: a claim that nobody has finished answering runs out.
--
-- A claim waits for every close relative who has an account to agree (see
-- 20261214000000_invitations_and_requests.sql). Until now it waited until the account
-- gave up. Now it ends 28 days after it started, as 'expired', exactly as a refusal
-- ends one: the relatives' open questions are taken back, the account is free to use
-- another code, and the family can make a new invitation for the profile, which sends
-- the question again.
--
-- Nobody runs a clock for this, so a waiting claim is ended the next time anything
-- that depends on it is used: using or previewing a code, answering a request, giving a
-- claim up. The two functions that only read, my_claim and my_requests, do not wait for
-- that: they already say 'expired', and leave the old question out, so what anyone reads
-- is the same whether or not the ending has been written down yet.
--
-- Nothing else changes. The functions below keep their names, arguments and answers;
-- each of the first four gains the single line `perform private.expire_claims();`.

-- ---------------------------------------------------------------------------
-- 1. The new state, and how long a claim lasts
-- ---------------------------------------------------------------------------

alter table public.claim_attempts drop constraint claim_attempts_state_check;
alter table public.claim_attempts
  add constraint claim_attempts_state_check check (state in ('waiting', 'claimed', 'declined', 'cancelled', 'expired'));

create function private.claim_lifetime() returns interval
  language sql immutable set search_path = ''
as $$ select interval '28 days'; $$;

-- Ends every waiting claim that has run out, and takes back the questions it still had open.
create function private.expire_claims() returns void
  language plpgsql security definer set search_path = ''
as $$
begin
  with ended as (
    update public.claim_attempts a
       set state = 'expired', ended_at = a.started_at + private.claim_lifetime()
     where a.state = 'waiting' and a.started_at <= now() - private.claim_lifetime()
    returning a.id
  )
  update public.requests q set state = 'withdrawn', answered_at = now()
   where q.state = 'open' and q.attempt_id in (select e.id from ended e);
end;
$$;

revoke all on function private.claim_lifetime(), private.expire_claims() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The functions that use or answer a claim end the ones that have run out first
-- ---------------------------------------------------------------------------

create or replace function public.preview_invitation(code text)
  returns table (profile_given text, profile_surname text, invited_by_given text, expires_at timestamptz)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_hash bytea := private.code_hash(code);
begin
  perform private.expire_claims();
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

create or replace function public.redeem_invitation(code text)
  returns table (status text, profile_id uuid)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := private.real_user();
  v_hash bytea := private.code_hash(code);
  i public.invitations;
  v_attempt uuid;
begin
  perform private.expire_claims();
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

create or replace function public.cancel_claim() returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_attempt uuid;
begin
  perform private.expire_claims();
  select a.id into v_attempt from public.claim_attempts a
   where private.real_user() is not null and a.user_id = private.real_user() and a.state = 'waiting' for update;
  if not found then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  update public.claim_attempts a set state = 'cancelled', ended_at = now() where a.id = v_attempt;
  update public.requests q set state = 'withdrawn', answered_at = now() where q.attempt_id = v_attempt and q.state = 'open';
end;
$$;

create or replace function public.answer_request(request_id uuid, accept boolean) returns void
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
  perform private.expire_claims();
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

-- ---------------------------------------------------------------------------
-- 3. The functions that only read
-- ---------------------------------------------------------------------------

-- How the caller's own claim is going: waiting, claimed, declined, cancelled or expired.
-- It says nothing about who has been asked.
create or replace function public.my_claim()
  returns table (state text, profile_id uuid, started_at timestamptz, ended_at timestamptz)
  language sql stable security definer set search_path = ''
as $$
  select case when a.state = 'waiting' and a.started_at <= now() - private.claim_lifetime() then 'expired' else a.state end,
         a.person_id,
         a.started_at,
         case when a.state = 'waiting' and a.started_at <= now() - private.claim_lifetime()
              then a.started_at + private.claim_lifetime() else a.ended_at end
    from public.claim_attempts a
   where private.real_user() is not null and a.user_id = private.real_user()
   order by a.started_at desc, a.id
   limit 1;
$$;

-- The requests addressed to the caller: the open ones, and those answered in the last
-- 30 days. A question put for a claim that has run out is no longer open.
create or replace function public.my_requests()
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
     and not (q.state = 'open' and q.kind = 'claim'
              and exists (select 1 from public.claim_attempts a
                           where a.id = q.attempt_id and a.state = 'waiting'
                             and a.started_at <= now() - private.claim_lifetime()))
   order by q.created_at desc, q.id;
$$;

select private.keep_no_statistics();
