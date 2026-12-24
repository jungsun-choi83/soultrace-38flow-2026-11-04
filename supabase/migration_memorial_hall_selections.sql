-- Screen 22 selections. Additive, owner-only, and safe to apply after the
-- archive/letter persistence migrations. Do not apply remotely without approval.

create table if not exists public.pet_memorial_hall_settings (
  pet_id uuid primary key references public.soul_trace_pets (pet_id) on delete cascade,
  owner_user_id uuid not null references public.soul_trace_owners (user_id) on delete cascade,
  selected_photo_source text,
  selected_photo_entry_id uuid,
  selected_letter_submission_id uuid,
  updated_at timestamptz not null default now(),
  constraint pet_memorial_hall_photo_source_check check (
    (selected_photo_source is null and selected_photo_entry_id is null)
    or (selected_photo_source in ('pet_first', 'legacy_photo') and selected_photo_entry_id is not null)
  )
);

alter table public.pet_memorial_hall_settings enable row level security;

drop policy if exists "Owners can manage memorial hall selections" on public.pet_memorial_hall_settings;
create policy "Owners can manage memorial hall selections"
on public.pet_memorial_hall_settings for all to authenticated
using (
  owner_user_id = auth.uid()
  and exists (
    select 1 from public.soul_trace_pets pets
    where pets.pet_id = pet_memorial_hall_settings.pet_id
      and pets.owner_user_id = auth.uid()
      and pets.life_status = 'memorial'
  )
)
with check (
  owner_user_id = auth.uid()
  and exists (
    select 1 from public.soul_trace_pets pets
    where pets.pet_id = pet_memorial_hall_settings.pet_id
      and pets.owner_user_id = auth.uid()
      and pets.life_status = 'memorial'
  )
  and (
    selected_photo_source is null
    or (selected_photo_source = 'pet_first' and exists (
      select 1 from public.pet_timeline_entries memory
      join public.pet_timeline_assets assets on assets.entry_id = memory.entry_id
      where memory.entry_id = selected_photo_entry_id
        and memory.owner_user_id = auth.uid()
        and memory.pet_id = pet_memorial_hall_settings.pet_id
        and memory.kind = 'photo'
        and assets.owner_user_id = auth.uid()
        and assets.pet_id = pet_memorial_hall_settings.pet_id
        and assets.content_type like 'image/%'
    ))
    or (selected_photo_source = 'legacy_photo' and exists (
      select 1 from public.life_archive_photo_moments memory
      join public.life_archive_photos assets on assets.moment_id = memory.moment_id
      where memory.moment_id = selected_photo_entry_id
        and memory.owner_user_id = auth.uid()
        and memory.pet_id = pet_memorial_hall_settings.pet_id
        and assets.content_type like 'image/%'
    ))
  )
  and (
    selected_letter_submission_id is null
    or exists (
      select 1 from public.soul_trace_submissions letter
      where letter.submission_id = selected_letter_submission_id
        and letter.owner_user_id = auth.uid()
        and letter.pet_id = pet_memorial_hall_settings.pet_id
    )
  )
);

revoke all on table public.pet_memorial_hall_settings from public, anon;
grant select, insert, update, delete on table public.pet_memorial_hall_settings to authenticated;

comment on table public.pet_memorial_hall_settings is
  'Owner-only Screen 22 selection referencing one existing archive photo and a private personal tribute. No media content is copied.';

notify pgrst, 'reload schema';
