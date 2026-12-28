import { cookies } from "next/headers";

import { HOME_PET_COOKIE, homePetCookieOptions, homePetCookieValue, savedHomePetId } from "@/lib/home-preference";
import { resolvePetRole } from "@/lib/pet-family-server";
import { privateJson, requirePetFirstUser } from "@/lib/pet-first-archive-server";

export const dynamic = "force-dynamic";

/** Remember the pet Welcome Back should open for the signed-in account in this browser. */
export async function PUT(request: Request) {
  const access = await requirePetFirstUser();
  if (!access.ok) return access.response;
  const body = (await request.json().catch(() => null)) as { petId?: unknown } | null;
  const petId = typeof body?.petId === "string" ? body.petId : "";
  const role = await resolvePetRole(access.supabase, access.user.id, petId);
  if (role === "unavailable") return privateJson({ error: "unavailable" }, 503);
  if (!role) return privateJson({ error: "not_found" }, 404);
  const response = privateJson({ remembered: true }, 200);
  response.cookies.set(HOME_PET_COOKIE, homePetCookieValue(access.user.id, petId), homePetCookieOptions());
  return response;
}

/** Forget it. Another account's choice in this browser is left alone. */
export async function DELETE() {
  const access = await requirePetFirstUser();
  if (!access.ok) return access.response;
  const response = privateJson({ remembered: false }, 200);
  if (savedHomePetId((await cookies()).get(HOME_PET_COOKIE)?.value, access.user.id)) {
    response.cookies.set(HOME_PET_COOKIE, "", homePetCookieOptions(0));
  }
  return response;
}
