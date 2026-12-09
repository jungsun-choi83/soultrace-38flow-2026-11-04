import { privateJson } from "@/lib/pet-first-archive-server";
import { loadPetPeople, requirePetAccess } from "@/lib/pet-family-server";
import { loadPetWalkState, nameWalk, nameWalks, startPetWalk } from "@/lib/pet-walks-server";

/** The pet's walk in progress and its recent walks. Owner and family members. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requirePetAccess(petId);
  if (!access.ok) return access.response;
  const [result, people] = await Promise.all([
    loadPetWalkState(access.supabase, access.pet.pet_id),
    loadPetPeople(access.supabase, access.pet.pet_id),
  ]);
  if (result.status === "not_ready") return privateJson({ error: "walks_unavailable" }, 503);
  if (result.status === "unavailable") return privateJson({ error: "unavailable" }, 503);
  return privateJson(nameWalks(result.state, access.user.id, people), 200);
}

/**
 * Start Walk, by the owner or a family member. Only a living pet; a walk already
 * in progress is returned, not duplicated (the database allows one per pet).
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requirePetAccess(petId);
  if (!access.ok) return access.response;
  if (access.pet.life_status !== "living") return privateJson({ error: "not_living" }, 403);
  const [result, people] = await Promise.all([
    startPetWalk(access.supabase, access.pet.pet_id),
    loadPetPeople(access.supabase, access.pet.pet_id),
  ]);
  if (!result.ok) return privateJson({ error: result.error }, result.status);
  return privateJson(
    { walk: nameWalk(result.walk, access.user.id, people), alreadyActive: result.already, serverNow: result.serverNow },
    result.already ? 200 : 201,
  );
}
