import type { Metadata } from "next";

import { CreateHub } from "@/components/create-hub";
import { SharedPetOwnerOnly } from "@/components/family-sharing";
import { isPetFirstArchiveEnabled, isUuid, type LifeStatus } from "@/lib/pet-first-archive";
import { pickPetForCreate } from "@/lib/entry-branch";
import { listOwnedPetRefs, loadAccessiblePetProfile, loadMemoriesPets, loadPetProfile, type MemoriesPetChoice } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "특별한 추억 만들기",
  description: "기존 AI 편지와 폴라로이드를 한곳에서 만듭니다.",
  robots: noIndexRobots,
};

export default async function CreatePage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  const params = await searchParams;
  const rawPet = params.pet ?? params.petId;
  const requested = Array.isArray(rawPet) ? rawPet[0] : rawPet;

  let petId: string | null = requested && isUuid(requested) ? requested : null;
  let petName: string | null = null;
  let petOptions: MemoriesPetChoice[] = [];
  let lifeStatus: LifeStatus = "unspecified";
  let signedIn = false;
  const rawBranch = params.branch;
  const branchValue = Array.isArray(rawBranch) ? rawBranch[0] : rawBranch;
  const branch = branchValue === "living" || branchValue === "memorial" ? branchValue : null;

  if (isPetFirstArchiveEnabled()) {
    const supabase = await createSupabaseAuthServerClient();
    const user = supabase ? (await supabase.auth.getUser()).data.user : null;
    signedIn = Boolean(user);
    if (supabase && user) {
      if (petId) {
        const result = await loadPetProfile(supabase, user.id, petId);
        if (result.status === "ok") {
          lifeStatus = result.profile.lifeStatus;
          petName = result.profile.petName;
        } else {
          // Letters and Polaroids are the owner's: a pet shared with this user
          // keeps its tabs but explains that here instead of opening the hub.
          const shared = result.status === "not_found" ? await loadAccessiblePetProfile(supabase, user.id, petId) : null;
          if (shared?.status === "ok" && shared.profile.access === "family") {
            return <SharedPetOwnerOnly pet={{ petId: shared.profile.petId, petName: shared.profile.petName, lifeStatus: shared.profile.lifeStatus, access: "family" }} />;
          }
          petId = null;
        }
      } else {
        const pets = await listOwnedPetRefs(supabase, user.id);
        const pet = pets ? pickPetForCreate(pets, branch) : null;
        if (pet) {
          petId = pet.petId;
          petName = pet.petName;
          lifeStatus = pet.lifeStatus;
        }
      }
      if (petId) {
        const pets = await loadMemoriesPets(supabase, user.id);
        petOptions = pets ?? [];
        if (!petOptions.some((pet) => pet.petId === petId) && petName) {
          petOptions = [...petOptions, { petId, petName, lifeStatus, species: null, avatarUrl: null, avatarFullUrl: null }];
        }
      }
    }
  }

  if (lifeStatus === "unspecified" && branch) lifeStatus = branch;

  return <CreateHub petId={petId} pets={petOptions} lifeStatus={lifeStatus} signedIn={signedIn} />;
}
