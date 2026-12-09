-- Collar devices and activity measurements.
-- Additive. Not applied by this file's presence; apply only with approval,
-- AFTER migration_pet_walks.sql (family sharing optional; if present, family
-- members can read activity through can_access_pet like walks).
-- Rollback: supabase/rollback_collar_activity.sql.
--
-- Design notes
-- * A collar is paired to one living pet by its owner (pair_collar_device).
--   One active pairing per collar and per pet, enforced by partial unique
--   indexes, so two phones cannot pair the same collar to two pets.
-- * The phone that is connected to the collar uploads records through
--   ingest_collar_activity(). Owners and family (can_access_pet) may upload,
--   but only for the collar paired to that pet and only into that pet's walks.
-- * Each record is unique by (device_id, boot_id, seq): a repeated upload after
--   an interrupted sync is ignored, never counted twice.
-- * The collar may delete records only up to the returned ack_through_seq,
--   which is the highest seq stored with no gap before it.
-- * A walk is 'synced' only when it ended, the collar was paired when it
--   started, and the collar has delivered every record up to its end;
--   'partial' when some records arrived; otherwise 'pending'.
-- * Activity classes come from the collar and are NOT validated against real
--   sensor data yet. Simulated collars cannot store anything: their ids fail
--   the device id format check.
-- * PROVISIONAL limits (to confirm with the hardware engineer): device id = 16
--   hex characters, records 1 s to 1 h, at most 500 per upload, at most
--   5 minutes in the future, at most 30 days old.

do $$
begin
  if to_regclass('public.pet_walk_sessions') is null or to_regprocedure('public.can_access_pet(uuid)') is null then
    raise exception 'Apply migration_pet_walks.sql before migration_collar_activity.sql';
  end if;
end
$$;

create table if not exists public.pet_collar_devices (
  pairing_id uuid primary key default gen_random_uuid(),
  device_id text not null check (device_id ~ '^[0-9a-f]{16}$'),
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  owner_user_id uuid not null references public.soul_trace_owners (user_id) on delete cascade,
  paired_by_user_id uuid references auth.users (id) on delete set null,
  paired_at timestamptz not null default now(),
  unpaired_at timestamptz,
  firmware text check (firmware is null or firmware ~ '^[0-9A-Za-z.+_-]{1,40}$'),
  protocol_version smallint check (protocol_version is null or protocol_version between 0 and 255),
  battery_percent smallint check (battery_percent is null or battery_percent between 0 and 100),
  last_seen_at timestamptz,
  boot_id bigint check (boot_id is null or boot_id between 0 and 4294967295),
  acked_seq bigint check (acked_seq is null or acked_seq between 0 and 4294967295),
  synced_through_at timestamptz,
  constraint pet_collar_devices_unpaired_after check (unpaired_at is null or unpaired_at >= paired_at)
);

create unique index if not exists pet_collar_devices_one_active_device
  on public.pet_collar_devices (device_id) where unpaired_at is null;
create unique index if not exists pet_collar_devices_one_active_per_pet
  on public.pet_collar_devices (pet_id) where unpaired_at is null;

create table if not exists public.pet_collar_activity_records (
  record_id bigint generated always as identity primary key,
  pairing_id uuid not null references public.pet_collar_devices (pairing_id) on delete cascade,
  device_id text not null check (device_id ~ '^[0-9a-f]{16}$'),
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  boot_id bigint not null check (boot_id between 0 and 4294967295),
  seq bigint not null check (seq between 0 and 4294967295),
  measured_from timestamptz not null,
  measured_to timestamptz not null,
  activity text not null check (activity in ('walking', 'stroller', 'still', 'unknown')),
  step_count integer check (step_count is null or step_count between 0 and 65534),
  confidence smallint check (confidence is null or confidence between 0 and 100),
  walk_id uuid references public.pet_walk_sessions (walk_id) on delete set null,
  received_at timestamptz not null default now(),
  received_by_user_id uuid references auth.users (id) on delete set null,
  constraint pet_collar_activity_records_range check (
    measured_to > measured_from and measured_to <= measured_from + interval '1 hour'
  ),
  constraint pet_collar_activity_records_once unique (device_id, boot_id, seq)
);

create index if not exists pet_collar_activity_records_walk_idx
  on public.pet_collar_activity_records (walk_id) where walk_id is not null;
create index if not exists pet_collar_activity_records_pet_idx
  on public.pet_collar_activity_records (pet_id, measured_from);

-- Per-walk totals (the table already exists from migration_pet_walks.sql).
alter table public.pet_walk_activity
  add column if not exists walking_seconds integer not null default 0 check (walking_seconds >= 0),
  add column if not exists stroller_seconds integer not null default 0 check (stroller_seconds >= 0),
  add column if not exists still_seconds integer not null default 0 check (still_seconds >= 0),
  add column if not exists unknown_seconds integer not null default 0 check (unknown_seconds >= 0),
  add column if not exists record_count integer not null default 0 check (record_count >= 0),
  add column if not exists updated_at timestamptz not null default now();

-- 'partial': some collar records arrived, but not everything up to the walk's end.
alter table public.pet_walk_sessions drop constraint if exists pet_walk_sessions_activity_sync_status_check;
alter table public.pet_walk_sessions add constraint pet_walk_sessions_activity_sync_status_check
  check (activity_sync_status in ('pending', 'partial', 'synced', 'unavailable'));

alter table public.pet_collar_devices enable row level security;
alter table public.pet_collar_activity_records enable row level security;

drop policy if exists "Pet carers can read collar devices" on public.pet_collar_devices;
create policy "Pet carers can read collar devices"
on public.pet_collar_devices for select to authenticated
using (public.can_access_pet(pet_id));

drop policy if exists "Pet carers can read collar records" on public.pet_collar_activity_records;
create policy "Pet carers can read collar records"
on public.pet_collar_activity_records for select to authenticated
using (public.can_access_pet(pet_id));

revoke all on table public.pet_collar_devices from public, anon, authenticated;
revoke all on table public.pet_collar_activity_records from public, anon, authenticated;
grant select on table public.pet_collar_devices to authenticated;
grant select on table public.pet_collar_activity_records to authenticated;

-- Internal parsers: a malformed value becomes null instead of an error.
create or replace function public.collar_u32(p_value jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_value) = 'number' and (p_value #>> '{}') ~ '^[0-9]{1,10}$'
      and (p_value #>> '{}')::bigint <= 4294967295
    then (p_value #>> '{}')::bigint
  end;
$$;

create or replace function public.collar_time(p_value text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_value is null or p_value !~ '^\d{4}-\d{2}-\d{2}T' then
    return null;
  end if;
  return p_value::timestamptz;
exception when others then
  return null;
end;
$$;

-- Recomputes one walk's totals and sync status from its stored records.
create or replace function public.refresh_walk_activity(p_walk_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_walk public.pet_walk_sessions;
  v_end timestamptz;
  v_device public.pet_collar_devices;
  v_totals record;
  v_status text;
begin
  select * into v_walk from public.pet_walk_sessions walks where walks.walk_id = p_walk_id for update;
  if not found then
    return;
  end if;
  v_end := coalesce(v_walk.ended_at, now());

  select
    count(*)::integer as records,
    coalesce(sum(clipped.secs) filter (where clipped.activity = 'walking'), 0)::integer as walking,
    coalesce(sum(clipped.secs) filter (where clipped.activity = 'stroller'), 0)::integer as stroller,
    coalesce(sum(clipped.secs) filter (where clipped.activity = 'still'), 0)::integer as still,
    coalesce(sum(clipped.secs) filter (where clipped.activity = 'unknown'), 0)::integer as unknown,
    min(clipped.f) as first_from,
    max(clipped.t) as last_to,
    (array_agg(clipped.device_id order by clipped.t desc))[1] as device_id
  into v_totals
  from (
    select records.activity, records.device_id,
      greatest(records.measured_from, v_walk.started_at) as f,
      least(records.measured_to, v_end) as t,
      floor(extract(epoch from (least(records.measured_to, v_end) - greatest(records.measured_from, v_walk.started_at))))::integer as secs
    from public.pet_collar_activity_records records
    where records.walk_id = p_walk_id
  ) clipped
  where clipped.secs > 0;

  select * into v_device from public.pet_collar_devices devices
  where devices.pet_id = v_walk.pet_id and devices.unpaired_at is null;

  if v_walk.ended_at is not null and v_device.pairing_id is not null
     and v_walk.started_at >= v_device.paired_at
     and v_device.synced_through_at is not null and v_device.synced_through_at >= v_walk.ended_at then
    v_status := 'synced';
  elsif v_totals.records > 0 then
    v_status := 'partial';
  else
    v_status := 'pending';
  end if;

  if v_totals.records > 0 then
    insert into public.pet_walk_activity (
      walk_id, pet_id, device_id, measured_from, measured_to, active_seconds,
      walking_seconds, stroller_seconds, still_seconds, unknown_seconds, record_count, received_at, updated_at
    )
    values (
      p_walk_id, v_walk.pet_id, v_totals.device_id, v_totals.first_from, v_totals.last_to, v_totals.walking,
      v_totals.walking, v_totals.stroller, v_totals.still, v_totals.unknown, v_totals.records, now(), now()
    )
    on conflict (walk_id) do update set
      device_id = excluded.device_id,
      measured_from = excluded.measured_from,
      measured_to = excluded.measured_to,
      active_seconds = excluded.active_seconds,
      walking_seconds = excluded.walking_seconds,
      stroller_seconds = excluded.stroller_seconds,
      still_seconds = excluded.still_seconds,
      unknown_seconds = excluded.unknown_seconds,
      record_count = excluded.record_count,
      updated_at = now();
  end if;

  update public.pet_walk_sessions walks
  set activity_sync_status = v_status,
      activity_synced_at = case when v_status = 'synced' then coalesce(walks.activity_synced_at, now()) else null end,
      device_id = coalesce(v_totals.device_id, walks.device_id),
      updated_at = now()
  where walks.walk_id = p_walk_id;
end;
$$;

-- The owner pairs a collar with a living pet. A collar already paired with
-- another pet must be unpaired there first; the pet's previous collar, if
-- any, is unpaired.
create or replace function public.pair_collar_device(
  p_pet_id uuid,
  p_device_id text,
  p_firmware text,
  p_protocol_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_status text;
  v_pairing public.pet_collar_devices;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if p_device_id is null or p_device_id !~ '^[0-9a-f]{16}$' then
    raise exception 'invalid_device' using errcode = '22023';
  end if;

  select pets.owner_user_id, pets.life_status into v_owner, v_status
  from public.soul_trace_pets pets
  where pets.pet_id = p_pet_id
  for update;
  if v_owner is null or v_owner <> auth.uid() then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  if v_status is distinct from 'living' then
    raise exception 'pet_not_living' using errcode = '22023';
  end if;

  select * into v_pairing from public.pet_collar_devices devices
  where devices.device_id = p_device_id and devices.unpaired_at is null
  for update;
  if found then
    if v_pairing.pet_id = p_pet_id then
      return to_jsonb(v_pairing) || jsonb_build_object('already_paired', true);
    end if;
    raise exception 'device_in_use' using errcode = '23505';
  end if;

  update public.pet_collar_devices devices
  set unpaired_at = now()
  where devices.pet_id = p_pet_id and devices.unpaired_at is null;

  insert into public.pet_collar_devices (device_id, pet_id, owner_user_id, paired_by_user_id, firmware, protocol_version)
  values (
    p_device_id, p_pet_id, v_owner, auth.uid(),
    case when p_firmware ~ '^[0-9A-Za-z.+_-]{1,40}$' then p_firmware end,
    case when p_protocol_version between 0 and 255 then p_protocol_version end
  )
  returning * into v_pairing;

  return to_jsonb(v_pairing) || jsonb_build_object('already_paired', false);
exception
  when unique_violation then
    raise exception 'device_in_use' using errcode = '23505';
end;
$$;

create or replace function public.unpair_collar_device(p_pet_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.soul_trace_pets pets
    where pets.pet_id = p_pet_id and pets.owner_user_id = auth.uid()
  ) then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  update public.pet_collar_devices devices
  set unpaired_at = now()
  where devices.pet_id = p_pet_id and devices.unpaired_at is null;
  return found;
end;
$$;

-- Stores a batch of collar records for the pet's paired collar.
create or replace function public.ingest_collar_activity(
  p_pet_id uuid,
  p_device_id text,
  p_status jsonb,
  p_records jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_device public.pet_collar_devices;
  v_boot bigint;
  v_oldest bigint;
  v_newest bigint;
  v_battery bigint;
  v_item jsonb;
  v_rboot bigint;
  v_seq bigint;
  v_from timestamptz;
  v_to timestamptz;
  v_activity text;
  v_steps bigint;
  v_confidence bigint;
  v_walk uuid;
  v_walks uuid[] := '{}';
  v_accepted integer := 0;
  v_duplicates integer := 0;
  v_rejected integer := 0;
  v_start bigint;
  v_through bigint;
  v_acked bigint;
  v_synced timestamptz;
  v_walk_id uuid;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '28000';
  end if;
  if not public.can_access_pet(p_pet_id) then
    raise exception 'pet_not_found' using errcode = 'P0002';
  end if;
  if p_device_id is null or p_device_id !~ '^[0-9a-f]{16}$' then
    raise exception 'invalid_device' using errcode = '22023';
  end if;
  if jsonb_typeof(p_records) is distinct from 'array' or jsonb_array_length(p_records) > 500 then
    raise exception 'too_many_records' using errcode = '22023';
  end if;

  select * into v_device from public.pet_collar_devices devices
  where devices.pet_id = p_pet_id and devices.device_id = p_device_id and devices.unpaired_at is null
  for update;
  if not found then
    raise exception 'device_not_paired' using errcode = 'P0002';
  end if;

  v_boot := public.collar_u32(p_status -> 'bootId');
  if v_boot is null then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  v_oldest := public.collar_u32(p_status -> 'oldestSeq');
  v_newest := public.collar_u32(p_status -> 'newestSeq');
  v_battery := public.collar_u32(p_status -> 'batteryPercent');

  -- The collar restarted: its sequence numbers start over.
  if v_device.boot_id is distinct from v_boot then
    v_device.boot_id := v_boot;
    v_device.acked_seq := null;
  end if;

  for v_item in select value from jsonb_array_elements(p_records) loop
    v_rboot := public.collar_u32(v_item -> 'bootId');
    v_seq := public.collar_u32(v_item -> 'seq');
    v_from := public.collar_time(v_item ->> 'measuredFrom');
    v_to := public.collar_time(v_item ->> 'measuredTo');
    v_activity := v_item ->> 'activity';
    v_steps := case when coalesce(jsonb_typeof(v_item -> 'steps'), 'null') = 'null' then null
                    else coalesce(public.collar_u32(v_item -> 'steps'), -1) end;
    v_confidence := case when coalesce(jsonb_typeof(v_item -> 'confidence'), 'null') = 'null' then null
                         else coalesce(public.collar_u32(v_item -> 'confidence'), -1) end;

    if v_rboot is distinct from v_boot or v_seq is null or v_from is null or v_to is null
       or v_to <= v_from or v_to > v_from + interval '1 hour'
       or v_from < timestamptz '2024-01-01 00:00:00+00'
       or v_to > now() + interval '5 minutes'
       or v_to < now() - interval '30 days'
       or v_activity is null or v_activity not in ('walking', 'stroller', 'still', 'unknown')
       or v_steps = -1 or v_steps > 65534
       or v_confidence = -1 or v_confidence > 100 then
      v_rejected := v_rejected + 1;
      continue;
    end if;

    select walks.walk_id into v_walk
    from public.pet_walk_sessions walks
    where walks.pet_id = p_pet_id
      and walks.started_at < v_to
      and coalesce(walks.ended_at, now()) > v_from
    order by walks.started_at desc
    limit 1;

    insert into public.pet_collar_activity_records (
      pairing_id, device_id, pet_id, boot_id, seq, measured_from, measured_to,
      activity, step_count, confidence, walk_id, received_by_user_id
    )
    values (
      v_device.pairing_id, p_device_id, p_pet_id, v_boot, v_seq, v_from, v_to,
      v_activity, v_steps::integer, v_confidence::smallint, v_walk, v_uid
    )
    on conflict (device_id, boot_id, seq) do nothing;

    if found then
      v_accepted := v_accepted + 1;
      if v_walk is not null and not (v_walk = any (v_walks)) then
        v_walks := v_walks || v_walk;
      end if;
    else
      v_duplicates := v_duplicates + 1;
    end if;
  end loop;

  -- Highest seq stored with no gap: the collar may delete up to here.
  v_start := case
    when v_device.acked_seq is null then coalesce(v_oldest, (
      select min(records.seq) from public.pet_collar_activity_records records
      where records.device_id = p_device_id and records.boot_id = v_boot
    ))
    else greatest(v_device.acked_seq + 1, coalesce(v_oldest, 0))
  end;
  if v_start is not null then
    select max(numbered.seq) into v_through
    from (
      select records.seq, records.seq - (row_number() over (order by records.seq) - 1) as base
      from public.pet_collar_activity_records records
      where records.device_id = p_device_id and records.boot_id = v_boot and records.seq >= v_start
    ) numbered
    where numbered.base = v_start;
  end if;
  v_acked := coalesce(v_through, v_device.acked_seq);

  -- Delivered without gaps up to the end of the last acknowledged record.
  -- greatest() ignores nulls, so a missing row never erases the earlier value.
  v_synced := greatest(v_device.synced_through_at, (
    select records.measured_to from public.pet_collar_activity_records records
    where records.device_id = p_device_id and records.boot_id = v_boot and records.seq = v_acked
  ));

  update public.pet_collar_devices devices
  set boot_id = v_boot,
      acked_seq = v_acked,
      synced_through_at = v_synced,
      battery_percent = case when v_battery between 0 and 100 then v_battery::smallint else devices.battery_percent end,
      firmware = case when (p_status ->> 'firmware') ~ '^[0-9A-Za-z.+_-]{1,40}$' then p_status ->> 'firmware' else devices.firmware end,
      protocol_version = coalesce(public.collar_u32(p_status -> 'protocolVersion')::smallint, devices.protocol_version),
      last_seen_at = now()
  where devices.pairing_id = v_device.pairing_id;

  -- Walks that got records, plus open ones whose end the collar may now cover.
  for v_walk_id in
    select walk_id from unnest(v_walks) as touched(walk_id)
    union
    select walks.walk_id from public.pet_walk_sessions walks
    where walks.pet_id = p_pet_id
      and walks.activity_sync_status in ('pending', 'partial')
      and coalesce(walks.ended_at, now()) >= v_device.paired_at
    order by 1
    limit 100
  loop
    perform public.refresh_walk_activity(v_walk_id);
  end loop;

  return jsonb_build_object(
    'accepted', v_accepted,
    'duplicates', v_duplicates,
    'rejected', v_rejected,
    'boot_id', v_boot,
    'ack_through_seq', v_acked,
    'synced_through_at', v_synced
  );
end;
$$;

revoke all on function public.collar_u32(jsonb) from public, anon, authenticated;
revoke all on function public.collar_time(text) from public, anon, authenticated;
revoke all on function public.refresh_walk_activity(uuid) from public, anon, authenticated;
revoke all on function public.pair_collar_device(uuid, text, text, integer) from public, anon;
revoke all on function public.unpair_collar_device(uuid) from public, anon;
revoke all on function public.ingest_collar_activity(uuid, text, jsonb, jsonb) from public, anon;
grant execute on function public.pair_collar_device(uuid, text, text, integer) to authenticated;
grant execute on function public.unpair_collar_device(uuid) to authenticated;
grant execute on function public.ingest_collar_activity(uuid, text, jsonb, jsonb) to authenticated;
