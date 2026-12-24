-- Screen 23 Mood Journal additions. Additive; do not apply remotely without approval.
-- Apply after migration_memory_library.sql and the pet-first archive migrations.
-- Existing text entries and private visibility are preserved.

alter table public.pet_mood_journal
  add column if not exists mood text,
  add column if not exists journal_date date;

update public.pet_mood_journal
set journal_date = (created_at at time zone 'Asia/Seoul')::date
where journal_date is null;

alter table public.pet_mood_journal
  alter column journal_date set default current_date,
  alter column journal_date set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pet_mood_journal_mood_check'
  ) then
    alter table public.pet_mood_journal
      add constraint pet_mood_journal_mood_check
      check (mood is null or mood in ('longing', 'gratitude', 'calm', 'warmth'));
  end if;
end $$;

create table if not exists public.pet_mood_journal_attachments (
  attachment_id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.soul_trace_owners (user_id) on delete cascade,
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  journal_entry_id uuid not null references public.pet_mood_journal (entry_id) on delete cascade,
  attachment_kind text not null check (attachment_kind in ('photo', 'memory')),
  storage_bucket text,
  storage_path text unique,
  content_type text,
  byte_size bigint,
  memory_source text,
  memory_entry_id uuid,
  created_at timestamptz not null default now(),
  constraint pet_mood_journal_attachment_target_check check (
    (attachment_kind = 'photo'
      and storage_bucket = 'private-mood-journal'
      and storage_path is not null
      and content_type in ('image/jpeg', 'image/png', 'image/webp')
      and byte_size between 1 and 5242880
      and memory_source is null
      and memory_entry_id is null)
    or
    (attachment_kind = 'memory'
      and storage_bucket is null
      and storage_path is null
      and content_type is null
      and byte_size is null
      and memory_source in ('pet_first', 'legacy_photo', 'legacy_video', 'legacy_text')
      and memory_entry_id is not null)
  )
);

create index if not exists pet_mood_journal_attachments_entry_idx
  on public.pet_mood_journal_attachments (owner_user_id, pet_id, journal_entry_id, created_at);
create index if not exists pet_mood_journal_attachments_memory_idx
  on public.pet_mood_journal_attachments (memory_source, memory_entry_id)
  where memory_entry_id is not null;

alter table public.pet_mood_journal_attachments enable row level security;

drop policy if exists "Owners can manage private mood journal attachments" on public.pet_mood_journal_attachments;
create policy "Owners can manage private mood journal attachments"
on public.pet_mood_journal_attachments for all to authenticated
using (
  owner_user_id = auth.uid()
  and exists (
    select 1 from public.pet_mood_journal journal
    join public.soul_trace_pets pets on pets.pet_id = journal.pet_id
    where journal.entry_id = pet_mood_journal_attachments.journal_entry_id
      and journal.owner_user_id = auth.uid()
      and journal.pet_id = pet_mood_journal_attachments.pet_id
      and journal.visibility = 'private'
      and pets.owner_user_id = auth.uid()
      and pets.life_status = 'memorial'
  )
  and (
    (attachment_kind = 'photo' and storage_bucket = 'private-mood-journal')
    or (attachment_kind = 'memory' and (
      (memory_source = 'pet_first' and exists (
        select 1 from public.pet_timeline_entries memory
        where memory.entry_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
      or (memory_source = 'legacy_photo' and exists (
        select 1 from public.life_archive_photo_moments memory
        where memory.moment_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
      or (memory_source = 'legacy_video' and exists (
        select 1 from public.life_archive_videos memory
        where memory.video_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
      or (memory_source = 'legacy_text' and exists (
        select 1 from public.life_archive_memories memory
        where memory.memory_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
    ))
  )
)
with check (
  owner_user_id = auth.uid()
  and exists (
    select 1 from public.pet_mood_journal journal
    join public.soul_trace_pets pets on pets.pet_id = journal.pet_id
    where journal.entry_id = pet_mood_journal_attachments.journal_entry_id
      and journal.owner_user_id = auth.uid()
      and journal.pet_id = pet_mood_journal_attachments.pet_id
      and journal.visibility = 'private'
      and pets.owner_user_id = auth.uid()
      and pets.life_status = 'memorial'
  )
  and (
    (attachment_kind = 'photo'
      and storage_bucket = 'private-mood-journal'
      and storage_path like (auth.uid()::text || '/' || pet_id::text || '/' || journal_entry_id::text || '/%'))
    or (attachment_kind = 'memory' and (
      (memory_source = 'pet_first' and exists (
        select 1 from public.pet_timeline_entries memory
        where memory.entry_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
      or (memory_source = 'legacy_photo' and exists (
        select 1 from public.life_archive_photo_moments memory
        where memory.moment_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
      or (memory_source = 'legacy_video' and exists (
        select 1 from public.life_archive_videos memory
        where memory.video_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
      or (memory_source = 'legacy_text' and exists (
        select 1 from public.life_archive_memories memory
        where memory.memory_id = pet_mood_journal_attachments.memory_entry_id
          and memory.owner_user_id = auth.uid()
          and memory.pet_id = pet_mood_journal_attachments.pet_id
      ))
    ))
  )
);

revoke all on table public.pet_mood_journal_attachments from public, anon;
grant select, insert, delete on table public.pet_mood_journal_attachments to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('private-mood-journal', 'private-mood-journal', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Owners can read private mood journal uploads" on storage.objects;
create policy "Owners can read private mood journal uploads"
on storage.objects for select to authenticated
using (
  bucket_id = 'private-mood-journal'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.pet_mood_journal journal
    where journal.entry_id::text = (storage.foldername(name))[3]
      and journal.pet_id::text = (storage.foldername(name))[2]
      and journal.owner_user_id = auth.uid()
      and journal.visibility = 'private'
  )
);

drop policy if exists "Owners can upload private mood journal photos" on storage.objects;
create policy "Owners can upload private mood journal photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'private-mood-journal'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.pet_mood_journal journal
    where journal.entry_id::text = (storage.foldername(name))[3]
      and journal.pet_id::text = (storage.foldername(name))[2]
      and journal.owner_user_id = auth.uid()
      and journal.visibility = 'private'
  )
);

-- Delete stays possible after the journal row is removed; it is limited to the
-- uploader's own folder and memorial pet. Archive buckets are not covered.
drop policy if exists "Owners can delete private mood journal photos" on storage.objects;
create policy "Owners can delete private mood journal photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'private-mood-journal'
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.soul_trace_pets pets
    where pets.pet_id::text = (storage.foldername(name))[2]
      and pets.owner_user_id = auth.uid()
      and pets.life_status = 'memorial'
  )
);

comment on column public.pet_mood_journal.mood is
  'Optional private mood selection: longing, gratitude, calm, or warmth.';
comment on column public.pet_mood_journal.journal_date is
  'User-selected journal day, distinct from the automatic created_at timestamp.';
comment on table public.pet_mood_journal_attachments is
  'Private links to owner-uploaded journal photos or existing memories; never copied into Journey or family-visible albums.';
