-- Adds the owner's personal tribute to the existing private Memorial Hall
-- settings row. Run after migration_memorial_hall_selections.sql.
-- This migration is additive and must not be applied remotely without approval.

alter table public.pet_memorial_hall_settings
  add column if not exists personal_tribute text;

alter table public.pet_memorial_hall_settings
  drop constraint if exists pet_memorial_hall_tribute_length_check;

alter table public.pet_memorial_hall_settings
  add constraint pet_memorial_hall_tribute_length_check
  check (personal_tribute is null or char_length(personal_tribute) <= 2000);

comment on column public.pet_memorial_hall_settings.personal_tribute is
  'Private owner-written Memorial Hall tribute, limited to 2000 characters.';

notify pgrst, 'reload schema';
