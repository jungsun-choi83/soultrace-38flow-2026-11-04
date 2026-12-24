import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { BeamScenesLibrary } from "@/components/beam-scenes-library";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { authEntryForPage } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadMemoriesPets, loadPetProfile, pickOwnedPet } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = { title: "Saved Eternal Beam Scenes", robots: noIndexRobots };

export default async function BeamScenesPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const rawPet = Array.isArray(params.pet) ? params.pet[0] : params.pet;
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(`/beam/scenes${rawPet ? `?pet=${encodeURIComponent(rawPet)}` : ""}`, params));
  if (rawPet && !isUuid(rawPet)) notFound();
  if (!rawPet) {
    const pet = await pickOwnedPet(supabase, user.id);
    if (!pet) redirect("/my/pets/new");
    redirect(`/beam/scenes?pet=${encodeURIComponent(pet.petId)}`);
  }
  const result = await loadPetProfile(supabase, user.id, rawPet);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status === "not_found") notFound();
  const pets = await loadMemoriesPets(supabase, user.id);
  const avatarUrl = pets?.find((pet) => pet.petId === rawPet)?.avatarUrl ?? null;
  return <BeamScenesLibrary petId={result.profile.petId} petName={result.profile.petName} lifeStatus={result.profile.lifeStatus} avatarUrl={avatarUrl} />;
}
