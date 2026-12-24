-- DRAFT FOR REVIEW. Not applied.
-- Durable private classification for Mood Journal entries saved in the pet
-- timeline, and database-level family restrictions based on it.
--
-- The classification lives in its own table. No timeline or asset row is
-- changed, moved or deleted. It is added automatically for every entry saved
-- with the journal title, and stays when the title or kind later changes.
--
-- Requires the pet-first timeline tables and migration_family_sharing.sql.
-- Run as postgres (SQL editor). Stops without changes if the table exists.
--
-- Cannot classify: an entry that was renamed before this runs.
-- Check first how many entries will be classified:
--   select count(*) from public.pet_timeline_entries
--   where kind = 'text' and title = '마음 기록';
--
-- Rollback (removes the protection and the classification, not any entry):
--   drop policy if exists "Mood Journal files stay owner only" on storage.objects;
--   drop policy if exists "Mood Journal media stays owner only" on public.pet_timeline_assets;
--   drop policy if exists "Mood Journal entries stay owner only" on public.pet_timeline_entries;
--   drop trigger if exists pet_timeline_entries_classify_journal on public.pet_timeline_entries;
--   drop function if exists public.classify_journal_timeline_entry();
--   drop function if exists public.is_journal_timeline_entry(uuid);
--   drop table if exists public.pet_timeline_private_entries;

begin;

-- No entry can be written between the trigger and the initial classification.
lock table public.pet_timeline_entries in share row exclusive mode;

create table public.pet_timeline_private_entries (
  entry_id uuid primary key references public.pet_timeline_entries (entry_id) on delete cascade,
  owner_user_id uuid not null references public.soul_trace_owners (user_id) on delete cascade,
  classified_at timestamptz not null default now()
);

alter table public.pet_timeline_private_entries enable row level security;

-- Owners may see their own marks. Nobody can add, change or remove one directly.
revoke all on table public.pet_timeline_private_entries from public, anon, authenticated, service_role;
grant select on table public.pet_timeline_private_entries to authenticated;

create policy "Owners can see their journal classification"
on public.pet_timeline_private_entries for select to authenticated
using (owner_user_id = auth.uid());

create function public.classify_journal_timeline_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'text' and new.title is not distinct from '마음 기록' then
    insert into public.pet_timeline_private_entries (entry_id, owner_user_id)
    values (new.entry_id, new.owner_user_id)
    on conflict (entry_id) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function public.classify_journal_timeline_entry() from public, anon, authenticated, service_role;

create trigger pet_timeline_entries_classify_journal
after insert or update of kind, title on public.pet_timeline_entries
for each row execute function public.classify_journal_timeline_entry();

insert into public.pet_timeline_private_entries (entry_id, owner_user_id)
select entry_id, owner_user_id
  from public.pet_timeline_entries
 where kind = 'text' and title = '마음 기록';

-- Policies for family members cannot read the marks themselves, so they ask here.
create function public.is_journal_timeline_entry(p_entry uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pet_timeline_private_entries j where j.entry_id = p_entry
  );
$$;

revoke all on function public.is_journal_timeline_entry(uuid) from public, anon, authenticated, service_role;
grant execute on function public.is_journal_timeline_entry(uuid) to authenticated;

-- RESTRICTIVE policies narrow what the permissive owner and family policies
-- allow together. Existing policies are unchanged; owners are unaffected.
create policy "Mood Journal entries stay owner only"
on public.pet_timeline_entries
as restrictive for select to authenticated
using (
  owner_user_id = auth.uid()
  or not public.is_journal_timeline_entry(entry_id)
);

-- The entry lookup runs under the caller's own entry policies, so an asset is
-- visible to family only when its entry is.
create policy "Mood Journal media stays owner only"
on public.pet_timeline_assets
as restrictive for select to authenticated
using (
  owner_user_id = auth.uid()
  or exists (
    select 1 from public.pet_timeline_entries entries
    where entries.entry_id = pet_timeline_assets.entry_id
  )
);

-- Timeline files are <owner>/<pet>/pet-first/<entry>/<file>. Other buckets and
-- paths are left to the existing policies.
create policy "Mood Journal files stay owner only"
on storage.objects
as restrictive for select to authenticated
using (
  bucket_id not in ('life-archive-photos', 'life-archive-videos')
  or (storage.foldername(name))[1] = auth.uid()::text
  or case
       when (storage.foldername(name))[4] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       then not public.is_journal_timeline_entry(((storage.foldername(name))[4])::uuid)
       else true
     end
);

notify pgrst, 'reload schema';

commit;
