import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PetRoster } from "@/components/pet-roster";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { authEntryForPage } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadPetHome } from "@/lib/pet-first-archive-data";
import { ensureOwnerRow } from "@/lib/pet-first-archive-server";
import { loadPetRosterForUser } from "@/lib/pet-roster-loader";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import type { ServerSearchParams } from "@/lib/search-params";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "내 아이",
  description: "우리 아이 프로필과 상태를 관리합니다.",
  robots: noIndexRobots,
};

export default async function MyPetsPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  const params = await searchParams;
  if (!supabase || !user) redirect(authEntryForPage("/my/pets", params));
  const rawPet = params.pet;
  const activePetId = typeof rawPet === "string" && isUuid(rawPet) ? rawPet : null;

  const roster = await loadPetRosterForUser(
    user.id,
    async (userId) => (await ensureOwnerRow(supabase, userId)) === null,
    // Owned pets and pets shared with this user; the roster marks shared ones.
    (userId) => loadPetHome(supabase, userId, { includeShared: true }),
  );
  if (roster.status === "unavailable") return <PetFirstUnavailable />;
  // A pet named in the address that this account cannot open is dropped from the
  // address (never shown as another pet's selection).
  if (rawPet !== undefined && !roster.pets.some((pet) => pet.petId === activePetId)) redirect("/my/pets");
  const manageValue = params.manage;
  const manageMode = (Array.isArray(manageValue) ? manageValue[0] : manageValue) === "1";
  const backValue = params.back;
  const manageBack = Array.isArray(backValue) ? backValue[0] ?? null : backValue ?? null;
  return <PetRoster pets={roster.pets} activePetId={activePetId} manageMode={manageMode} manageBack={manageBack} />;
}
