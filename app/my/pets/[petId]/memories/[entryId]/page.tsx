import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { withBack, safeBackPath } from "@/lib/back-link";
import { memoryDetailHref } from "@/lib/memory-library";
import { MemoryDetailsScreen } from "@/components/memory-details-screen";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { authEntryForPage } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadAccessiblePetProfile } from "@/lib/pet-first-archive-data";
import { noIndexRobots } from "@/lib/site-url";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Memory Details",
  description: "View a saved memory for your pet.",
  robots: noIndexRobots,
};

export default async function MemoryDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ petId: string; entryId: string }>;
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const { petId, entryId } = await params;
  // Old gallery links used virtual Polaroid IDs as timeline UUIDs.
  const legacyId = /^polaroid(?::|%3a)(.+)$/i.exec(entryId)?.[1];
  if (isUuid(petId) && legacyId && isUuid(legacyId)) {
    redirect(withBack(memoryDetailHref(petId, "polaroid:" + legacyId), safeBackPath((await searchParams).back)));
  }
  if (!isUuid(petId) || !isUuid(entryId)) notFound();

  const paramsValue = await searchParams;
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(`/my/pets/${petId}/memories/${entryId}`, paramsValue));

  const result = await loadAccessiblePetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status !== "ok") notFound();

  return <MemoryDetailsScreen pet={result.profile} entryId={entryId} />;
}
