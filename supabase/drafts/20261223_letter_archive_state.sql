-- Review before applying. A null tone identifies letters saved under the
-- historical automatic archive behavior, including existing version 2 letters.
begin;
alter table public.soul_trace_profiles
  add column if not exists letter_tone text check (letter_tone in ('bright', 'calm', 'warm')),
  add column if not exists letter_archived_at timestamptz;
notify pgrst, 'reload schema';
commit;
