-- Open Tree: an account that started a tree of its own may still use an invitation.
--
-- Someone who signs in, finds nobody linked to them and starts a tree (start_family) is a
-- tree of one. If their family then sends a code, they should be able to use it. Until
-- now redeem_invitation refused every account that had claimed anyone.
--
-- A solo account is one whose claimed person is not removed, has no parents or children
-- by link, no couple, and shares no family with anyone else. Such an account may preview
-- and redeem a code. When the claim goes through (immediately, or once the relatives
-- have agreed) the account lets go of the solo person and claims the invited one. The
-- solo person, their family and its admin role are not deleted: they stay as they were,
-- with no account on them.
--
-- An account with a real linked person (anyone with a relative, a couple, or a family
-- member besides themselves) is refused exactly as before, with the same message. An
-- account that is waiting for a claim is refused a second code, as before.
--
-- Changed: private.settle_claim, public.preview_invitation, public.redeem_invitation.
-- New: private.solo_person. Names, arguments and answers of the public functions are as
-- they were.

-- The person this account started and nobody else is linked to, or null.
create function private.solo_person(p_user uuid) returns uuid
  language sql stable security definer set search_path = ''
as $$
  select c.person_id
    from public.person_claims c
   where c.user_id = p_user
     and not exists (select 1 from public.removed_people r where r.person_id = c.person_id)
     and not exists (select 1 from public.parent_links l where c.person_id in (l.child_id, l.parent_id))
     and not exists (select 1 from public.unions u where c.person_id in (u.partner_a, u.partner_b))
     and not exists (select 1 from public.family_members m
                       join public.family_members o on o.family_id = m.family_id and o.person_id <> m.person_id
                      where m.person_id = c.person_id)
     and not exists (select 1 from public.claim_holds h where h.person_id = c.person_id);
$$;

revoke all on function private.solo_person(uuid) from public, anon, authenticated;

-- settle_claim as it was, with two changes: an account that has only a solo person may
-- claim, and it lets go of the solo person when it does.
create or replace function private.settle_claim(p_attempt uuid) returns void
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

  if a.person_id is not null then
    loop
      v_close := array(select c.person_id from private.tree_of_core(a.person_id, false) c where c.near <= 1);
      exit when v_close <@ v_locked;
      perform 1 from public.people p where p.id = any (v_close) order by p.id for update;
      v_locked := v_locked || v_close;
    end loop;
  end if;

  if a.person_id is null or private.is_removed(a.person_id)
     or exists (select 1 from public.person_claims c where c.person_id = a.person_id)
     or exists (select 1 from public.person_claims c
                 where c.user_id = a.user_id and c.person_id is distinct from private.solo_person(a.user_id)) then
    update public.claim_attempts t set state = 'cancelled', ended_at = now() where t.id = a.id;
    update public.requests q set state = 'withdrawn', answered_at = now() where q.attempt_id = a.id and q.state = 'open';
    return;
  end if;

  select i.created_by into v_inviter from public.invitations i where i.id = a.invitation_id;
  v_holders := coalesce((select h.waits_for from public.claim_holds h where h.person_id = a.person_id), '{}');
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

  delete from public.family_admins f where f.person_id = a.person_id;
  -- One account, one person: the solo person is let go, not deleted.
  delete from public.person_claims c where c.user_id = a.user_id;
  insert into public.person_claims (person_id, user_id) values (a.person_id, a.user_id);
  update public.claim_attempts t set state = 'claimed', ended_at = now() where t.id = a.id;
end;
$$;

create or replace function public.preview_invitation(code text)
  returns table (profile_given text, profile_surname text, invited_by_given text, expires_at timestamptz)
  language plpgsql security definer set search_path = ''
as $$
declare
  v_hash bytea := private.code_hash(code);
begin
  perform private.expire_claims();
  if private.real_user() is null or v_hash is null
     or (private.viewer() is not null and private.solo_person(private.real_user()) is null) then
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
  -- An account that has claimed anyone, even someone now removed, is not a new account,
  -- unless the only person it has claimed is a tree of one that it started itself.
  if v_user is null or v_hash is null
     or exists (select 1 from public.person_claims c
                 where c.user_id = v_user and c.person_id is distinct from private.solo_person(v_user)) then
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
    raise exception 'This invitation cannot be used.' using errcode = '42501';
  end;
  perform private.settle_claim(v_attempt);

  return query select a.state, a.person_id from public.claim_attempts a where a.id = v_attempt;
end;
$$;
