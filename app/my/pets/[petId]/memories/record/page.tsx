import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PetMemoryRecorderScreen } from "@/components/pet-memory-recorder-screen";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { authEntryForPage } from "@/lib/auth-redirect";
import type { ServerSearchParams } from "@/lib/search-params";
import { memoriesMonthHref } from "@/lib/memory-library";
import { isPetFirstArchiveEnabled, isUuid, seoulToday } from "@/lib/pet-first-archive";
import { loadMemoriesPets, loadPetProfile } from "@/lib/pet-first-archive-data";
import { resolvePetRole } from "@/lib/pet-family-server";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Record a Memory",
  description: "Add a photo, video, or written memory for your pet.",
  robots: noIndexRobots,
};

/** "Keep today's memory": the recording screen. Saving returns to the pet's Memories. */
export default async function PetMemoryRecordPage({ params, searchParams }: { params: Promise<{ petId: string }>; searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const { petId } = await params;
  if (!isUuid(petId)) notFound();

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(`/my/pets/${petId}/memories/record`, await searchParams));

  const result = await loadPetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status === "not_found") {
    // Recording is the owner's. A family member opens the same pet's Memories, view-only.
    if ((await resolvePetRole(supabase, user.id, petId)) === "family") redirect(memoriesMonthHref(petId));
    notFound();
  }

  const pets = await loadMemoriesPets(supabase, user.id);
  return <PetMemoryRecorderScreen profile={result.profile} pets={pets ?? undefined} today={seoulToday()} />;
}
