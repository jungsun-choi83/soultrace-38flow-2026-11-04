import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ConnectedDevicesOverview } from "@/components/connected-devices-overview";
import { authEntryForPage } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadAccessiblePetProfile } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Connected Devices · SoulTrace",
  robots: noIndexRobots,
};

export default async function ConnectedDevicesPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const query = await searchParams;
  const rawPetId = Array.isArray(query.pet) ? query.pet[0] : query.pet;
  if (!rawPetId || !isUuid(rawPetId)) notFound();
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage(`/my/devices?pet=${encodeURIComponent(rawPetId)}`, query));
  const result = await loadAccessiblePetProfile(supabase, user.id, rawPetId);
  if (result.status === "unavailable") notFound();
  if (result.status === "not_found") notFound();
  return <ConnectedDevicesOverview pet={{
    petId: result.profile.petId,
    petName: result.profile.petName,
    lifeStatus: result.profile.lifeStatus,
    ownerUserId: result.profile.access === "family" ? null : user.id,
  }} readOnly={result.profile.access === "family"} />;
}
