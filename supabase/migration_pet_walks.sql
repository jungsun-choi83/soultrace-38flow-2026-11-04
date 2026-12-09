-- Pet walks: manual Start Walk / End Walk for a living pet.
-- Additive. Not applied by this file's presence. Do not run against production
-- without explicit approval. Rollback: supabase/rollback_pet_walks.sql.
--
-- Design notes
-- * Times come from the database clock only. Users never write started_at or
--   ended_at: the table has no insert/update grants, and the two security
--   definer functions below are the only way to start or end a walk.
-- * At most one active (ended_at is null) walk per pet, enforced by a partial
--   unique index, so double taps, two tabs or two devices cannot start a second.
-- * started_by_user_id / ended_by_user_id record who pressed the button.
--   owner_user_id is always the pet's owner, also when a family member walks.
-- * public.can_access_pet() is the single access rule. Today it is "the signed-in
--   user owns the pet". Family sharing later changes only this function.
-- * Collar measurements land in pet_walk_activity (written by the server with the
--   service role only, never by the browser). Until they arrive a walk keeps
--   activity_sync_status = 'pending'. No measurement is ever invented.

create table if not exists public.pet_walk_sessions (
  walk_id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.soul_trace_owners (user_id) on delete cascade,
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  started_by_user_id uuid references auth.users (id) on delete set null,
  ended_by_user_id uuid references auth.users (id) on delete set null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer generated always as (
    case when ended_at is null then null
    else floor(extract(epoch from (ended_at - started_at)))::integer end
  ) stored,
  source text not null default 'manual' check (source in ('manual', 'collar')),
  device_id text check (device_id is null or char_length(btrim(device_id)) between 1 and 120),
  activity_sync_status text not null default 'pending'
    check (activity_sync_status in ('pending', 'synced', 'unavailable')),
  activity_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pet_walk_sessions_end_after_start check (ended_at is null or ended_at >= started_at),
  constraint pet_walk_sessions_ended_by check (ended_at is not null or ended_by_user_id is null),
  constraint pet_walk_sessions_synced_at check (
    (activity_sync_status = 'synced') = (activity_synced_at is not null)
  )
);

create unique index if not exists pet_walk_sessions_one_active_per_pet
  on public.pet_walk_sessions (pet_id) where ended_at is null;
create index if not exists pet_walk_sessions_pet_idx
  on public.pet_walk_sessions (pet_id, started_at desc);
create index if not exists pet_walk_sessions_owner_idx
  on public.pet_walk_sessions (owner_user_id, started_at desc);

-- Collar measurements for one walk. Empty until real Collar sync exists.
create table if not exists public.pet_walk_activity (
  walk_id uuid primary key references public.pet_walk_sessions (walk_id) on delete cascade,
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  device_id text not null check (char_length(btrim(device_id)) between 1 and 120),
  measured_from timestamptz not null,
  measured_to timestamptz not null,
  step_count integer check (step_count is null or step_count >= 0),
  distance_meters numeric(10, 1) check (distance_meters is null or distance_meters >= 0),
  active_seconds integer check (active_seconds is null or active_seconds >= 0),
  received_at timestamptz not null default now(),
  constraint pet_walk_activity_range check (measured_to >= measured_from)
);

-- The one access rule for pet-scoped walk data. Created here only when it does
-- not exist yet: if migration_family_sharing.sql ran first, its owner-or-family
-- version is kept instead of being replaced by this owner-only one.
do $$
begin
  if to_regprocedure('public.can_access_pet(uuid)') is null then
    execute $fn$
      create function public.can_access_pet(p_pet_id uuid)
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select auth.uid() is not null and exists (
          select 1 from public.soul_trace_pets pets
          where pets.pet_id = p_pet_id
            and pets.owner_user_id = auth.uid()
        );
      $body$
    $fn$;
  end if;
end $$;

revoke all on function public.can_access_pet(uuid) from public, anon;
grant execute on function public.can_access_pet(uuid) to authenticated;

alter table public.pet_walk_sessions enable row level security;
alter table public.pet_walk_activity enable row level security;

drop policy if exists "Pet carers can read walks" on public.pet_walk_sessions;
create policy "Pet carers can read walks"
on public.pet_walk_sessions for select to authenticated
using (public.can_access_pet(pet_id));

drop policy if exists "Pet carers can read walk activity" on public.pet_walk_activity;
create policy "Pet carers can read walk activity"
on public.pet_walk_activity for select to authenticated
using (public.can_access_pet(pet_id));

revoke all on table public.pet_walk_sessions from public, anon, authenticated;
revoke all on table public.pet_walk_activity from public, anon, authenticated;
grant select on table public.pet_walk_sessions to authenticated;
grant select on table public.pet_walk_activity to authenticated;

-- Start a walk for a living pet. Returns the new walk, or the walk already in
-- progress for that pet (already_active = true) instead of starting a second.
create or replace function public.start_pet_walk(p_pet_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_status text;
  v_walk public.pet_walk_sessions;
  v_created boolean := false;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.can_access_pet(p_pet_id) then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  select pets.owner_user_id, pets.life_status into v_owner, v_status
  from public.soul_trace_pets pets
  where pets.pet_id = p_pet_id;
  if v_status is distinct from 'living' then
    raise exception 'pet_not_living' using errcode = '22023';
  end if;

  insert into public.pet_walk_sessions (owner_user_id, pet_id, started_by_user_id, source)
  values (v_owner, p_pet_id, auth.uid(), 'manual')
  on conflict (pet_id) where ended_at is null do nothing
  returning * into v_walk;
  v_created := found;

  if not v_created then
    select * into v_walk from public.pet_walk_sessions walks
    where walks.pet_id = p_pet_id and walks.ended_at is null;
  end if;

  return to_jsonb(v_walk) || jsonb_build_object('already_active', not v_created, 'server_now', now());
end;
$$;

-- End the pet's walk. Ending a walk that already ended returns it unchanged
-- (already_ended = true), so a repeated tap never moves its end time.
create or replace function public.end_pet_walk(p_pet_id uuid, p_walk_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_walk public.pet_walk_sessions;
  v_ended boolean := false;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.can_access_pet(p_pet_id) then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;

  update public.pet_walk_sessions walks
  set ended_at = now(), ended_by_user_id = auth.uid(), updated_at = now()
  where walks.walk_id = p_walk_id and walks.pet_id = p_pet_id and walks.ended_at is null
  returning * into v_walk;
  v_ended := found;

  if not v_ended then
    select * into v_walk from public.pet_walk_sessions walks
    where walks.walk_id = p_walk_id and walks.pet_id = p_pet_id;
    if not found then
      raise exception 'walk_not_found' using errcode = 'P0002';
    end if;
  end if;

  return to_jsonb(v_walk) || jsonb_build_object('already_ended', not v_ended, 'server_now', now());
end;
$$;

revoke all on function public.start_pet_walk(uuid) from public, anon;
revoke all on function public.end_pet_walk(uuid, uuid) from public, anon;
grant execute on function public.start_pet_walk(uuid) to authenticated;
grant execute on function public.end_pet_walk(uuid, uuid) to authenticated;
