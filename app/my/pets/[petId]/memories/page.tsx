import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { authEntryPath } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { legacyAlbumHref } from "@/lib/memory-library";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Pet Memories",
  description: "A pet's saved memories, organized by date.",
  robots: noIndexRobots,
};

/**
 * The old per-pet Album. Its Record, Collection and Together now live in the
 * unified Memories page (with the timeline and the recording screen), so this
 * address opens that page for the same pet, keeping its month and `back`.
 * Owner and family permissions are applied there, as for the Memories tab.
 */
export default async function PetMemoriesPage({
  params,
  searchParams,
}: {
  params: Promise<{ petId: string }>;
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const { petId } = await params;
  if (!isUuid(petId)) notFound();
  const target = legacyAlbumHref(petId, await searchParams);

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryPath(target));
  redirect(target);
}
