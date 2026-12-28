import { loadAccountDisplayName } from "./account-name-server.ts";
import { loadPetHome, type HomePet, type HomeRecent } from "./pet-first-archive-data.ts";
import { ensureOwnerRow } from "./pet-first-archive-server.ts";
import { createSupabaseAuthServerClient } from "./supabase-auth-server.ts";

export type EntryHomeData = {
  signedIn: boolean;
  /** The account or its pets could not be read in full: show the unavailable screen, never an empty or partial list. */
  unavailable: boolean;
  displayName?: string | null;
  /** The signed-in account (null for a guest); keeps Collar settings apart per account. */
  accountId: string | null;
  pets: HomePet[];
  recent: HomeRecent[];
};

export async function loadEntryHome(): Promise<EntryHomeData> {
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return { signedIn: false, unavailable: false, accountId: null, pets: [], recent: [] };
  const unavailable: EntryHomeData = { signedIn: true, unavailable: true, accountId: user.id, pets: [], recent: [] };
  if (await ensureOwnerRow(supabase, user.id)) return unavailable;
  // Home follows owned pets and pets shared with this user alike.
  const home = await loadPetHome(supabase, user.id, { includeShared: true, strictShared: true });
  if (!home) return unavailable;
  const accountName = home.pets.length > 1 ? await loadAccountDisplayName(supabase) : null;
  return { signedIn: true, unavailable: false, accountId: user.id, displayName: accountName?.available ? accountName.name : null, pets: home.pets, recent: home.recent };
}
