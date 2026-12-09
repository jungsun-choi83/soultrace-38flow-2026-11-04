-- Rollback for migration_account_display_name.sql.
-- Restores pet_people and pet_family exactly as migration_family_sharing.sql
-- defines them, then removes the account name functions and column.

drop function if exists public.set_account_display_name(text);
drop function if exists public.account_display_name();

do $rollback$
begin
  if to_regprocedure('public.pet_people(uuid)') is not null then
    execute $fn$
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
$$
    $fn$;
  end if;
  if to_regprocedure('public.pet_family(uuid)') is not null then
    execute $fn$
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
$$
    $fn$;
  end if;
end
$rollback$;

alter table public.soul_trace_owners drop constraint if exists soul_trace_owners_display_name_check;
alter table public.soul_trace_owners drop column if exists display_name;
