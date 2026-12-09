import type { LifeStatus } from "./pet-first-archive.ts";
import { hrefWithSearchParams, type ServerSearchParams } from "./search-params.ts";
import { serviceChannelConflictsWithPet } from "./service-channel.ts";

export type EntryBranch = "living" | "memorial";

/** Anonymous first choice. Never written to soul_trace_pets.life_status. */
export const ENTRY_BRANCH_KEY = "soultrace.entry.branch";

export type BranchPetRef = {
  petId: string;
  lifeStatus: LifeStatus;
};

export function entryHomePath(branch: EntryBranch, petId?: string | null): string {
  const base = branch === "memorial" ? "/dashboard/memorial" : "/dashboard/living";
  return petId ? `${base}?pet=${encodeURIComponent(petId)}` : base;
}

/**
 * The Home that shows one pet: its own living or memorial Home. A pet whose status
 * is not set keeps its id and goes to the status choice for that pet (the same
 * place /dashboard sends it); it is never assumed to be living.
 * Without a pet, /dashboard decides (it may use the remembered pet).
 */
export function petHomeHref(petId: string | null | undefined, lifeStatus: LifeStatus | string | null | undefined): string {
  if (!petId) return "/dashboard";
  if (lifeStatus === "living" || lifeStatus === "memorial") return entryHomePath(lifeStatus, petId);
  return `/choose?pet=${encodeURIComponent(petId)}`;
}

export function writeEntryBranch(
  storage: Pick<Storage, "setItem"> | null | undefined,
  branch: EntryBranch,
): void {
  try {
    storage?.setItem(ENTRY_BRANCH_KEY, branch);
  } catch {
    // Private mode still follows the link.
  }
}

export function readEntryBranch(
  storage: Pick<Storage, "getItem"> | null | undefined,
): EntryBranch | null {
  try {
    const value = storage?.getItem(ENTRY_BRANCH_KEY);
    return value === "living" || value === "memorial" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Logged-in /dashboard destination.
 * Uses soul_trace_pets.life_status only. Letter rows are not an input.
 * Unspecified pets stay on the choice screen until a profile save confirms them.
 * Mixed living and memorial pets stay on the choice screen until one is selected.
 */
export function dashboardHomePath(pets: BranchPetRef[], selectedPetId?: string | null): string {
  const selected = selectedPetId ? pets.find((pet) => pet.petId === selectedPetId) : undefined;
  if (selected?.lifeStatus === "living" || selected?.lifeStatus === "memorial") {
    return entryHomePath(selected.lifeStatus, selected.petId);
  }
  if (selected?.lifeStatus === "unspecified") {
    return `/choose?pet=${encodeURIComponent(selected.petId)}`;
  }

  const living = pets.filter((pet) => pet.lifeStatus === "living");
  const memorial = pets.filter((pet) => pet.lifeStatus === "memorial");
  if (living.length > 0 && memorial.length === 0) {
    return entryHomePath("living", living.length === 1 ? living[0].petId : null);
  }
  if (memorial.length > 0 && living.length === 0) {
    return entryHomePath("memorial", memorial.length === 1 ? memorial[0].petId : null);
  }
  return "/choose";
}

/**
 * When the requested pet is gone, fall back only to a pet on the requested branch.
 * Several pets, or pets only on the other branch, stay on the home the user opened.
 */
export function fallbackHomePath(
  branch: EntryBranch,
  pets: BranchPetRef[],
  selected: BranchPetRef | null,
): string | null {
  if (selected) return null;
  const living = pets.filter((pet) => pet.lifeStatus === "living");
  const memorial = pets.filter((pet) => pet.lifeStatus === "memorial");
  if (branch === "living" && living.length === 1 && memorial.length === 0) {
    return entryHomePath("living", living[0].petId);
  }
  if (branch === "memorial" && memorial.length === 1 && living.length === 0) {
    return entryHomePath("memorial", memorial[0].petId);
  }
  const unspecified = pets.filter((pet) => pet.lifeStatus !== "living" && pet.lifeStatus !== "memorial");
  if (living.length === 0 && memorial.length === 0 && unspecified.length === 1) {
    return `/choose?pet=${encodeURIComponent(unspecified[0].petId)}`;
  }
  return null;
}

/** A confirmed pet status moves the open home. Unspecified stays on the home the user opened. */
export function redirectForSelectedPet(
  branch: EntryBranch,
  pet: BranchPetRef | null | undefined,
): string | null {
  if (!pet) return null;
  if (pet.lifeStatus === "living" && branch !== "living") return entryHomePath("living", pet.petId);
  if (pet.lifeStatus === "memorial" && branch !== "memorial") return entryHomePath("memorial", pet.petId);
  return null;
}

export function petsOnBranch<T extends BranchPetRef>(
  pets: T[],
  branch: EntryBranch,
  selectedPetId?: string | null,
): T[] {
  return pets.filter(
    (pet) => pet.lifeStatus === branch || (pet.petId === selectedPetId && pet.lifeStatus === "unspecified"),
  );
}

export function petsOnOtherBranch<T extends BranchPetRef>(pets: T[], branch: EntryBranch): T[] {
  const other: EntryBranch = branch === "living" ? "memorial" : "living";
  return pets.filter((pet) => pet.lifeStatus === other);
}

/**
 * The pet /create opens when its link names none. A requested branch only ever
 * opens a pet on that branch. Without one, mixed living and memorial pets open no
 * pet, so the newest pet's status is never applied to a different pet's flow.
 */
export function pickPetForCreate<T extends BranchPetRef>(
  pets: readonly T[],
  branch: EntryBranch | null,
): T | null {
  if (branch) return pets.find((pet) => pet.lifeStatus === branch) ?? null;
  const hasLiving = pets.some((pet) => pet.lifeStatus === "living");
  const hasMemorial = pets.some((pet) => pet.lifeStatus === "memorial");
  if (hasLiving && hasMemorial) return null;
  return pets[0] ?? null;
}

/**
 * The letter route for a pet's saved status, keeping every query value except a
 * partner channel that names the other flow (see serviceChannelConflictsWithPet).
 * Null when the open route already matches, or the status is not confirmed yet.
 */
export function letterRouteForPetStatus(
  mode: EntryBranch,
  lifeStatus: LifeStatus | string | null | undefined,
  params: ServerSearchParams,
): string | null {
  if (lifeStatus !== "living" && lifeStatus !== "memorial") return null;
  const channelConflict = serviceChannelConflictsWithPet(params.ch, lifeStatus);
  if (lifeStatus === mode && !channelConflict) return null;
  const kept = channelConflict
    ? Object.fromEntries(Object.entries(params).filter(([key]) => key !== "ch"))
    : params;
  return hrefWithSearchParams(entryLetterPath(lifeStatus), kept);
}

function entryLetterPath(branch: EntryBranch): string {
  return branch === "memorial" ? "/memorial" : "/living";
}
