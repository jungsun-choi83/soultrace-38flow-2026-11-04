import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PetFirstProfile } from "@/components/pet-first-profile";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { isPetFirstArchiveEnabled, isUuid, seoulToday } from "@/lib/pet-first-archive";
import { guestPreviewProfile, loadAccessiblePetProfile, loadMemoriesPets } from "@/lib/pet-first-archive-data";
import { noIndexRobots } from "@/lib/site-url";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "우리 아이의 앨범",
  description: "반려동물 사진과 이야기를 편지 없이 저장합니다.",
  robots: noIndexRobots,
};

export default async function PetMemoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ petId: string }>;
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const { petId } = await params;
  const query = await searchParams;
  const rawActivePetId = query.pet;
  const activePetId = typeof rawActivePetId === "string" && isUuid(rawActivePetId) ? rawActivePetId : null;
  if (!isUuid(petId)) notFound();
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return <PetFirstProfile profile={guestPreviewProfile()} today={seoulToday()} pets={[]} activePetId={activePetId} />;

  // An owned pet, or one shared with this user (shown without owner-only actions).
  const result = await loadAccessiblePetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status === "not_found") notFound();

  const pets = await loadMemoriesPets(supabase, user.id, { includeShared: true });
  return <PetFirstProfile profile={result.profile} today={seoulToday()} pets={pets ?? []} activePetId={activePetId} />;
}
