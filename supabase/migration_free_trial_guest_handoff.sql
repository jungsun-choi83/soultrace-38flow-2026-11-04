-- Free Trial account handoff and pet-profile promotion.
-- Apply only after supabase/drafts/20261109_004_free_trial_durable.sql,
-- migration_pet_free_entitlements.sql, and the Pet First Archive/photo
-- migrations have been reviewed and applied.
-- This migration is additive; it does not change trial allowances or existing
-- Seasonal Polaroid rows. Older RPC overloads are retained for deploy overlap.

begin;

do $$
begin
  if to_regclass('public.free_trial_pets') is null
     or to_regclass('public.free_trial_results') is null
     or to_regclass('public.free_trial_guest_claims') is null then
    raise exception 'Free Trial handoff requires the durable Free Trial schema';
  end if;
  if to_regclass('public.soul_trace_owners') is null
     or to_regclass('public.soul_trace_pets') is null
     or to_regclass('public.pet_timeline_entries') is null
     or to_regclass('public.pet_timeline_assets') is null then
    raise exception 'Free Trial handoff requires Pet First Archive tables';
  end if;
  if to_regclass('public.pet_free_entitlements') is null then
    raise exception 'Free Trial handoff requires the persistent one-free-Polaroid entitlement table';
  end if;
  if to_regclass('public.generation_jobs') is null
     or to_regprocedure('public.reserve_pet_free_polaroid(uuid,uuid,text,text)') is null
     or to_regprocedure('public.finish_pet_free_polaroid(uuid,boolean)') is null then
    raise exception 'Free Trial handoff requires the persistent pet entitlement RPCs';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pet_free_entitlements' and column_name='grant_kind')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pet_free_entitlements' and column_name='status')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pet_free_entitlements' and column_name='consumed_at')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pet_free_entitlements' and column_name='idempotency_key')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pet_free_entitlements' and column_name='job_id')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='pet_free_entitlements' and column_name='updated_at') then
    raise exception 'Free Trial handoff requires the reviewed persistent entitlement columns';
  end if;
  if not exists(select 1 from storage.buckets where id='free-trial-results' and not public)
     or not exists(select 1 from storage.buckets where id='life-archive-photos' and not public) then
    raise exception 'Free Trial handoff requires private result and pet-photo buckets';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='soul_trace_pets' and column_name='life_status')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='soul_trace_pets' and column_name='species')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='soul_trace_pets' and column_name='birthday')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='soul_trace_pets' and column_name='adopted_on')
     or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='soul_trace_pets' and column_name='traits') then
    raise exception 'Free Trial handoff requires the complete Pet First Archive pet profile';
  end if;
end $$;

-- Reassert service-only access for deployments where the entitlement schema
-- predates the explicit service_role grants.
grant select, insert, update, delete on table public.pet_free_entitlements to service_role;
grant select, insert, update, delete on table public.generation_jobs to service_role;
grant execute on function public.reserve_pet_free_polaroid(uuid, uuid, text, text) to service_role;
grant execute on function public.finish_pet_free_polaroid(uuid, boolean) to service_role;

-- Keep pet/account deletion behavior compatible even if the earlier entitlement
-- migration was installed with RESTRICT foreign keys.
alter table public.pet_free_entitlements
  drop constraint if exists pet_free_entitlements_pet_id_fkey;
alter table public.pet_free_entitlements
  add constraint pet_free_entitlements_pet_id_fkey
  foreign key (pet_id) references public.soul_trace_pets(pet_id) on delete cascade;
alter table public.generation_jobs
  drop constraint if exists generation_jobs_pet_id_fkey;
alter table public.generation_jobs
  add constraint generation_jobs_pet_id_fkey
  foreign key (pet_id) references public.soul_trace_pets(pet_id) on delete cascade;

alter table public.free_trial_pets
  add column if not exists life_status text not null default 'living',
  add column if not exists claimed_guest_hash text,
  add column if not exists original_photo_object_key text,
  add column if not exists original_photo_content_type text,
  add column if not exists registered_pet_id uuid references public.soul_trace_pets(pet_id) on delete set null,
  add column if not exists profile_photo_entry_id uuid;

alter table public.free_trial_results
  add column if not exists aspect_ratio text not null default '3:4',
  add column if not exists registered_pet_id uuid references public.soul_trace_pets(pet_id) on delete set null;

do $$
begin
  if not exists(select 1 from pg_constraint where conname='free_trial_pets_life_status_check') then
    alter table public.free_trial_pets add constraint free_trial_pets_life_status_check check(life_status in ('living','memorial'));
  end if;
  if not exists(select 1 from pg_constraint where conname='free_trial_pets_claimed_hash_check') then
    alter table public.free_trial_pets add constraint free_trial_pets_claimed_hash_check check(claimed_guest_hash is null or claimed_guest_hash ~ '^[a-f0-9]{64}$');
  end if;
  if not exists(select 1 from pg_constraint where conname='free_trial_pets_original_photo_type_check') then
    alter table public.free_trial_pets add constraint free_trial_pets_original_photo_type_check check(original_photo_content_type is null or original_photo_content_type in ('image/jpeg','image/png','image/webp'));
  end if;
  if not exists(select 1 from pg_constraint where conname='free_trial_pets_original_photo_key_check') then
    alter table public.free_trial_pets add constraint free_trial_pets_original_photo_key_check check(
      original_photo_object_key is null or original_photo_object_key = 'free-trial/original/' || pet_id::text ||
        case original_photo_content_type when 'image/jpeg' then '.jpg' when 'image/png' then '.png' when 'image/webp' then '.webp' else '.invalid' end
    );
  end if;
  if not exists(select 1 from pg_constraint where conname='free_trial_results_aspect_ratio_check') then
    alter table public.free_trial_results add constraint free_trial_results_aspect_ratio_check check(aspect_ratio in ('3:4','1:1','4:5'));
  end if;
end $$;

create unique index if not exists free_trial_pets_claimed_guest_idx
  on public.free_trial_pets(claimed_guest_hash) where claimed_guest_hash is not null;
create unique index if not exists free_trial_pets_registered_pet_idx
  on public.free_trial_pets(registered_pet_id) where registered_pet_id is not null;
create index if not exists free_trial_results_registered_pet_idx
  on public.free_trial_results(registered_pet_id,created_at desc) where registered_pet_id is not null;

update storage.buckets
   set public=false,file_size_limit=10485760,allowed_mime_types=array['image/jpeg','image/png','image/webp']
 where id='free-trial-results';

create or replace function public.register_free_trial_pet(p_guest_hash text,p_owner_id uuid,p_name text,p_life_status text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare p public.free_trial_pets%rowtype;
begin
  if (p_guest_hash is null)=(p_owner_id is null) or p_name is null
     or length(btrim(p_name)) not between 1 and 40 or p_life_status is null
     or p_life_status not in ('living','memorial') then return jsonb_build_object('error','invalid'); end if;
  if p_guest_hash is not null then
    if p_guest_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('error','invalid'); end if;
    perform pg_advisory_xact_lock(hashtextextended('free-trial-pet:'||p_guest_hash,0));
    select * into p from public.free_trial_pets where guest_session_hash=p_guest_hash or claimed_guest_hash=p_guest_hash for update;
    if found then
      if p.guest_session_hash is null then return jsonb_build_object('error','claimed'); end if;
      update public.free_trial_pets set pet_name=btrim(p_name),life_status=p_life_status,updated_at=now() where pet_id=p.pet_id;
      return jsonb_build_object('pet_id',p.pet_id);
    end if;
  elsif not exists(select 1 from public.soul_trace_owners where user_id=p_owner_id) then
    return jsonb_build_object('error','owner_missing');
  end if;
  insert into public.free_trial_pets(guest_session_hash,owner_user_id,pet_name,life_status)
    values(p_guest_hash,p_owner_id,btrim(p_name),p_life_status) returning * into p;
  insert into public.free_trial_allowances(pet_id) values(p.pet_id);
  return jsonb_build_object('pet_id',p.pet_id);
end $$;

create or replace function public.attach_free_trial_original_photo(p_pet_id uuid,p_guest_hash text,p_owner_id uuid,p_object_key text,p_content_type text)
returns boolean language plpgsql security definer set search_path=public as $$
declare changed integer;
begin
  if p_object_key !~ ('^free-trial/original/'||p_pet_id::text||'\.(jpg|png|webp)$')
     or p_content_type not in ('image/jpeg','image/png','image/webp') then return false; end if;
  update public.free_trial_pets set original_photo_object_key=p_object_key,original_photo_content_type=p_content_type,updated_at=now()
   where pet_id=p_pet_id and guest_session_hash is not distinct from p_guest_hash and owner_user_id is not distinct from p_owner_id
     and ((p_guest_hash is not null and p_owner_id is null) or (p_guest_hash is null and p_owner_id is not null))
     and (original_photo_object_key is null or (original_photo_object_key=p_object_key and original_photo_content_type=p_content_type));
  get diagnostics changed=row_count; return changed=1;
end $$;

create or replace function public.complete_free_trial_generation(p_result_id uuid,p_pet_id uuid,p_guest_hash text,p_owner_id uuid,p_object_key text,p_style text,p_theme text,p_aspect_ratio text)
returns boolean language plpgsql security definer set search_path=public as $$
declare changed integer;
begin
  if p_object_key<>'free-trial/'||p_result_id::text||'.jpg' or p_aspect_ratio not in ('3:4','1:1','4:5') then return false; end if;
  if not exists(select 1 from public.free_trial_pets where pet_id=p_pet_id and guest_session_hash is not distinct from p_guest_hash and owner_user_id is not distinct from p_owner_id) then return false; end if;
  if not exists(select 1 from public.free_trial_generations where generation_id=p_result_id and pet_id=p_pet_id and status='reserved' and style=p_style and theme=p_theme) then
    return exists(select 1 from public.free_trial_results where result_id=p_result_id and pet_id=p_pet_id and object_key=p_object_key and aspect_ratio=p_aspect_ratio);
  end if;
  insert into public.free_trial_results(result_id,pet_id,owner_user_id,guest_session_hash,object_key,style,theme,aspect_ratio)
    values(p_result_id,p_pet_id,p_owner_id,p_guest_hash,p_object_key,p_style,p_theme,p_aspect_ratio) on conflict(result_id) do nothing;
  update public.free_trial_generations set status='succeeded',updated_at=now() where generation_id=p_result_id and status='reserved';
  update public.free_trial_allowances set status='consumed',updated_at=now() where pet_id=p_pet_id and generation_id=p_result_id and status='reserved';
  get diagnostics changed=row_count; return changed=1;
end $$;

create or replace function public.claim_free_trial_guest(p_guest_hash text,p_owner_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare prior uuid; prior_expiry timestamptz;
begin
  if p_guest_hash is null or p_guest_hash !~ '^[a-f0-9]{64}$'
     or not exists(select 1 from public.soul_trace_owners where user_id=p_owner_id) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('free-trial-claim:'||p_guest_hash,0));
  select owner_user_id,expires_at into prior,prior_expiry from public.free_trial_guest_claims where guest_session_hash=p_guest_hash for update;
  if found then
    if prior<>p_owner_id or prior_expiry<=now() then return false; end if;
    update public.free_trial_pets set owner_user_id=p_owner_id,claimed_guest_hash=p_guest_hash,guest_session_hash=null,updated_at=now() where guest_session_hash=p_guest_hash;
    update public.free_trial_results set owner_user_id=p_owner_id,guest_session_hash=null where guest_session_hash=p_guest_hash;
    return true;
  end if;
  if not exists(select 1 from public.free_trial_pets where guest_session_hash=p_guest_hash) then return false; end if;
  insert into public.free_trial_guest_claims(guest_session_hash,owner_user_id) values(p_guest_hash,p_owner_id);
  update public.free_trial_pets set owner_user_id=p_owner_id,claimed_guest_hash=p_guest_hash,guest_session_hash=null,updated_at=now() where guest_session_hash=p_guest_hash;
  update public.free_trial_results set owner_user_id=p_owner_id,guest_session_hash=null where guest_session_hash=p_guest_hash;
  return true;
end $$;

create or replace function public.register_pet_from_free_trial(
  p_trial_pet_id uuid,p_owner_id uuid,p_pet_name text,p_life_status text,
  p_species text,p_birthday date,p_adopted_on date,p_traits text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare trial_row public.free_trial_pets%rowtype; registered_id uuid;
begin
  if p_owner_id is null or p_pet_name is null or length(btrim(p_pet_name)) not between 1 and 40
     or p_life_status is null or p_life_status not in ('living','memorial','unspecified') then return jsonb_build_object('error','invalid'); end if;
  if not exists(select 1 from public.soul_trace_owners where user_id=p_owner_id) then return jsonb_build_object('error','owner_missing'); end if;
  select * into trial_row from public.free_trial_pets where pet_id=p_trial_pet_id for update;
  if not found or trial_row.owner_user_id is distinct from p_owner_id or trial_row.guest_session_hash is not null then return jsonb_build_object('error','forbidden'); end if;
  if trial_row.registered_pet_id is not null then
    if not exists(select 1 from public.soul_trace_pets where pet_id=trial_row.registered_pet_id and owner_user_id=p_owner_id) then return jsonb_build_object('error','forbidden'); end if;
    return jsonb_build_object('pet_id',trial_row.registered_pet_id,'trial_pet_id',p_trial_pet_id,'already_registered',true);
  end if;
  insert into public.soul_trace_pets(owner_user_id,pet_name,life_status,species,birthday,adopted_on,traits)
    values(p_owner_id,btrim(p_pet_name),p_life_status,p_species,p_birthday,p_adopted_on,p_traits)
    returning pet_id into registered_id;
  update public.free_trial_pets set pet_name=btrim(p_pet_name),life_status=case when p_life_status='unspecified' then life_status else p_life_status end,
    registered_pet_id=registered_id,profile_photo_entry_id=case when original_photo_object_key is null then null else coalesce(profile_photo_entry_id,gen_random_uuid()) end,updated_at=now()
   where pet_id=p_trial_pet_id and registered_pet_id is null;
  update public.free_trial_results set registered_pet_id=registered_id where pet_id=p_trial_pet_id;
  if exists(
    select 1
      from public.free_trial_results r
      join public.free_trial_generations g on g.generation_id=r.result_id
     where r.pet_id=p_trial_pet_id and r.owner_user_id=p_owner_id
       and r.guest_session_hash is null and g.status='succeeded'
  ) and to_regclass('public.pet_free_entitlements') is not null then
    execute $query$
      insert into public.pet_free_entitlements(pet_id,grant_kind,status,consumed_at)
      values($1,'polaroid_first','consumed',now())
      on conflict(pet_id,grant_kind) do update
        set status='consumed',consumed_at=coalesce(public.pet_free_entitlements.consumed_at,now()),idempotency_key=null,job_id=null,updated_at=now()
        where public.pet_free_entitlements.status='available'
    $query$ using registered_id;
  end if;
  return jsonb_build_object('pet_id',registered_id,'trial_pet_id',p_trial_pet_id,'already_registered',false);
end $$;

revoke all on function public.register_free_trial_pet(text,uuid,text,text) from public,anon,authenticated;
revoke all on function public.attach_free_trial_original_photo(uuid,text,uuid,text,text) from public,anon,authenticated;
revoke all on function public.complete_free_trial_generation(uuid,uuid,text,uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.claim_free_trial_guest(text,uuid) from public,anon,authenticated;
revoke all on function public.register_pet_from_free_trial(uuid,uuid,text,text,text,date,date,text) from public,anon,authenticated;
grant execute on function public.register_free_trial_pet(text,uuid,text,text) to service_role;
grant execute on function public.attach_free_trial_original_photo(uuid,text,uuid,text,text) to service_role;
grant execute on function public.complete_free_trial_generation(uuid,uuid,text,uuid,text,text,text,text) to service_role;
grant execute on function public.claim_free_trial_guest(text,uuid) to service_role;
grant execute on function public.register_pet_from_free_trial(uuid,uuid,text,text,text,date,date,text) to service_role;

notify pgrst, 'reload schema';
commit;
