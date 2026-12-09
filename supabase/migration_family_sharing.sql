-- Family sharing: invitation links, family members, read access to a shared pet.
-- Additive. Not applied by this file's presence. Do not run against production
-- without explicit approval. Rollback: supabase/rollback_family_sharing.sql.
-- Works before or after supabase/migration_pet_walks.sql (either order).
--
-- Model
-- * The owner stays only in soul_trace_pets.owner_user_id. Existing pets are untouched.
-- * pet_members lists family members. Removing a member keeps the row with
--   removed_at set, so walks they recorded still show their chosen name.
-- * pet_invitations stores only a SHA-256 hash of each link's token. A link is
--   single use, valid 7 days, and can be revoked.
-- * Nobody gets table privileges on pet_members or pet_invitations. Every change
--   goes through the security definer functions below, which check the caller,
--   lock the pet row (so concurrent acceptances cannot pass the member limit),
--   and use the database clock.
-- * Family members get READ access only: the pet row, pet-first timeline entries
--   and assets, and that pet's pet-first photos/videos in storage. Every existing
--   write policy stays owner-only. Letters, Polaroids, legacy life archive, mood
--   journal, Beam scenes and purchases are unchanged (owner-only).

create table if not exists public.pet_members (
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'family' check (role = 'family'),
  display_name text not null check (
    char_length(btrim(display_name)) between 1 and 30 and display_name !~ '[[:cntrl:]]'
  ),
  invited_by uuid references auth.users (id) on delete set null,
  invitation_id uuid,
  joined_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references auth.users (id) on delete set null,
  primary key (pet_id, user_id)
);

create index if not exists pet_members_active_user_idx
  on public.pet_members (user_id) where removed_at is null;

create table if not exists public.pet_invitations (
  invitation_id uuid primary key default gen_random_uuid(),
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  constraint pet_invitations_one_outcome check (accepted_at is null or revoked_at is null),
  constraint pet_invitations_expiry check (expires_at > created_at)
);

create index if not exists pet_invitations_pet_idx
  on public.pet_invitations (pet_id, created_at desc);

alter table public.pet_members enable row level security;
alter table public.pet_invitations enable row level security;
revoke all on table public.pet_members from public, anon, authenticated;
revoke all on table public.pet_invitations from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------

create or replace function public.is_pet_member(p_pet_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.pet_members members
    where members.pet_id = p_pet_id
      and members.user_id = auth.uid()
      and members.removed_at is null
  );
$$;

-- The single access rule used by walks (and any later pet-scoped feature).
create or replace function public.can_access_pet(p_pet_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.soul_trace_pets pets
      where pets.pet_id = p_pet_id and pets.owner_user_id = auth.uid()
    )
    or public.is_pet_member(p_pet_id)
  );
$$;

-- 'owner', 'family', or null when the caller has no access.
create or replace function public.pet_access_role(p_pet_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then null
    when exists (
      select 1 from public.soul_trace_pets pets
      where pets.pet_id = p_pet_id and pets.owner_user_id = auth.uid()
    ) then 'owner'
    when public.is_pet_member(p_pet_id) then 'family'
    else null
  end;
$$;

-- Pets shared with the caller (not the caller's own pets).
create or replace function public.list_shared_pets()
returns table (pet_id uuid, display_name text, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select members.pet_id, members.display_name, members.joined_at
  from public.pet_members members
  where members.user_id = auth.uid() and members.removed_at is null
  order by members.joined_at desc;
$$;

-- Everyone who has or had access to the pet, to name who recorded a walk.
-- Only for callers who can access the pet. No emails or other account data.
create or replace function public.pet_people(p_pet_id uuid)
returns table (user_id uuid, display_name text, role text, active boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select pets.owner_user_id, null::text, 'owner'::text, true
  from public.soul_trace_pets pets
  where pets.pet_id = p_pet_id and public.can_access_pet(p_pet_id)
  union all
  select members.user_id, members.display_name, 'family'::text, members.removed_at is null
  from public.pet_members members
  where members.pet_id = p_pet_id and public.can_access_pet(p_pet_id);
$$;

-- Storage objects are named <owner id>/<pet id>/pet-first/... (also their
-- thumbnail, display and poster copies). A member may read that pet's files,
-- and only when the first folder really is the pet's owner.
create or replace function public.can_read_pet_media(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_parts text[] := storage.foldername(p_name);
  v_pet uuid;
begin
  if coalesce(array_length(v_parts, 1), 0) < 3 or v_parts[3] <> 'pet-first' then
    return false;
  end if;
  if v_parts[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_pet := v_parts[2]::uuid;
  return public.is_pet_member(v_pet) and exists (
    select 1 from public.soul_trace_pets pets
    where pets.pet_id = v_pet and pets.owner_user_id::text = v_parts[1]
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Read access for family members (select only; owner write policies unchanged)
-- ---------------------------------------------------------------------------

drop policy if exists "Family can read shared pets" on public.soul_trace_pets;
create policy "Family can read shared pets"
on public.soul_trace_pets for select to authenticated
using (public.is_pet_member(pet_id));

drop policy if exists "Family can read shared pet timeline entries" on public.pet_timeline_entries;
create policy "Family can read shared pet timeline entries"
on public.pet_timeline_entries for select to authenticated
using (public.is_pet_member(pet_id));

drop policy if exists "Family can read shared pet timeline assets" on public.pet_timeline_assets;
create policy "Family can read shared pet timeline assets"
on public.pet_timeline_assets for select to authenticated
using (public.is_pet_member(pet_id));

drop policy if exists "Family can read shared pet media" on storage.objects;
create policy "Family can read shared pet media"
on storage.objects for select to authenticated
using (
  bucket_id in ('life-archive-photos', 'life-archive-videos')
  and public.can_read_pet_media(name)
);

-- ---------------------------------------------------------------------------
-- Family overview, invitations and membership changes
-- ---------------------------------------------------------------------------

-- Members (and, for the owner, pending invitations). Member user ids are given
-- only to the owner, who needs them to remove someone.
create or replace function public.pet_family(p_pet_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text := public.pet_access_role(p_pet_id);
  v_members jsonb;
  v_invitations jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if v_role is null then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id', case when v_role = 'owner' then members.user_id else null end,
    'display_name', members.display_name,
    'joined_at', members.joined_at,
    'is_me', members.user_id = auth.uid()
  ) order by members.joined_at), '[]'::jsonb)
  into v_members
  from public.pet_members members
  where members.pet_id = p_pet_id and members.removed_at is null;

  if v_role = 'owner' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'invitation_id', invitations.invitation_id,
      'created_at', invitations.created_at,
      'expires_at', invitations.expires_at
    ) order by invitations.created_at desc), '[]'::jsonb)
    into v_invitations
    from public.pet_invitations invitations
    where invitations.pet_id = p_pet_id
      and invitations.accepted_at is null
      and invitations.revoked_at is null
      and invitations.expires_at > now();
  end if;

  return jsonb_build_object(
    'role', v_role,
    'members', v_members,
    'invitations', v_invitations,
    'member_limit', 10,
    'invitation_limit', 5
  );
end;
$$;

-- Owner only. Returns the link token once; only its hash is stored.
create or replace function public.create_pet_invitation(p_pet_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_token text;
  v_invitation public.pet_invitations;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  -- Lock the pet so limits are checked against a stable count.
  select pets.owner_user_id into v_owner
  from public.soul_trace_pets pets
  where pets.pet_id = p_pet_id
  for update;
  if v_owner is null or v_owner <> auth.uid() then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.pet_members members
      where members.pet_id = p_pet_id and members.removed_at is null) >= 10 then
    raise exception 'member_limit' using errcode = '23514';
  end if;
  if (select count(*) from public.pet_invitations invitations
      where invitations.pet_id = p_pet_id
        and invitations.accepted_at is null
        and invitations.revoked_at is null
        and invitations.expires_at > now()) >= 5 then
    raise exception 'invitation_limit' using errcode = '23514';
  end if;

  -- 64 hex characters from two random v4 UUIDs (244 random bits).
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.pet_invitations (pet_id, created_by, token_hash)
  values (p_pet_id, auth.uid(), sha256(convert_to(v_token, 'UTF8')))
  returning * into v_invitation;

  return jsonb_build_object(
    'invitation_id', v_invitation.invitation_id,
    'token', v_token,
    'expires_at', v_invitation.expires_at
  );
end;
$$;

-- What a signed-in person holding a link may see before accepting: the pet's
-- name and status only. Every unusable link answers the same 'invalid'.
create or replace function public.preview_pet_invitation(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_invitation public.pet_invitations;
  v_pet record;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_invitation from public.pet_invitations invitations
  where invitations.token_hash = sha256(convert_to(p_token, 'UTF8'));
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  select pets.pet_id, pets.pet_name, pets.life_status, pets.owner_user_id into v_pet
  from public.soul_trace_pets pets where pets.pet_id = v_invitation.pet_id;
  if v_pet.owner_user_id = auth.uid() or public.is_pet_member(v_invitation.pet_id) then
    return jsonb_build_object('status', 'already_member', 'pet_id', v_pet.pet_id, 'life_status', v_pet.life_status);
  end if;
  if v_invitation.accepted_at is not null or v_invitation.revoked_at is not null or v_invitation.expires_at <= now() then
    return jsonb_build_object('status', 'invalid');
  end if;
  return jsonb_build_object('status', 'valid', 'pet_name', v_pet.pet_name, 'life_status', v_pet.life_status);
end;
$$;

-- Accept a link with the member's chosen name. Locks the invitation, then the
-- pet, so a link is used once and the member limit holds under concurrency.
create or replace function public.accept_pet_invitation(p_token text, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_display_name, ''));
  v_invitation public.pet_invitations;
  v_owner uuid;
  v_status text;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if char_length(v_name) not between 1 and 30 or v_name ~ '[[:cntrl:]]' then
    raise exception 'invalid_display_name' using errcode = '22023';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'invitation_invalid' using errcode = 'P0002';
  end if;

  select * into v_invitation from public.pet_invitations invitations
  where invitations.token_hash = sha256(convert_to(p_token, 'UTF8'))
  for update;
  if not found then
    raise exception 'invitation_invalid' using errcode = 'P0002';
  end if;

  select pets.owner_user_id, pets.life_status into v_owner, v_status
  from public.soul_trace_pets pets
  where pets.pet_id = v_invitation.pet_id
  for update;

  -- The owner or a current member keeps their access; the link stays unused.
  if v_owner = v_uid or exists (
    select 1 from public.pet_members members
    where members.pet_id = v_invitation.pet_id and members.user_id = v_uid and members.removed_at is null
  ) then
    return jsonb_build_object('status', 'already_member', 'pet_id', v_invitation.pet_id, 'life_status', v_status);
  end if;

  if v_invitation.accepted_at is not null or v_invitation.revoked_at is not null or v_invitation.expires_at <= now() then
    raise exception 'invitation_invalid' using errcode = 'P0002';
  end if;
  if (select count(*) from public.pet_members members
      where members.pet_id = v_invitation.pet_id and members.removed_at is null) >= 10 then
    raise exception 'member_limit' using errcode = '23514';
  end if;

  insert into public.pet_members (pet_id, user_id, role, display_name, invited_by, invitation_id)
  values (v_invitation.pet_id, v_uid, 'family', v_name, v_invitation.created_by, v_invitation.invitation_id)
  on conflict (pet_id, user_id) do update
    set display_name = excluded.display_name,
        invited_by = excluded.invited_by,
        invitation_id = excluded.invitation_id,
        joined_at = now(),
        removed_at = null,
        removed_by = null;

  update public.pet_invitations
  set accepted_by = v_uid, accepted_at = now()
  where invitation_id = v_invitation.invitation_id;

  return jsonb_build_object('status', 'joined', 'pet_id', v_invitation.pet_id, 'life_status', v_status);
end;
$$;

-- Owner only. A used or already revoked link is left as it is.
create or replace function public.revoke_pet_invitation(p_pet_id uuid, p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if public.pet_access_role(p_pet_id) is distinct from 'owner' then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  update public.pet_invitations
  set revoked_at = now(), revoked_by = auth.uid()
  where invitation_id = p_invitation_id
    and pet_id = p_pet_id
    and accepted_at is null
    and revoked_at is null;
  return jsonb_build_object('revoked', found);
end;
$$;

-- The owner removes a member, or a member leaves (p_user_id = themselves).
-- Access ends at once; their walks keep their name.
create or replace function public.remove_pet_member(p_pet_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  select pets.owner_user_id into v_owner
  from public.soul_trace_pets pets
  where pets.pet_id = p_pet_id
  for update;
  if v_owner is null or (v_owner <> auth.uid() and p_user_id <> auth.uid()) then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  if v_owner <> auth.uid() and not public.is_pet_member(p_pet_id) then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  update public.pet_members
  set removed_at = now(), removed_by = auth.uid()
  where pet_id = p_pet_id and user_id = p_user_id and removed_at is null;
  return jsonb_build_object('removed', found);
end;
$$;

revoke all on function public.is_pet_member(uuid) from public, anon;
revoke all on function public.can_access_pet(uuid) from public, anon;
revoke all on function public.pet_access_role(uuid) from public, anon;
revoke all on function public.list_shared_pets() from public, anon;
revoke all on function public.pet_people(uuid) from public, anon;
revoke all on function public.can_read_pet_media(text) from public, anon;
revoke all on function public.pet_family(uuid) from public, anon;
revoke all on function public.create_pet_invitation(uuid) from public, anon;
revoke all on function public.preview_pet_invitation(text) from public, anon;
revoke all on function public.accept_pet_invitation(text, text) from public, anon;
revoke all on function public.revoke_pet_invitation(uuid, uuid) from public, anon;
revoke all on function public.remove_pet_member(uuid, uuid) from public, anon;

grant execute on function public.is_pet_member(uuid) to authenticated;
grant execute on function public.can_access_pet(uuid) to authenticated;
grant execute on function public.pet_access_role(uuid) to authenticated;
grant execute on function public.list_shared_pets() to authenticated;
grant execute on function public.pet_people(uuid) to authenticated;
grant execute on function public.can_read_pet_media(text) to authenticated;
grant execute on function public.pet_family(uuid) to authenticated;
grant execute on function public.create_pet_invitation(uuid) to authenticated;
grant execute on function public.preview_pet_invitation(text) to authenticated;
grant execute on function public.accept_pet_invitation(text, text) to authenticated;
grant execute on function public.revoke_pet_invitation(uuid, uuid) to authenticated;
grant execute on function public.remove_pet_member(uuid, uuid) to authenticated;
