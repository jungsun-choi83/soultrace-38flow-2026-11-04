import "server-only";

import { notFound, redirect } from "next/navigation";

import type { FamilyPet } from "@/components/family-sharing";
import { authEntryForPage } from "@/lib/auth-redirect";
import { singleParam, withBack } from "@/lib/back-link";
import { isUuid } from "@/lib/pet-first-archive";
import { loadAccessiblePetProfile, loadPetHome } from "@/lib/pet-first-archive-data";
import { familyPagePath, type FamilyOverview } from "@/lib/pet-family";
import { loadFamilyOverview } from "@/lib/pet-family-server";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export type FamilyPageData = {
  pet: FamilyPet | null;
  overview: FamilyOverview | null;
  status: "ready" | "not_ready" | "unavailable" | "no_pet";
};

/**
 * The selected pet (`?pet=`, owned or shared) for the family screens. Without
 * one it opens the user's first pet. Signed-out visitors sign in and come back.
 */
export async function loadFamilyPage(params: ServerSearchParams, page: "family" | "invite"): Promise<FamilyPageData> {
  const raw = params.pet;
  const requested = Array.isArray(raw) ? raw[0] : raw;
  const petId = requested && isUuid(requested) ? requested : null;

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(familyPagePath(null, page), params));

  // A pet named in the address is never swapped for another pet.
  if (requested && !petId) notFound();
  if (!petId) {
    const home = await loadPetHome(supabase, user.id, { includeShared: true });
    const first = home?.pets[0];
    if (first) redirect(withBack(familyPagePath(first.petId, page), singleParam(params.back)));
    return { pet: null, overview: null, status: home ? "no_pet" : "unavailable" };
  }

  const profile = await loadAccessiblePetProfile(supabase, user.id, petId);
  if (profile.status === "unavailable") return { pet: null, overview: null, status: "unavailable" };
  if (profile.status === "not_found") notFound();
  const pet: FamilyPet = {
    petId: profile.profile.petId,
    petName: profile.profile.petName,
    lifeStatus: profile.profile.lifeStatus,
    access: profile.profile.access ?? "owner",
  };
  // Inviting is the owner's; a family member opening the invite screen sees the family list.
  if (page === "invite" && pet.access !== "owner") redirect(familyPagePath(pet.petId));

  const family = await loadFamilyOverview(supabase, pet.petId);
  if (family.status === "ok") return { pet, overview: family.overview, status: "ready" };
  if (family.status === "not_found") notFound();
  return { pet, overview: null, status: family.status === "not_ready" ? "not_ready" : "unavailable" };
}
