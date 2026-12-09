import { isInvitationToken, parseDisplayName, sharedPetHomePath } from "@/lib/pet-family";
import { familyRpcFailure } from "@/lib/pet-family-server";
import { privateJson, requirePetFirstUser } from "@/lib/pet-first-archive-server";

/**
 * Accept an invitation link as the signed-in user, with the name family will
 * see. The token travels in the request body, never in this URL. The database
 * locks the invitation and the pet, so a link is used once and the member limit
 * holds even when people accept at the same moment. No pet is created.
 */
export async function POST(request: Request) {
  const access = await requirePetFirstUser();
  if (!access.ok) return access.response;
  const body = (await request.json().catch(() => null)) as { token?: unknown; displayName?: unknown } | null;
  if (!isInvitationToken(body?.token)) return privateJson({ error: "invitation_invalid" }, 410);
  const displayName = parseDisplayName(body?.displayName);
  if (!displayName) return privateJson({ error: "invalid_display_name" }, 400);

  const { data, error } = await access.supabase.rpc("accept_pet_invitation", {
    p_token: body.token,
    p_display_name: displayName,
  });
  if (error) return familyRpcFailure(error);
  const row = (data ?? {}) as { status?: unknown; pet_id?: unknown; life_status?: unknown };
  if (typeof row.pet_id !== "string") return privateJson({ error: "family_failed" }, 500);
  return privateJson({
    status: row.status === "already_member" ? "already_member" : "joined",
    petId: row.pet_id,
    next: sharedPetHomePath(row.pet_id, typeof row.life_status === "string" ? row.life_status : null),
  }, 200);
}
