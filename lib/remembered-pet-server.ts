import { cookies } from "next/headers";

import { REMEMBERED_PET_COOKIE, readRememberedPetId } from "./remembered-pet.ts";

/** The remembered pet id from this request's cookie. Callers must check access. */
export async function readRememberedPet(): Promise<string | null> {
  const store = await cookies();
  return readRememberedPetId(store.get(REMEMBERED_PET_COOKIE)?.value);
}
