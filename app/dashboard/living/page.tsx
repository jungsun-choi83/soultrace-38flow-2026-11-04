import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { LivingHome } from "@/components/living-home";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { fallbackHomePath, redirectForSelectedPet } from "@/lib/entry-branch";
import { loadEntryHome } from "@/lib/load-entry-home";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import { MISSING_PET_PATH, branchHomePetId, requestedPetMissing } from "@/lib/remembered-pet";
import { readRememberedPet } from "@/lib/remembered-pet-server";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "우리 아이와 함께하는 오늘",
  description: "지금 함께 있는 아이의 오늘, 추억, 편지, 폴라로이드, 목걸이 홈입니다.",
  robots: noIndexRobots,
};

export default async function LivingDashboardPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const rawPet = params.pet;
  const requested = Array.isArray(rawPet) ? rawPet[0] : rawPet;
  const home = await loadEntryHome();
  if (home.unavailable) return <PetFirstUnavailable />;
  // A pet named in the address wins; with none, the remembered pet when it belongs here.
  const remembered = home.signedIn ? await readRememberedPet() : null;
  // A named pet this account cannot open never becomes another pet.
  if (home.signedIn && requestedPetMissing(home.pets, requested)) redirect(MISSING_PET_PATH);
  const homePetId = branchHomePetId(home.pets, "living", requested, remembered);
  const selected = home.pets.find((pet) => pet.petId === homePetId) ?? null;
  const jump = redirectForSelectedPet("living", selected) ?? fallbackHomePath("living", home.pets, selected);
  if (jump) redirect(jump);

  return (
    <LivingHome
      signedIn={home.signedIn}
      accountId={home.accountId}
      pets={home.pets}
      recent={home.recent}
      selectedPetId={selected?.petId ?? null}
    />
  );
}
