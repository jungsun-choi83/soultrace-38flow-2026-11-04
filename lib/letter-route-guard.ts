import "server-only";

import { redirect } from "next/navigation";

import { letterRouteForPetStatus, type EntryBranch } from "@/lib/entry-branch";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { selectOwnedPet } from "@/lib/pet-first-archive-server";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

/**
 * Opens the letter flow that matches the selected pet's saved status, before any
 * of the wrong flow renders. A living pet never stays on /memorial, nor a memorial
 * pet on /living. When a partner channel (`ch`) names the other flow, the pet's
 * status wins and only `ch` is dropped, so the channel redirect cannot send the
 * page back. Only the signed-in owner's own pet is looked up; anything unreadable
 * is left to the page as before.
 */
export async function redirectLetterToPetStatus(mode: EntryBranch, params: ServerSearchParams): Promise<void> {
  if (!isPetFirstArchiveEnabled()) return;
  const petId = typeof params.petId === "string" ? params.petId : null;
  if (!petId || !isUuid(petId)) return;
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return;
  const { data, error } = await selectOwnedPet(supabase, user.id, petId);
  if (error || !data) return;
  const destination = letterRouteForPetStatus(mode, data.life_status, params);
  if (destination) redirect(destination);
}
