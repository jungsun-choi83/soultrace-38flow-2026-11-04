-- AI Letter v2: narrow server read of one selected pet-first timeline memory.
--
-- service_role has no table privileges on pet_timeline_entries or
-- pet_timeline_assets, and this migration does not add any. RLS policies and
-- table grants are unchanged. The letter route and its queue worker read a
-- selected memory only through this function.
--
-- Requires: migration_ai_generation_queue.sql, and the pet-first timeline
-- tables including pet_timeline_entries.place. Run as postgres (SQL editor).
--
-- Rollback:
--   drop function if exists public.get_letter_timeline_memory(uuid, uuid, uuid, uuid[], text);

begin;

-- p_owner must be an account the server has already verified. It is trusted as
-- given, which is why only service_role may execute this function.
-- p_job_key is set by the queue worker and ties the read to that stored request.
-- Returns null when anything requested is not available; never a partial result.
create or replace function public.get_letter_timeline_memory(
  p_owner uuid,
  p_pet uuid,
  p_entry uuid,
  p_photo_ids uuid[] default '{}',
  p_job_key text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ids uuid[] := coalesce(p_photo_ids, '{}');
  v_memory jsonb;
  v_photos jsonb;
begin
  if p_owner is null or p_pet is null or p_entry is null
     or cardinality(v_ids) > 5 then
    return null;
  end if;

  if p_job_key is not null and not exists (
    select 1
      from public.ai_generation_jobs j
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(j.input_payload -> 'memories') = 'array'
             then j.input_payload -> 'memories' else '[]'::jsonb end
      ) as selected(memory)
     where j.idempotency_key = p_job_key
       and j.generation_kind = 'letter'
       and j.status = 'processing'
       and j.input_payload ->> 'authenticatedUserId' = p_owner::text
       and j.input_payload ->> 'petId' = p_pet::text
       and selected.memory ->> 'source' = 'pet_first'
       and selected.memory ->> 'entryId' = p_entry::text
       and coalesce(selected.memory -> 'photoIds', '[]'::jsonb) @> to_jsonb(v_ids)
  ) then
    return null;
  end if;

  -- Durable journal classification, when that separate migration is applied.
  -- Holds even if the entry was renamed. Nested so the table is optional.
  if to_regclass('public.pet_timeline_private_entries') is not null then
    if exists (
      select 1 from public.pet_timeline_private_entries j where j.entry_id = p_entry
    ) then
      return null;
    end if;
  end if;

  -- Owner only: family membership is deliberately not consulted.
  select jsonb_build_object(
           'kind', e.kind,
           'title', e.title,
           'story', e.story,
           'place', e.place,
           'happened_on', e.happened_on
         )
    into v_memory
    from public.pet_timeline_entries e
    join public.soul_trace_pets p
      on p.pet_id = e.pet_id and p.owner_user_id = e.owner_user_id
   where e.entry_id = p_entry
     and e.pet_id = p_pet
     and e.owner_user_id = p_owner
     -- Private Mood Journal notes stored as timeline text stay private.
     and not (e.kind = 'text' and e.title is not distinct from '마음 기록');

  if v_memory is null then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'asset_id', a.asset_id,
           'storage_path', a.storage_path,
           'content_type', a.content_type,
           'byte_size', a.byte_size
         )), '[]'::jsonb)
    into v_photos
    from public.pet_timeline_assets a
   where a.entry_id = p_entry
     and a.pet_id = p_pet
     and a.owner_user_id = p_owner
     and a.asset_id = any (v_ids)
     and a.storage_bucket = 'life-archive-photos'
     and a.content_type in ('image/jpeg', 'image/png', 'image/webp')
     and starts_with(
       a.storage_path,
       p_owner::text || '/' || p_pet::text || '/pet-first/' || p_entry::text || '/'
     );

  -- Also rejects duplicate IDs.
  if jsonb_array_length(v_photos) <> cardinality(v_ids) then
    return null;
  end if;

  return v_memory || jsonb_build_object('photos', v_photos);
end;
$$;

alter function public.get_letter_timeline_memory(uuid, uuid, uuid, uuid[], text)
  owner to postgres;
revoke all on function public.get_letter_timeline_memory(uuid, uuid, uuid, uuid[], text)
  from public, anon, authenticated;
grant execute on function public.get_letter_timeline_memory(uuid, uuid, uuid, uuid[], text)
  to service_role;

notify pgrst, 'reload schema';

commit;
