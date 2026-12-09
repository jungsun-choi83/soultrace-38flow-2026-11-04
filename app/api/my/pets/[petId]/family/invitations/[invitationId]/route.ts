import { isUuid } from "@/lib/pet-first-archive";
import { familyRpcFailure } from "@/lib/pet-family-server";
import { privateJson, requireOwnedPet } from "@/lib/pet-first-archive-server";

/** Owner only: revoke an unused invitation link. */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ petId: string; invitationId: string }> },
) {
  const { petId, invitationId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  if (!isUuid(invitationId)) return privateJson({ error: "not_found" }, 404);
  const { data, error } = await access.supabase.rpc("revoke_pet_invitation", {
    p_pet_id: access.pet.pet_id,
    p_invitation_id: invitationId,
  });
  if (error) return familyRpcFailure(error);
  const revoked = (data as { revoked?: unknown } | null)?.revoked === true;
  return privateJson({ revoked }, revoked ? 200 : 404);
}
