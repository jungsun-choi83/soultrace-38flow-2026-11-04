import { isPetFirstArchiveEnabled, isUuid, type LifeStatus } from "@/lib/pet-first-archive";
import { loadAccessiblePetProfile } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

/**
 * Status of the pet named in the address, for the tab bar and theme only. Null unless
 * the signed-in user owns the pet or it is shared with them.
 */
export async function loadPagePetStatus(params: ServerSearchParams): Promise<LifeStatus | null> {
  const petId = params.pet;
  if (!isPetFirstArchiveEnabled() || typeof petId !== "string" || !isUuid(petId)) return null;
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return null;
  const result = await loadAccessiblePetProfile(supabase, user.id, petId);
  return result.status === "ok" ? result.profile.lifeStatus : null;
}
