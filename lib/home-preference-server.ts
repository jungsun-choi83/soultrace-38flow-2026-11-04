import { cookies } from "next/headers";

import { HOME_PET_COOKIE, preferredHomePet } from "./home-preference.ts";
import type { EntryHomeData } from "./load-entry-home.ts";

/** This request's "Remember my choice" pet, checked against the account and its current pets. */
export async function readPreferredHomePet(home: Pick<EntryHomeData, "accountId" | "pets">): Promise<string | null> {
  return preferredHomePet((await cookies()).get(HOME_PET_COOKIE)?.value, home.accountId, home.pets);
}
