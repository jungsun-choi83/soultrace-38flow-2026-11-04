import { isUuid } from "./pet-first-archive.ts";
import { dashboardPetId } from "./remembered-pet.ts";

/**
 * "Remember my choice" on Welcome Back: the pet this account asked to open first
 * in this browser. Separate from the last-viewed hint in remembered-pet.ts, and
 * changed only by that checkbox, never by viewing or switching pets.
 *
 * The value names the account and the pet, and is never proof of access: it is
 * used only for the signed-in account it names, and only when that account's
 * freshly loaded pets include the pet. It therefore survives sign-out safely.
 */
export const HOME_PET_COOKIE = "soultrace_home_pet";

/** 180 days from the last time the choice was saved; visiting does not extend it. */
export const HOME_PET_MAX_AGE_SECONDS = 60 * 60 * 24 * 180;

/** Server-set and unreadable by scripts. Lax, so links from email still open the pet. */
export function homePetCookieOptions(maxAge = HOME_PET_MAX_AGE_SECONDS) {
  return { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge };
}

export function homePetCookieValue(accountId: string, petId: string): string {
  return `${accountId}.${petId}`;
}

/** The pet id saved for this account, or null when it is malformed or another account's. */
export function savedHomePetId(raw: string | null | undefined, accountId: string | null): string | null {
  const [account, petId, ...rest] = (raw ?? "").split(".");
  return accountId && account === accountId && petId && isUuid(petId) && !rest.length ? petId : null;
}

/** The saved pet this account can open now with a confirmed status, from current data; else null. */
export function preferredHomePet(
  raw: string | null | undefined,
  accountId: string | null,
  pets: Parameters<typeof dashboardPetId>[0],
): string | null {
  return dashboardPetId(pets, null, savedHomePetId(raw, accountId));
}
