import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PetProfileForm } from "@/components/pet-profile-form";
import { StorybookShell } from "@/components/pet-form-shell";
import { authEntryForPage } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadMemoriesPets, loadPetProfile } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "프로필 수정",
  robots: noIndexRobots,
};

export default async function EditPetPage({
  params,
  searchParams,
}: {
  params: Promise<{ petId: string }>;
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const { petId } = await params;
  const query = await searchParams;
  const rawPhotoError = Array.isArray(query.photoError) ? query.photoError[0] : query.photoError;
  const rawContinueTo = Array.isArray(query.continueTo) ? query.continueTo[0] : query.continueTo;
  const focus = Array.isArray(query.focus) ? query.focus[0] : query.focus;
  if (!isUuid(petId)) notFound();
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(`/my/pets/${petId}/edit`, query));

  const result = await loadPetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") notFound();
  if (result.status === "not_found") notFound();
  const pets = await loadMemoriesPets(supabase, user.id);
  const avatarUrl = pets?.find((pet) => pet.petId === result.profile.petId)?.avatarUrl ?? null;

  return (
    <StorybookShell backHref={`/my/pets/${encodeURIComponent(petId)}?pet=${encodeURIComponent(petId)}`} titleKey="editPet" petId={petId} lifeStatus={result.profile.lifeStatus}>
      <PetProfileForm
        mode="edit"
        petId={result.profile.petId}
        photoPreviewUrl={avatarUrl}
        continueTo={rawContinueTo ?? null}
        initialError={rawPhotoError === "1" ? "photo" : null}
        showStatus={focus === "status"}
        initial={{
          petName: result.profile.petName,
          lifeStatus: result.profile.lifeStatus,
          species: result.profile.species,
          birthday: result.profile.birthday,
          adoptedOn: result.profile.adoptedOn,
          traits: result.profile.traits,
        }}
      />
    </StorybookShell>
  );
}
