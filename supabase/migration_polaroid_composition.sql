-- Apply after the pet-link migration and before deploying the composition worker.
-- Existing gallery rows, including all caption text, remain untouched.
begin;
alter table public.seasonal_polaroid_results
  alter column memo_line_1 drop not null,
  alter column memo_line_2 drop not null,
  alter column memo_line_3 drop not null,
  alter column memo_line_4 drop not null,
  alter column memo_locale drop not null;

create or replace function public.complete_seasonal_polaroid_job(
  p_idempotency_key text,
  p_request_hash text,
  p_result jsonb
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  job_row public.ai_generation_jobs%rowtype;
  owner_row public.seasonal_polaroid_job_owners%rowtype;
  existing_result public.seasonal_polaroid_results%rowtype;
  result_id_text text;
  result_uuid uuid;
  changed integer;
  image_key text;
  composition boolean;
  memo_locale text;
  pet_status text;
  memo_lines jsonb;
  result_pet_id_text text;
  queue_pet_id_text text;
  result_pet_id uuid;
  canonical_owner uuid;
  owner_mapping_found boolean;
begin
  select * into job_row
    from public.ai_generation_jobs
   where idempotency_key = p_idempotency_key
     and request_hash = p_request_hash
   for update;
  if not found or job_row.generation_kind <> 'seasonal_polaroid' then
    return false;
  end if;

  result_id_text := p_result->>'resultId';
  image_key := p_result #>> '{image,objectKey}';
  composition := coalesce(p_result #>> '{generation,presentation}' = 'composition-v1', false);
  if composition and (job_row.input_payload #>> '{answers,questionnaireVersion}' is distinct from 'occasion-v2'
      or p_result ? 'memo') then
    return false;
  end if;
  memo_locale := p_result #>> '{memo,locale}';
  pet_status := p_result #>> '{pet,status}';
  memo_lines := p_result #> '{memo,lines}';
  result_pet_id_text := nullif(p_result->>'petId', '');
  queue_pet_id_text := nullif(job_row.input_payload #>> '{petId}', '');
  if result_id_text is null or result_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or image_key is null
     or image_key !~ '^seasonal-polaroid/[0-9a-f]{64}/result/[A-Za-z0-9_-]{16,64}[.]jpg$'
     or split_part(image_key, '/', 2) is distinct from p_idempotency_key
     or (not composition and (memo_locale is null or memo_locale not in ('en', 'ko')))
     or pet_status is null
     or pet_status not in ('living', 'passed')
     or result_pet_id_text is distinct from queue_pet_id_text
     or (result_pet_id_text is not null and result_pet_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') then
    return false;
  end if;
  if not composition and (memo_lines is null or jsonb_typeof(memo_lines) is distinct from 'array') then
    return false;
  end if;
  if not composition and jsonb_array_length(memo_lines) <> 4 then
    return false;
  end if;
  result_uuid := result_id_text::uuid;
  if result_pet_id_text is not null then
    result_pet_id := result_pet_id_text::uuid;
  end if;

  select * into owner_row
    from public.seasonal_polaroid_job_owners
   where job_id = p_idempotency_key
   for update;
  owner_mapping_found := found;

  if result_pet_id is not null then
    if not owner_mapping_found then
      return false;
    end if;
    select p.owner_user_id into canonical_owner
      from public.soul_trace_pets as p
     where p.pet_id = result_pet_id;
    if not found or canonical_owner is distinct from owner_row.owner_user_id then
      return false;
    end if;
  end if;

  -- A succeeded retry is valid only for the same immutable pet association.
  if job_row.status = 'succeeded' then
    if owner_mapping_found then
      select * into existing_result
        from public.seasonal_polaroid_results
       where result_id = result_uuid
       for update;
      if not found
         or existing_result.job_id <> p_idempotency_key
         or existing_result.owner_user_id <> owner_row.owner_user_id
         or existing_result.pet_id is distinct from result_pet_id
         or existing_result.image_object_key <> image_key then
        return false;
      end if;
      return true;
    end if;
    if job_row.owner_identity_hash is not null
       or job_row.result is null
       or job_row.result->>'resultId' <> result_id_text
       or job_row.result #>> '{image,objectKey}' <> image_key
       or nullif(job_row.result->>'petId', '') is not null then
      return false;
    end if;
    return true;
  end if;

  if job_row.status not in ('pending', 'processing') then
    return false;
  end if;
  if not owner_mapping_found and job_row.owner_identity_hash is not null then
    return false;
  end if;
  if owner_mapping_found and owner_row.owner_identity_hash <> job_row.owner_identity_hash then
    return false;
  end if;

  if owner_mapping_found then
    select * into existing_result
      from public.seasonal_polaroid_results
     where result_id = result_uuid
     for update;
    if found then
      if existing_result.job_id <> p_idempotency_key
         or existing_result.owner_user_id <> owner_row.owner_user_id
         or existing_result.pet_id is distinct from result_pet_id
         or existing_result.image_object_key <> image_key then
        return false;
      end if;
    else
      insert into public.seasonal_polaroid_results(
        result_id, job_id, owner_user_id, pet_id, pet_name, species, status,
        theme_id, costume_id, image_object_key,
        memo_line_1, memo_line_2, memo_line_3, memo_line_4,
        memo_locale, generation_metadata
      ) values (
        result_uuid, p_idempotency_key, owner_row.owner_user_id, result_pet_id,
        coalesce(p_result #>> '{pet,name}', ''),
        coalesce(p_result #>> '{pet,species}', ''), pet_status,
        coalesce(p_result->>'themeId', 'halloween'),
        coalesce(p_result->>'costumeId', ''), image_key,
        p_result #>> '{memo,lines,0}', p_result #>> '{memo,lines,1}',
        p_result #>> '{memo,lines,2}', p_result #>> '{memo,lines,3}',
        memo_locale, coalesce(p_result->'generation', '{}'::jsonb)
      ) on conflict (result_id) do nothing;

      select * into existing_result
        from public.seasonal_polaroid_results
       where result_id = result_uuid
       for update;
      if not found
         or existing_result.job_id <> p_idempotency_key
         or existing_result.owner_user_id <> owner_row.owner_user_id
         or existing_result.pet_id is distinct from result_pet_id
         or existing_result.image_object_key <> image_key then
        raise exception 'seasonal result identity conflict';
      end if;
    end if;
  elsif result_pet_id is not null then
    return false;
  end if;

  update public.ai_generation_jobs
     set status = 'succeeded', result = p_result, error_code = null,
         lease_expires_at = null, next_attempt_at = null,
         updated_at = now(), completed_at = now()
   where idempotency_key = p_idempotency_key
     and request_hash = p_request_hash
     and status in ('pending', 'processing');
  get diagnostics changed = row_count;
  if changed <> 1 then
    raise exception 'seasonal completion state changed before commit';
  end if;
  return true;
end;
$$;

revoke all on function public.complete_seasonal_polaroid_job(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.complete_seasonal_polaroid_job(text,text,jsonb) to service_role;
commit;
