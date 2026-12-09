-- Account display name: one name per account, set in Settings, shown to family
-- in Family Sharing and in shared walk history.
--
-- Apply AFTER migration_family_sharing.sql (it replaces pet_people and
-- pet_family with versions that also return the owner's name). Re-running
-- migration_family_sharing.sql afterwards restores the versions without the
-- owner's name: re-run this file after it.
--
-- Rollback: rollback_account_display_name.sql

do $$
begin
  if to_regprocedure('public.pet_people(uuid)') is null or to_regprocedure('public.pet_family(uuid)') is null then
    raise exception 'Apply migration_family_sharing.sql before migration_account_display_name.sql';
  end if;
end
$$;

-- Same rule as the per-pet family name: 1 to 30 characters, no control characters.
alter table public.soul_trace_owners add column if not exists display_name text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.soul_trace_owners'::regclass
       and conname = 'soul_trace_owners_display_name_check'
  ) then
    alter table public.soul_trace_owners
      add constraint soul_trace_owners_display_name_check check (
        display_name is null
        or (char_length(btrim(display_name)) between 1 and 30 and display_name !~ '[[:cntrl:]]')
      );
  end if;
end
$$;

-- The caller's own name, or null when not set.
create or replace function public.account_display_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select owners.display_name
  from public.soul_trace_owners owners
  where owners.user_id = auth.uid();
$$;

-- Set or clear (null or blank) the caller's own name. Creates the account row
-- if needed, exactly as ensure_soul_trace_owner() does, so a family member who
-- owns no pet can still have a name.
create or replace function public.set_account_display_name(p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := nullif(btrim(coalesce(p_display_name, '')), '');
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if v_name is not null and (char_length(v_name) > 30 or v_name ~ '[[:cntrl:]]') then
    raise exception 'invalid_display_name' using errcode = '22023';
  end if;

  insert into public.soul_trace_owners (user_id, display_name)
  values (v_uid, v_name)
  on conflict (user_id) do update set display_name = excluded.display_name;

  return v_name;
end;
$$;

-- Walk history: the owner's row now carries the owner's account name.
-- Only people who can access the pet get any row (unchanged).
create or replace function public.pet_people(p_pet_id uuid)
returns table (user_id uuid, display_name text, role text, active boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select pets.owner_user_id, owners.display_name, 'owner'::text, true
  from public.soul_trace_pets pets
  left join public.soul_trace_owners owners on owners.user_id = pets.owner_user_id
  where pets.pet_id = p_pet_id and public.can_access_pet(p_pet_id)
  union all
  select members.user_id, members.display_name, 'family'::text, members.removed_at is null
  from public.pet_members members
  where members.pet_id = p_pet_id and public.can_access_pet(p_pet_id);
$$;

-- Family Sharing: as before, plus 'owner_name' (the owner's account name only;
-- never their email or account id).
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
  v_owner_name text;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if v_role is null then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;

  select owners.display_name
  into v_owner_name
  from public.soul_trace_pets pets
  left join public.soul_trace_owners owners on owners.user_id = pets.owner_user_id
  where pets.pet_id = p_pet_id;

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
    'owner_name', v_owner_name,
    'members', v_members,
    'invitations', v_invitations,
    'member_limit', 10,
    'invitation_limit', 5
  );
end;
$$;

revoke all on function public.account_display_name() from public, anon;
revoke all on function public.set_account_display_name(text) from public, anon;
revoke all on function public.pet_people(uuid) from public, anon;
revoke all on function public.pet_family(uuid) from public, anon;
grant execute on function public.account_display_name() to authenticated;
grant execute on function public.set_account_display_name(text) to authenticated;
grant execute on function public.pet_people(uuid) to authenticated;
grant execute on function public.pet_family(uuid) to authenticated;
