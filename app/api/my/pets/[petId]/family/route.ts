import { invitationPath } from "@/lib/pet-family";
import { familyRpcFailure, loadFamilyOverview, requirePetAccess } from "@/lib/pet-family-server";
import { privateJson, requireOwnedPet } from "@/lib/pet-first-archive-server";

/** Family members of a pet. The owner also gets pending invitations and member ids. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requirePetAccess(petId);
  if (!access.ok) return access.response;
  const result = await loadFamilyOverview(access.supabase, access.pet.pet_id);
  if (result.status === "not_ready") return privateJson({ error: "family_unavailable" }, 503);
  if (result.status === "not_found") return privateJson({ error: "not_found" }, 404);
  if (result.status === "unavailable") return privateJson({ error: "unavailable" }, 503);
  return privateJson(result.overview, 200);
}

/**
 * Owner only: create a single-use invitation link valid for 7 days. The token is
 * returned once; the database keeps only its hash.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  const { data, error } = await access.supabase.rpc("create_pet_invitation", { p_pet_id: access.pet.pet_id });
  if (error) return familyRpcFailure(error);
  const row = (data ?? {}) as { invitation_id?: unknown; token?: unknown; expires_at?: unknown };
  if (typeof row.token !== "string" || typeof row.invitation_id !== "string") return privateJson({ error: "family_failed" }, 500);
  return privateJson({
    invitationId: row.invitation_id,
    path: invitationPath(row.token),
    expiresAt: typeof row.expires_at === "string" ? row.expires_at : null,
  }, 201);
}
