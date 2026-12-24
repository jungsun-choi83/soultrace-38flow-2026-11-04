-- Add the two preference fields that do not have an existing pet-profile column.
-- walking_habits already has its own additive migration and is intentionally reused.
begin;

alter table public.soul_trace_pets
  add column if not exists special_behaviors text,
  add column if not exists family_stories text;

notify pgrst, 'reload schema';
commit;
