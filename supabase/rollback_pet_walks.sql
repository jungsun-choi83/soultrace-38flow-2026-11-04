-- Staging rollback for migration_pet_walks.sql. Deletes all walk records.
-- Does not touch soul_trace_pets or any other table. Do not run on production without approval.

drop function if exists public.end_pet_walk(uuid, uuid);
drop function if exists public.start_pet_walk(uuid);
drop policy if exists "Pet carers can read walk activity" on public.pet_walk_activity;
drop policy if exists "Pet carers can read walks" on public.pet_walk_sessions;
drop table if exists public.pet_walk_activity;
drop table if exists public.pet_walk_sessions;
-- Family sharing (migration_family_sharing.sql) also uses can_access_pet: keep it then.
do $$
begin
  if to_regclass('public.pet_members') is null then
    execute 'drop function if exists public.can_access_pet(uuid)';
  end if;
end $$;
