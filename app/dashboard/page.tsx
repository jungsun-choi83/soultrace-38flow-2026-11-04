import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { WelcomeBack } from "@/components/welcome-back";
import { dashboardHomePath } from "@/lib/entry-branch";
import { readPreferredHomePet } from "@/lib/home-preference-server";
import { loadEntryHome } from "@/lib/load-entry-home";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { MISSING_PET_PATH, dashboardPetId, requestedPetMissing } from "@/lib/remembered-pet";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "홈",
  description: "선택한 반려동물의 상태로 홈을 엽니다.",
  robots: noIndexRobots,
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const rawPet = params.pet;
  const requested = Array.isArray(rawPet) ? rawPet[0] : rawPet;
  const selectedPetId = requested && isUuid(requested) ? requested : null;
  const home = await loadEntryHome();
  if (!home.signedIn) redirect("/choose");
  if (home.unavailable) return <PetFirstUnavailable />;
  // Explicit accessible pet links win, then "Remember my choice" (never the last pet
  // viewed). ?switch=1 shows Welcome Back even when a choice is remembered.
  if (requestedPetMissing(home.pets, requested)) redirect(MISSING_PET_PATH);
  const preferred = await readPreferredHomePet(home);
  const petId = dashboardPetId(home.pets, selectedPetId, params.switch === "1" ? null : preferred);
  if (!petId && home.pets.length > 1) return <WelcomeBack pets={home.pets} displayName={home.displayName} remembered={Boolean(preferred)} />;
  redirect(dashboardHomePath(home.pets, petId));
}
