-- DRAFT FOR REVIEW. Not applied.
-- Private Mood Journal storage only.
--
-- Consolidates the journal parts of migration_memory_library.sql and
-- migration_mood_journal_details_and_attachments.sql. It leaves out their
-- timeline column changes and Beam scene table. Table privileges are narrower:
-- authenticated gets select, insert and delete; service_role gets none.
--
-- Historical entries stored in pet_timeline_entries are not read, copied, moved
-- or deleted here. Before applying, deploy a journal route that reads both
-- places; otherwise those entries stop appearing once this table exists.
--
-- Stops without changes if a journal table already exists.
--
-- Rollback (only while both journal tables and the bucket are still empty):
--   drop function public.export_my_mood_journal();
--   drop policy if exists "Owners can read private mood journal uploads" on storage.objects;
--   drop policy if exists "Owners can upload private mood journal photos" on storage.objects;
--   drop policy if exists "Owners can delete private mood journal photos" on storage.objects;
--   drop table public.pet_mood_journal_attachments;
--   drop table public.pet_mood_journal;
--   then remove the empty private-mood-journal bucket in the Storage dashboard.

begin;

create table public.pet_mood_journal (
  entry_id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references public.soul_trace_owners (user_id) on delete cascade,
  pet_id uuid not null references public.soul_trace_pets (pet_id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  mood text constraint pet_mood_journal_mood_check
    check (mood is null or mood in ('longing', 'gratitude', 'calm', 'warmth')),
  journal_date date not null default ((now() at time zone 'Asia/Seoul')::date),
  visibility text not null default 'private' check (visibility = 'private'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index pet_mood_journal_pet_idx
  on public.pet_mood_journal (owner_user_id, pet_id, created_at desc);

create table public.pet_mood_journal_attachments (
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

create index pet_mood_journal_attachments_entry_idx
  on public.pet_mood_journal_attachments (owner_user_id, pet_id, journal_entry_id, created_at);
create index pet_mood_journal_attachments_memory_idx
  on public.pet_mood_journal_attachments (memory_source, memory_entry_id)
  where memory_entry_id is not null;

alter table public.pet_mood_journal enable row level security;
alter table public.pet_mood_journal_attachments enable row level security;

revoke all on table public.pet_mood_journal from public, anon, authenticated, service_role;
revoke all on table public.pet_mood_journal_attachments from public, anon, authenticated, service_role;
grant select, insert, delete on table public.pet_mood_journal to authenticated;
grant select, insert, delete on table public.pet_mood_journal_attachments to authenticated;

create policy "Owners can manage private mood journal"
on public.pet_mood_journal for all to authenticated
using (
  owner_user_id = auth.uid()
  and visibility = 'private'
  and exists (
    select 1 from public.soul_trace_pets pets
    where pets.pet_id = pet_mood_journal.pet_id
      and pets.owner_user_id = auth.uid()
      and pets.life_status = 'memorial'
  )
)
with check (
  owner_user_id = auth.uid()
  and visibility = 'private'
  and exists (
    select 1 from public.soul_trace_pets pets
    where pets.pet_id = pet_mood_journal.pet_id
      and pets.owner_user_id = auth.uid()
      and pets.life_status = 'memorial'
  )
);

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

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('private-mood-journal', 'private-mood-journal', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Storage deletes need read access too, and the app deletes the journal row before
-- its photos. So this rule must not depend on that row: it uses the owner's own
-- folder and memorial pet, the same condition as the delete rule below.
create policy "Owners can read private mood journal uploads"
on storage.objects for select to authenticated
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
-- uploader's own folder and memorial pet.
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

-- Account export. The table policies show journal rows only while the pet is
-- memorial; this returns the signed-in user's own records whatever the pet's
-- status. It takes no arguments and grants no access to anyone else's rows.
create function public.export_my_mood_journal()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'entries', coalesce((
      select jsonb_agg(to_jsonb(j) order by j.created_at, j.entry_id)
        from public.pet_mood_journal j
       where j.owner_user_id = auth.uid()
    ), '[]'::jsonb),
    'attachments', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at, a.attachment_id)
        from public.pet_mood_journal_attachments a
       where a.owner_user_id = auth.uid()
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.export_my_mood_journal() from public, anon, authenticated, service_role;
grant execute on function public.export_my_mood_journal() to authenticated;

notify pgrst, 'reload schema';

commit;
