import { isUuid } from "./pet-first-archive.ts";

/**
 * The last pet a user actually opened in this browser. Only a hint:
 * - written in the browser after a page has really been shown (never by the server,
 *   so a link prefetch or a background request cannot change it; Next's proxy cannot
 *   tell a prefetch from a visit);
 * - read on the server only when the address names no pet, and used only when the
 *   signed-in account can open that pet (its own or shared pets);
 * - removed on sign-out.
 */
export const REMEMBERED_PET_COOKIE = "soultrace_pet";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 180;

/** Pages whose pet is not the user's own choice of pet to come back to. */
function isNonPetPage(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/api/") ||
    pathname === "/try" ||
    pathname.startsWith("/try/") ||
    pathname === "/family/join" ||
    pathname.startsWith("/dev-preview")
  );
}

function singlePetParam(params: URLSearchParams, key: string): string | null {
  const values = params.getAll(key);
  return values.length === 1 && isUuid(values[0]) ? values[0] : null;
}

/**
 * The pet a shown page is about, from its address: `pet`, `petId`, or
 * /my/pets/{id}/…. Null for pages that are not about one pet, or that name
 * conflicting pets.
 */
export function petIdForShownPage(pathname: string, search: string): string | null {
  if (isNonPetPage(pathname)) return null;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const fromQuery = singlePetParam(params, "pet");
  const fromPetId = singlePetParam(params, "petId");
  const segment = /^\/my\/pets\/([^/]+)(?:\/|$)/.exec(pathname)?.[1] ?? null;
  const fromPath = segment && isUuid(segment) ? segment : null;
  const found = [fromQuery, fromPetId, fromPath].filter((id): id is string => Boolean(id));
  if (!found.length) return null;
  const first = found[0].toLowerCase();
  return found.every((id) => id.toLowerCase() === first) ? found[0] : null;
}

/** A `document.cookie` assignment that remembers `petId`, or null for an invalid id. */
export function rememberedPetCookie(petId: string, secure: boolean): string | null {
  if (!isUuid(petId)) return null;
  return `${REMEMBERED_PET_COOKIE}=${petId}; Path=/; Max-Age=${MAX_AGE_SECONDS}; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** A `document.cookie` assignment that forgets the remembered pet. */
export function clearRememberedPetCookie(): string {
  return `${REMEMBERED_PET_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function readRememberedPetId(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  return value && isUuid(value) ? value : null;
}

export type HomePetChoice = {
  petId: string | null;
  source: "explicit" | "remembered" | "none";
};

/**
 * Which pet a screen opens. A valid pet named in the address always wins; the
 * remembered pet is used only when the address names none (or names one this
 * account cannot open). Both must be in `accessiblePetIds` (owned and shared pets
 * of the signed-in account), so another account's pet is never opened.
 */
export function pickHomePet(
  accessiblePetIds: readonly string[],
  explicitPetId: string | null | undefined,
  rememberedPetId: string | null | undefined,
): HomePetChoice {
  const accessible = new Set(accessiblePetIds.map((id) => id.toLowerCase()));
  const has = (id: string | null | undefined): id is string => Boolean(id && isUuid(id) && accessible.has(id.toLowerCase()));
  if (has(explicitPetId)) return { petId: explicitPetId, source: "explicit" };
  if (has(rememberedPetId)) return { petId: rememberedPetId, source: "remembered" };
  return { petId: null, source: "none" };
}

type HomeRoutePet = { petId: string; lifeStatus: string | null | undefined };

function findPet<T extends HomeRoutePet>(pets: readonly T[], id: string | null | undefined): T | undefined {
  if (!id || !isUuid(id)) return undefined;
  const key = id.toLowerCase();
  return pets.find((pet) => pet.petId.toLowerCase() === key);
}

/**
 * A pet was named in the address but this account cannot open it (malformed,
 * deleted, another account's, or no longer shared). Such a link never opens a
 * different pet: callers send the user to choose one instead.
 */
export function requestedPetMissing(
  pets: readonly HomeRoutePet[],
  requestedPetId: string | null | undefined,
): boolean {
  const requested = requestedPetId?.trim();
  return Boolean(requested) && !findPet(pets, requested);
}

/** Where a signed-in user goes when the named pet cannot be opened: the pet list. */
export const MISSING_PET_PATH = "/my/pets";

/**
 * The pet /dashboard routes with. A pet named in the address that this account can
 * open always wins, whatever its status (the existing rules then apply). A named pet
 * that cannot be opened gives null (never another pet). With no pet named, the
 * remembered pet is used only when it has a confirmed living or memorial status, so
 * remembering never sends anyone to the choice screen.
 */
export function dashboardPetId(
  pets: readonly HomeRoutePet[],
  explicitPetId: string | null | undefined,
  rememberedPetId: string | null | undefined,
): string | null {
  if (explicitPetId?.trim()) return findPet(pets, explicitPetId)?.petId ?? null;
  const remembered = findPet(pets, rememberedPetId);
  return remembered && (remembered.lifeStatus === "living" || remembered.lifeStatus === "memorial")
    ? remembered.petId
    : null;
}

/**
 * The pet a living or memorial Home opens. A pet named in the address that this
 * account can open always wins (the existing redirects then apply); a named pet
 * that cannot be opened gives null (never another pet). With no pet named, the
 * remembered pet is used only when it belongs to this Home, so a Home never moves
 * to the other side. Null keeps the existing behaviour.
 */
export function branchHomePetId(
  pets: readonly HomeRoutePet[],
  branch: "living" | "memorial",
  explicitPetId: string | null | undefined,
  rememberedPetId: string | null | undefined,
): string | null {
  if (explicitPetId?.trim()) return findPet(pets, explicitPetId)?.petId ?? null;
  const remembered = findPet(pets, rememberedPetId);
  return remembered?.lifeStatus === branch ? remembered.petId : null;
}
