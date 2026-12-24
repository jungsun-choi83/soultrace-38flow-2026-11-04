import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MemoryEditScreen } from "@/components/memory-edit-screen";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { authEntryForPage } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadAccessiblePetProfile } from "@/lib/pet-first-archive-data";
import { noIndexRobots } from "@/lib/site-url";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = { title: "Edit Memory", robots: noIndexRobots };

export default async function EditMemoryPage({ params, searchParams }: { params: Promise<{ petId: string; entryId: string }>; searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const { petId, entryId } = await params;
  if (!isUuid(petId) || !isUuid(entryId)) notFound();
  const query = await searchParams;
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(`/my/pets/${petId}/memories/${entryId}/edit`, query));
  const result = await loadAccessiblePetProfile(supabase, user.id, petId);
  if (result.status === "unavailable") return <PetFirstUnavailable />;
  if (result.status !== "ok" || result.profile.access === "family") notFound();
  return <MemoryEditScreen pet={result.profile} entryId={entryId} />;
}
