import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PetKnowYourPet } from "@/components/pet-know-your-pet";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { guestPreviewProfile, loadAccessiblePetProfile, loadMemoriesPets } from "@/lib/pet-first-archive-data";
import { noIndexRobots } from "@/lib/site-url";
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
}: {
  params: Promise<{ petId: string }>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const { petId } = await params;
  if (!isUuid(petId)) notFound();
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return <PetKnowYourPet profile={guestPreviewProfile()} pets={[]} canEdit={false} />;

  // An owned pet, or one shared with this user (shown without owner-only actions).
  const result = await loadAccessiblePetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status === "not_found") notFound();

  const pets = await loadMemoriesPets(supabase, user.id, { includeShared: true });
  return <PetKnowYourPet profile={result.profile} pets={pets ?? []} canEdit={result.profile.access !== "family"} />;
}
