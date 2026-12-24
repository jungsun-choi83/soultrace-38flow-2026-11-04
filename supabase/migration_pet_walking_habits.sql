-- Add the optional walking-routine note collected during pet onboarding.
-- Apply after migration_free_trial_guest_handoff.sql. This keeps the existing
-- 8-argument registration RPC available for older application versions while
-- adding a 9-argument overload for the new onboarding form.
begin;

alter table public.soul_trace_pets
  add column if not exists walking_habits text;

create or replace function public.register_pet_from_free_trial(
  p_trial_pet_id uuid,
  p_owner_id uuid,
  p_pet_name text,
  p_life_status text,
  p_species text,
  p_birthday date,
  p_adopted_on date,
  p_traits text,
  p_walking_habits text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  trial_row public.free_trial_pets%rowtype;
  registered_id uuid;
begin
  if p_owner_id is null
     or p_pet_name is null
     or length(btrim(p_pet_name)) not between 1 and 40
     or p_life_status is null
     or p_life_status not in ('living', 'memorial', 'unspecified')
     or (p_walking_habits is not null and length(p_walking_habits) > 240) then
    return jsonb_build_object('error', 'invalid');
  end if;

  if not exists(select 1 from public.soul_trace_owners where user_id = p_owner_id) then
    return jsonb_build_object('error', 'owner_missing');
  end if;

  select * into trial_row
    from public.free_trial_pets
   where pet_id = p_trial_pet_id
   for update;
  if not found or trial_row.owner_user_id is distinct from p_owner_id or trial_row.guest_session_hash is not null then
    return jsonb_build_object('error', 'forbidden');
  end if;

  if trial_row.registered_pet_id is not null then
    if not exists(
      select 1 from public.soul_trace_pets
       where pet_id = trial_row.registered_pet_id and owner_user_id = p_owner_id
    ) then
      return jsonb_build_object('error', 'forbidden');
    end if;
    return jsonb_build_object('pet_id', trial_row.registered_pet_id, 'trial_pet_id', p_trial_pet_id, 'already_registered', true);
  end if;

  insert into public.soul_trace_pets(
    owner_user_id, pet_name, life_status, species, birthday, adopted_on, traits, walking_habits
  ) values (
    p_owner_id, btrim(p_pet_name), p_life_status, p_species, p_birthday, p_adopted_on, p_traits, nullif(btrim(p_walking_habits), '')
  ) returning pet_id into registered_id;

  update public.free_trial_pets
     set pet_name = btrim(p_pet_name),
         life_status = case when p_life_status = 'unspecified' then life_status else p_life_status end,
         registered_pet_id = registered_id,
         profile_photo_entry_id = case when original_photo_object_key is null then null else coalesce(profile_photo_entry_id, gen_random_uuid()) end,
         updated_at = now()
   where pet_id = p_trial_pet_id and registered_pet_id is null;
  update public.free_trial_results set registered_pet_id = registered_id where pet_id = p_trial_pet_id;

  if exists(
    select 1
      from public.free_trial_results r
      join public.free_trial_generations g on g.generation_id = r.result_id
     where r.pet_id = p_trial_pet_id and r.owner_user_id = p_owner_id
       and r.guest_session_hash is null and g.status = 'succeeded'
  ) and to_regclass('public.pet_free_entitlements') is not null then
    execute $query$
      insert into public.pet_free_entitlements(pet_id, grant_kind, status, consumed_at)
      values($1, 'polaroid_first', 'consumed', now())
      on conflict(pet_id, grant_kind) do update
        set status = 'consumed',
            consumed_at = coalesce(public.pet_free_entitlements.consumed_at, now()),
            idempotency_key = null,
            job_id = null,
            updated_at = now()
        where public.pet_free_entitlements.status = 'available'
    $query$ using registered_id;
  end if;

  return jsonb_build_object('pet_id', registered_id, 'trial_pet_id', p_trial_pet_id, 'already_registered', false);
end;
$$;

revoke all on function public.register_pet_from_free_trial(uuid, uuid, text, text, text, date, date, text, text)
  from public, anon, authenticated;
grant execute on function public.register_pet_from_free_trial(uuid, uuid, text, text, text, date, date, text, text)
  to service_role;

notify pgrst, 'reload schema';
commit;
