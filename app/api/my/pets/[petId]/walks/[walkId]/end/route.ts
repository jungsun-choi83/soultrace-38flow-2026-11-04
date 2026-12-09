import { isUuid } from "@/lib/pet-first-archive";
import { privateJson } from "@/lib/pet-first-archive-server";
import { loadPetPeople, requirePetAccess } from "@/lib/pet-family-server";
import { endPetWalk, nameWalk } from "@/lib/pet-walks-server";

/**
 * End Walk, by the owner or a family member (any of them may end the shared
 * walk). Allowed whatever the pet's status now is, so a walk can still be ended
 * if the status changed while it was running. Repeating it is safe.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ petId: string; walkId: string }> },
) {
  const { petId, walkId } = await params;
  const access = await requirePetAccess(petId);
  if (!access.ok) return access.response;
  if (!isUuid(walkId)) return privateJson({ error: "not_found" }, 404);
  const [result, people] = await Promise.all([
    endPetWalk(access.supabase, access.pet.pet_id, walkId),
    loadPetPeople(access.supabase, access.pet.pet_id),
  ]);
  if (!result.ok) return privateJson({ error: result.error }, result.status);
  return privateJson({ walk: nameWalk(result.walk, access.user.id, people), alreadyEnded: result.already, serverNow: result.serverNow }, 200);
}
