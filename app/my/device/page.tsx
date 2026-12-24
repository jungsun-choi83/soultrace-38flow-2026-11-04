import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { CollarStudioRoute } from "@/components/collar-studio";
import { singleParam, withBack } from "@/lib/back-link";
import { pickCollarPet } from "@/lib/collar-config";
import { readRememberedPet } from "@/lib/remembered-pet-server";
import { DeviceLivingOnly } from "@/components/device-living-only";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { decideDeviceAccess } from "@/lib/memory-library";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadMemoriesPets, loadPetHome, loadPetProfile } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "스마트 목걸이",
  description: "스마트 목걸이 화면을 미리 봅니다. 실제 블루투스 연결은 아직 없습니다.",
  robots: noIndexRobots,
};

export default async function DevicePage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const rawPet = params.pet;
  const petId = Array.isArray(rawPet) ? rawPet[0] : rawPet;

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) {
    const previewPetId = petId && isUuid(petId) ? petId : null;
    return <CollarStudioRoute step="hub" pet={previewPetId ? { petId: previewPetId, petName: "우리 아이", ownerUserId: null } : null} />;
  }

  // A pet named in the address is never swapped for another pet.
  if (petId && !isUuid(petId)) notFound();
  if (!petId) {
    const home = await loadPetHome(supabase, user.id);
    const pets = home?.pets ?? [];
    // The pet the user was last on stays the pet, even when it cannot use a Collar.
    const decision = pickCollarPet(pets, null, await readRememberedPet());
    const keepBack = (href: string) => withBack(href, singleParam(params.back));
    if (decision.kind === "pet") redirect(keepBack(`/my/device?pet=${decision.petId}`));
    if (decision.kind === "living_only") {
      const remembered = pets.find((pet) => pet.petId === decision.petId);
      if (remembered) return <DeviceLivingOnly petName={remembered.petName} petId={remembered.petId} lifeStatus={remembered.lifeStatus} />;
    }
    const collarPet = pets.find((pet) => pet.lifeStatus === "living") ?? pets.find((pet) => pet.lifeStatus !== "memorial");
    if (collarPet) redirect(keepBack(`/my/device?pet=${collarPet.petId}`));
    const memorial = pets.find((pet) => pet.lifeStatus === "memorial");
    if (memorial) return <DeviceLivingOnly petName={memorial.petName} petId={memorial.petId} lifeStatus={memorial.lifeStatus} />;
    return <CollarStudioRoute step="hub" pet={null} />;
  }

  const result = await loadPetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status === "not_found") notFound();
  if (decideDeviceAccess(user.id, user.id, result.profile.lifeStatus) === "not_living") {
    return <DeviceLivingOnly petName={result.profile.petName} petId={result.profile.petId} lifeStatus={result.profile.lifeStatus} />;
  }

  const pets = await loadMemoriesPets(supabase, user.id);
  const petChoices = (pets ?? []).map((item) => ({ petId: item.petId, petName: item.petName, lifeStatus: item.lifeStatus, avatarUrl: item.avatarUrl }));
  return <CollarStudioRoute step="hub" pet={{ petId: result.profile.petId, petName: result.profile.petName, ownerUserId: user.id, lifeStatus: result.profile.lifeStatus, avatarUrl: petChoices.find((item) => item.petId === result.profile.petId)?.avatarUrl ?? null }} petChoices={petChoices} />;
}
