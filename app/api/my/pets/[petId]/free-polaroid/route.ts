import { trialLedger } from "@/lib/pet-free-trial";
import { privateJson, requireOwnedPet } from "@/lib/pet-first-archive-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  const db = createSupabaseServerClient();
  const storedGrant = db
    ? await db.from("pet_free_entitlements").select("status").eq("pet_id", petId).eq("grant_kind", "polaroid_first").maybeSingle()
    : null;
  const remaining = trialLedger().attachOwnedPet({
    petId: access.pet.pet_id,
    userId: access.user.id,
    name: access.pet.pet_name,
    now: Date.now(),
    enforceCap: false,
    freePolaroidConsumed: storedGrant?.data?.status === "consumed",
  });
  return privateJson({ remaining }, 200);
}
