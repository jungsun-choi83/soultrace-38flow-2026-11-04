import { isUuid } from "@/lib/pet-first-archive";
import { familyRpcFailure, requirePetAccess } from "@/lib/pet-family-server";
import { privateJson, requireOwnedPet } from "@/lib/pet-first-archive-server";

/**
 * Remove a family member. `me` lets a family member leave a shared pet; any
 * other id is the owner removing that member. Access ends immediately.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ petId: string; memberId: string }> },
) {
  const { petId, memberId } = await params;
  if (memberId === "me") {
    const access = await requirePetAccess(petId);
    if (!access.ok) return access.response;
    if (access.role !== "family") return privateJson({ error: "not_found" }, 404);
    const { data, error } = await access.supabase.rpc("remove_pet_member", {
      p_pet_id: access.pet.pet_id,
      p_user_id: access.user.id,
    });
    if (error) return familyRpcFailure(error);
    return privateJson({ removed: (data as { removed?: unknown } | null)?.removed === true }, 200);
  }

  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  if (!isUuid(memberId) || memberId === access.user.id) return privateJson({ error: "not_found" }, 404);
  const { data, error } = await access.supabase.rpc("remove_pet_member", {
    p_pet_id: access.pet.pet_id,
    p_user_id: memberId,
  });
  if (error) return familyRpcFailure(error);
  const removed = (data as { removed?: unknown } | null)?.removed === true;
  return privateJson({ removed }, removed ? 200 : 404);
}
