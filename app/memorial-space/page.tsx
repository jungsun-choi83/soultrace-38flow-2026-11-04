import type { Metadata } from "next";
import { singleParam, withBack } from "@/lib/back-link";
import { notFound, redirect } from "next/navigation";

import { MemorialSpace, MemorialSpaceClosed } from "@/components/memorial-space";
import { isMemorialHallBackground } from "@/lib/memorial-hall";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { decideMemorialSpaceAccess } from "@/lib/memory-library";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { guestPreviewProfile, loadPetProfile, pickOwnedPet } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "추모관",
  description: "떠나보낸 아이의 보호자만 보는 개인 기억 공간입니다. 기존 AI 편지 페이지와는 다릅니다.",
  robots: noIndexRobots,
};

export default async function MemorialSpacePage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const hallDraftFlag = singleParam(params.hallDraft) === "1";
  const hallPhotoSourceRaw = singleParam(params.hallPhotoSource);
  const hallPhotoEntryId = singleParam(params.hallPhotoEntryId);
  const hallBackgroundRaw = singleParam(params.hallBackground);
  const initialHallDraft = hallDraftFlag ? {
    photo: (hallPhotoSourceRaw === "pet_first" || hallPhotoSourceRaw === "legacy_photo") && hallPhotoEntryId && isUuid(hallPhotoEntryId)
      ? { source: hallPhotoSourceRaw as "pet_first" | "legacy_photo", entryId: hallPhotoEntryId }
      : null,
  } : undefined;
  const initialBackground = hallDraftFlag && isMemorialHallBackground(hallBackgroundRaw) ? hallBackgroundRaw : undefined;
  const rawPet = params.pet;
  const petId = Array.isArray(rawPet) ? rawPet[0] : rawPet;

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return <MemorialSpace profile={guestPreviewProfile("memorial")} />;
  // A pet named in the address is never swapped for another pet.
  if (petId && !isUuid(petId)) return <MemorialSpaceClosed reason="not_found" />;
  if (!petId) {
    const memorialPet = await pickOwnedPet(supabase, user.id, "memorial");
    // From the "above the clouds" home, still open the quiet room as a preview
    // until a memorial pet is registered.
    if (!memorialPet) return <MemorialSpace profile={guestPreviewProfile("memorial")} />;
    redirect(withBack(`/memorial-space?pet=${memorialPet.petId}`, singleParam(params.back)));
  }

  const result = await loadPetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status === "not_found") return <MemorialSpaceClosed reason="not_found" />;

  const access = decideMemorialSpaceAccess(user.id, user.id, result.profile.lifeStatus);
  if (access === "not_memorial") {
    // Living/unspecified pet query → quiet-room preview instead of a hard stop.
    return <MemorialSpace profile={guestPreviewProfile("memorial")} />;
  }

  return <MemorialSpace profile={result.profile} initialDraft={initialHallDraft} initialBackground={initialBackground} />;
}
