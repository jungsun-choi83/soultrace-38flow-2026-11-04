import "server-only";

import { notFound, redirect } from "next/navigation";

import { authEntryForPage } from "@/lib/auth-redirect";
import { singleParam, withBack } from "@/lib/back-link";
import { isUuid } from "@/lib/pet-first-archive";
import { loadPetHome, type HomePet } from "@/lib/pet-first-archive-data";
import { loadPetPeople } from "@/lib/pet-family-server";
import { loadPetWalkState } from "@/lib/pet-walks-server";
import { nameWalks, walkPagePath, type PetWalkState } from "@/lib/pet-walks";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export type WalkPetOption = Pick<HomePet, "petId" | "petName" | "lifeStatus" | "species" | "avatarUrl" | "access">;

export type WalkPageProps =
  | { status: "no_pet" }
  | { status: "unavailable" }
  | {
      status: "ready" | "not_ready" | "load_failed";
      viewerUserId: string;
      pet: WalkPetOption;
      /** Living pets the walk screen can switch between. */
      pets: WalkPetOption[];
      state: PetWalkState | null;
    };

/**
 * Loads the walk screen for the selected pet (`?pet=`), owned or shared with the
 * user. Without a usable pet it opens the first living pet, like the collar home.
 * Signed-out visitors go to sign-in and come back to the same screen.
 */
export async function loadWalkPage(params: ServerSearchParams, page: "history" | "start"): Promise<WalkPageProps> {
  const rawPet = params.pet;
  const requested = Array.isArray(rawPet) ? rawPet[0] : rawPet;
  const requestedPetId = requested && isUuid(requested) ? requested : null;

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(walkPagePath(null, page), params));

  const home = await loadPetHome(supabase, user.id, { includeShared: true });
  if (!home) return { status: "unavailable" };
  const owned: WalkPetOption[] = home.pets.map(({ petId, petName, lifeStatus, species, avatarUrl, access }) => ({
    petId, petName, lifeStatus, species, avatarUrl, access,
  }));

  // A pet named in the address is never swapped for another pet.
  if (requested && !requestedPetId) notFound();
  if (!requestedPetId) {
    const living = owned.find((pet) => pet.lifeStatus === "living");
    if (living) redirect(withBack(walkPagePath(living.petId, page), singleParam(params.back)));
    return { status: "no_pet" };
  }

  const pet = owned.find((item) => item.petId === requestedPetId);
  if (!pet) notFound();
  const pets = owned.filter((item) => item.lifeStatus === "living" || item.petId === pet.petId);

  const [walks, people] = await Promise.all([loadPetWalkState(supabase, pet.petId), loadPetPeople(supabase, pet.petId)]);
  if (walks.status === "ok") return { status: "ready", viewerUserId: user.id, pet, pets, state: nameWalks(walks.state, user.id, people) };
  return { status: walks.status === "not_ready" ? "not_ready" : "load_failed", viewerUserId: user.id, pet, pets, state: null };
}
