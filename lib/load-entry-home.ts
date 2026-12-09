import { loadPetHome, type HomePet, type HomeRecent } from "./pet-first-archive-data.ts";
import { ensureOwnerRow } from "./pet-first-archive-server.ts";
import { createSupabaseAuthServerClient } from "./supabase-auth-server.ts";

export type EntryHomeData = {
  signedIn: boolean;
  /** The signed-in account (null for a guest); keeps Collar settings apart per account. */
  accountId: string | null;
  pets: HomePet[];
  recent: HomeRecent[];
};

export async function loadEntryHome(): Promise<EntryHomeData> {
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return { signedIn: false, accountId: null, pets: [], recent: [] };
  await ensureOwnerRow(supabase, user.id);
  // Home follows owned pets and pets shared with this user alike.
  const home = await loadPetHome(supabase, user.id, { includeShared: true });
  return { signedIn: true, accountId: user.id, pets: home?.pets ?? [], recent: home?.recent ?? [] };
}
