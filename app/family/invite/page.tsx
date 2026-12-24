import { redirect } from "next/navigation";

import { familyPagePath } from "@/lib/pet-family";
import type { ServerSearchParams } from "@/lib/search-params";

/** Keep old invitation-page links pointed at the unified Family Sharing screen. */
export default async function FamilyInvitePage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  const params = await searchParams;
  const petId = typeof params.pet === "string" ? params.pet : null;
  redirect(familyPagePath(petId));
}
