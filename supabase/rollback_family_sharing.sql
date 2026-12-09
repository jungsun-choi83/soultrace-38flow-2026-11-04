-- Staging rollback for migration_family_sharing.sql. Deletes all family members
-- and invitation links. Owners and their pets, memories and walks are untouched.
-- Do not run on production without approval.

drop policy if exists "Family can read shared pet media" on storage.objects;
drop policy if exists "Family can read shared pet timeline assets" on public.pet_timeline_assets;
drop policy if exists "Family can read shared pet timeline entries" on public.pet_timeline_entries;
drop policy if exists "Family can read shared pets" on public.soul_trace_pets;

drop function if exists public.remove_pet_member(uuid, uuid);
drop function if exists public.revoke_pet_invitation(uuid, uuid);
drop function if exists public.accept_pet_invitation(text, text);
drop function if exists public.preview_pet_invitation(text);
drop function if exists public.create_pet_invitation(uuid);
drop function if exists public.pet_family(uuid);
drop function if exists public.can_read_pet_media(text);
drop function if exists public.pet_people(uuid);
drop function if exists public.list_shared_pets();
drop function if exists public.pet_access_role(uuid);

-- Walks (migration_pet_walks.sql) depend on can_access_pet: put back its
-- owner-only form if walks exist, otherwise remove it.
do $$
begin
  if to_regclass('public.pet_walk_sessions') is not null then
    execute $fn$
      create or replace function public.can_access_pet(p_pet_id uuid)
      returns boolean
      language sql
      stable
      security definer
      set search_path = ''
      as $body$
        select auth.uid() is not null and exists (
          select 1 from public.soul_trace_pets pets
          where pets.pet_id = p_pet_id
            and pets.owner_user_id = auth.uid()
        );
      $body$
    $fn$;
  else
    execute 'drop function if exists public.can_access_pet(uuid)';
  end if;
end $$;

drop function if exists public.is_pet_member(uuid);
drop table if exists public.pet_invitations;
drop table if exists public.pet_members;
