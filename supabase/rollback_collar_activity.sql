-- Rollback for migration_collar_activity.sql.
-- Removes collar pairings and stored collar records, the per-class walk totals
-- and the 'partial' status. Walks themselves are kept.

drop function if exists public.ingest_collar_activity(uuid, text, jsonb, jsonb);
drop function if exists public.unpair_collar_device(uuid);
drop function if exists public.pair_collar_device(uuid, text, text, integer);
drop function if exists public.refresh_walk_activity(uuid);
drop function if exists public.collar_time(text);
drop function if exists public.collar_u32(jsonb);

drop table if exists public.pet_collar_activity_records;
drop table if exists public.pet_collar_devices;

-- Walk totals computed from collar records go with them.
delete from public.pet_walk_activity where record_count > 0;
alter table public.pet_walk_activity
  drop column if exists walking_seconds,
  drop column if exists stroller_seconds,
  drop column if exists still_seconds,
  drop column if exists unknown_seconds,
  drop column if exists record_count,
  drop column if exists updated_at;

update public.pet_walk_sessions
set activity_sync_status = 'pending', activity_synced_at = null
where activity_sync_status in ('partial', 'synced');

alter table public.pet_walk_sessions drop constraint if exists pet_walk_sessions_activity_sync_status_check;
alter table public.pet_walk_sessions add constraint pet_walk_sessions_activity_sync_status_check
  check (activity_sync_status in ('pending', 'synced', 'unavailable'));
