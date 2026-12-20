-- Open Tree: family blocks, shared by the whole family.
--
-- A block is a frame and a title around one branch of the tree: a couple and the people
-- who hang from them. The tree finds some blocks on its own (a daughter who married into
-- another surname) and needs no row for them. A row here does one of two things:
--
--   * it gives an automatic block a title of the family's own choosing, or
--   * it makes a block an admin asked for, from a couple.
--
-- Everyone in the family reads the same rows, so everyone sees the same blocks and titles.
-- A block holds no details and opens none: who may see what inside it does not change, and a
-- reader sees a row only for people who are already in their own tree. Whether a block is
-- open or folded is each viewer's own choice and is kept in their browser, not here.
--
-- Writing is only through two functions, and only for an admin of the family. Nobody changes
-- the table directly, as with every other table that holds the shape of the tree.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

-- A block hangs from a couple, stored once with the smaller id first as in unions, or from one
-- person. The title is typed by an admin and is shown to the whole family.
create table public.family_blocks (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  anchor_a uuid not null references public.people (id) on delete cascade,
  anchor_b uuid references public.people (id) on delete cascade,
  title text not null,
  created_by uuid references public.people (id) on delete set null,
  created_at timestamptz not null default date_trunc('milliseconds', clock_timestamp()),
  check (anchor_b is null or anchor_a < anchor_b),
  check (title = btrim(title) and char_length(title) between 1 and 80)
);
create unique index family_blocks_anchor
  on public.family_blocks (family_id, anchor_a, coalesce(anchor_b, '00000000-0000-0000-0000-000000000000'::uuid));
create index family_blocks_a on public.family_blocks (anchor_a);
create index family_blocks_b on public.family_blocks (anchor_b) where anchor_b is not null;
create index family_blocks_by on public.family_blocks (created_by) where created_by is not null;
comment on table public.family_blocks is 'A title, and a frame, for one branch of a family''s tree. Written only through rename_family_block and remove_family_block.';

-- Closed first, as every table is. The rule that opens it for reading is below.
alter table public.family_blocks enable row level security;
revoke all on table public.family_blocks from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reading: the members of the family, for people already in their tree
-- ---------------------------------------------------------------------------

create policy "Blocks of my own families, around people in my tree" on public.family_blocks
  for select to authenticated
  using (
    family_id = any (array(select private.my_families()))
    and anchor_a = any (array(select private.my_tree()))
    and (anchor_b is null or anchor_b = any (array(select private.my_tree())))
  );

-- ---------------------------------------------------------------------------
-- 3. Writing: functions that check the caller first
-- ---------------------------------------------------------------------------

-- Are these two a couple? A recorded couple, or two parents of the same child, as the tree draws it.
create function private.is_couple(p_a uuid, p_b uuid) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.unions u where u.partner_a = least(p_a, p_b) and u.partner_b = greatest(p_a, p_b))
      or exists (
        select 1
          from public.parent_links x
          join public.parent_links y on y.child_id = x.child_id
         where x.parent_id = p_a and y.parent_id = p_b and x.kind = 'birth' and y.kind = 'birth'
      );
$$;
revoke all on function private.is_couple(uuid, uuid) from public, anon, authenticated;

-- Name the block of a couple, or of one person when partner_id is empty. Without a row the
-- block has no title of its own (an automatic block is called by its surname), so this makes
-- the row; with one it changes the title. That is also how an admin makes a block from a couple.
--
-- The caller must be an admin of the family. At least one of the two must belong to that family
-- and both must be in the caller's tree, so a removed person or a stranger is never named.
-- A couple must be a couple. One refusal in the same words for all of these, and for a family or a
-- person that does not exist. A title is 1 to 80 characters once trimmed. Returns the block's id.
create function public.rename_family_block(family_id uuid, person_id uuid, partner_id uuid, title text) returns uuid
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  v_title text := btrim(coalesce(rename_family_block.title, ''));
  v_a uuid;
  v_b uuid;
  v_id uuid;
begin
  if private.real_user() is null or v_me is null or family_id is null or person_id is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  -- One change at a time for one family.
  perform 1 from public.families f where f.id = rename_family_block.family_id for update;
  if not exists (select 1 from public.family_admins a where a.family_id = rename_family_block.family_id and a.person_id = v_me)
     or not (rename_family_block.person_id = any (array(select private.my_tree())))
     or (partner_id is not null and not (rename_family_block.partner_id = any (array(select private.my_tree()))))
     or not exists (
       select 1 from public.family_members m
        where m.family_id = rename_family_block.family_id and m.person_id in (rename_family_block.person_id, rename_family_block.partner_id)
     )
     or (partner_id is not null and (partner_id = person_id or not private.is_couple(person_id, partner_id))) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  if char_length(v_title) not between 1 and 80 then
    raise exception 'A block''s name must be between 1 and 80 characters.' using errcode = '22023';
  end if;

  if partner_id is null then
    v_a := person_id;
    v_b := null;
  else
    v_a := least(person_id, partner_id);
    v_b := greatest(person_id, partner_id);
  end if;

  select b.id into v_id
    from public.family_blocks b
   where b.family_id = rename_family_block.family_id and b.anchor_a = v_a and b.anchor_b is not distinct from v_b;
  if v_id is null then
    insert into public.family_blocks (family_id, anchor_a, anchor_b, title, created_by)
    values (rename_family_block.family_id, v_a, v_b, v_title, v_me)
    returning id into v_id;
  else
    update public.family_blocks b set title = v_title where b.id = v_id;
  end if;
  return v_id;
end;
$$;

-- Take a row away: a made block goes, and an automatic block goes back to being called by its
-- surname. An admin of the block's family only. The same refusal for a block that does not
-- exist, or that the caller may not read.
create function public.remove_family_block(block_id uuid) returns void
  language plpgsql security definer set search_path = ''
as $$
declare
  v_me uuid := private.viewer();
  v_family uuid;
begin
  if private.real_user() is null or v_me is null or block_id is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  select b.family_id into v_family from public.family_blocks b where b.id = remove_family_block.block_id;
  if v_family is null then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  perform 1 from public.families f where f.id = v_family for update;
  if not exists (select 1 from public.family_admins a where a.family_id = v_family and a.person_id = v_me)
     or not exists (
       select 1 from public.family_blocks b
        where b.id = remove_family_block.block_id
          and b.anchor_a = any (array(select private.my_tree()))
          and (b.anchor_b is null or b.anchor_b = any (array(select private.my_tree())))
     ) then
    raise exception 'You are not allowed to do this.' using errcode = '42501';
  end if;
  delete from public.family_blocks b where b.id = remove_family_block.block_id;
end;
$$;

revoke all on function public.rename_family_block(uuid, uuid, uuid, text), public.remove_family_block(uuid) from public, anon, authenticated;
grant execute on function public.rename_family_block(uuid, uuid, uuid, text), public.remove_family_block(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Privileges and statistics, as for every table
-- ---------------------------------------------------------------------------

select private.grant_reading('public.family_blocks');
select private.keep_no_statistics();
