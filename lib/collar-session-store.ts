/*
 * Collar settings, photo selections, and phone photos kept for the current browser
 * tab, apart per account and pet. Nothing here talks to the server or Collar.
 *
 * Keys come from collar-config.ts: "guest" when signed out, the account id when
 * signed in, and the pet id. Old records that were shared by every pet (or every
 * account) cannot be told apart, so they are dropped instead of being given to
 * a pet. The lost-pet contact lives elsewhere (localStorage) and is not touched.
 */
import {
  collarArchivePhotoStorageKey,
  collarConfigStorageKey,
  collarPhotoStorageKey,
  collarSessionKeysToClear,
  DEFAULT_COLLAR_CONFIG,
  LEGACY_COLLAR_CONFIG_KEY,
  LEGACY_COLLAR_PHOTO_KEY_PREFIX,
  restoreCollarConfigForPet,
  type CollarConfig,
} from "./collar-config.ts";

export type SessionStorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** Settings already read or edited in this tab, by storage key. Never shared across keys. */
const memory = new Map<string, CollarConfig>();
const archivePhotoMemory = new Map<string, CollarArchivePhoto | null>();

const PHOTO_PATTERN = /^data:image\/(?:webp|jpeg|png);base64,/i;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CollarArchivePhoto = { entryId: string; assetId: string };

/**
 * Where one account's settings for one pet are kept. `ownerUserId` undefined means
 * the account is not known: nothing is read or kept, so nothing can leak.
 */
export type CollarScope = { configKey: string | null; photoKey: string | null; archivePhotoKey: string | null; petId: string | null };

export function collarScope(ownerUserId: string | null | undefined, petId: string | null | undefined): CollarScope {
  const pet = petId ?? null;
  if (ownerUserId === undefined) return { configKey: null, photoKey: null, archivePhotoKey: null, petId: pet };
  return {
    configKey: collarConfigStorageKey(ownerUserId, pet),
    photoKey: collarPhotoStorageKey(ownerUserId, pet),
    archivePhotoKey: collarArchivePhotoStorageKey(ownerUserId, pet),
    petId: pet,
  };
}

/** The existing default design for a pet with nothing saved. */
export function defaultCollarConfig(petId: string | null): CollarConfig {
  return { ...DEFAULT_COLLAR_CONFIG, petId };
}

/** Settings already in memory for this scope, else the default (safe during render). */
export function collarConfigInMemory(scope: CollarScope): CollarConfig {
  const kept = scope.configKey ? memory.get(scope.configKey) : undefined;
  return kept && kept.petId === scope.petId ? kept : defaultCollarConfig(scope.petId);
}

/** Old shared records cannot say which account or pet they belong to: drop them. */
export function dropLegacyCollarRecords(storage: SessionStorageLike | null): void {
  if (!storage) return;
  try {
    const legacy: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && (key === LEGACY_COLLAR_CONFIG_KEY || key.startsWith(LEGACY_COLLAR_PHOTO_KEY_PREFIX))) legacy.push(key);
    }
    for (const key of legacy) storage.removeItem(key);
  } catch {
    // Storage may be blocked; there is then nothing to drop.
  }
}

/** This scope's own settings: from memory, else this tab's storage, else the default. */
export function loadCollarConfig(scope: CollarScope, storage: SessionStorageLike | null): CollarConfig {
  if (!scope.configKey) return defaultCollarConfig(scope.petId);
  const kept = memory.get(scope.configKey);
  if (kept && kept.petId === scope.petId) return kept;
  let raw: string | null = null;
  try {
    raw = storage?.getItem(scope.configKey) ?? null;
  } catch {
    raw = null;
  }
  const restored = restoreCollarConfigForPet(raw, scope.petId);
  if (restored) {
    memory.set(scope.configKey, restored);
    return restored;
  }
  return defaultCollarConfig(scope.petId);
}

/** Keeps an edit for this scope only. A config for another pet is refused. */
export function saveCollarConfig(scope: CollarScope, config: CollarConfig, storage: SessionStorageLike | null): boolean {
  if (!scope.configKey || !scope.petId || config.petId !== scope.petId) return false;
  memory.set(scope.configKey, config);
  try {
    storage?.setItem(scope.configKey, JSON.stringify(config));
  } catch {
    // Kept in memory for this visit even when the tab's storage is full or blocked.
  }
  return true;
}

/** This scope's phone photo, or null. */
export function loadCollarPhoto(scope: CollarScope, storage: SessionStorageLike | null): string | null {
  if (!scope.photoKey) return null;
  try {
    const value = storage?.getItem(scope.photoKey) ?? null;
    return value && PHOTO_PATTERN.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** Keeps (or removes, with null) this scope's phone photo. False when it cannot be kept. */
export function saveCollarPhoto(scope: CollarScope, value: string | null, storage: SessionStorageLike | null): boolean {
  if (!scope.photoKey || !storage) return false;
  try {
    if (value) storage.setItem(scope.photoKey, value);
    else storage.removeItem(scope.photoKey);
    return true;
  } catch {
    return false;
  }
}

/** The selected archive image reference, scoped to the same account and pet as its design. */
export function loadCollarArchivePhoto(scope: CollarScope, storage: SessionStorageLike | null): CollarArchivePhoto | null {
  if (!scope.archivePhotoKey) return null;
  if (archivePhotoMemory.has(scope.archivePhotoKey)) return archivePhotoMemory.get(scope.archivePhotoKey) ?? null;
  try {
    const raw = storage?.getItem(scope.archivePhotoKey);
    if (!raw) return null;
    const value = JSON.parse(raw) as Record<string, unknown>;
    const photo = typeof value.entryId === "string" && UUID_PATTERN.test(value.entryId)
      && typeof value.assetId === "string" && UUID_PATTERN.test(value.assetId)
      ? { entryId: value.entryId, assetId: value.assetId }
      : null;
    archivePhotoMemory.set(scope.archivePhotoKey, photo);
    return photo;
  } catch {
    return null;
  }
}

/** Keeps or clears an owner-checked archive image reference for this pet only. */
export function saveCollarArchivePhoto(scope: CollarScope, value: CollarArchivePhoto | null, storage: SessionStorageLike | null): boolean {
  if (!scope.archivePhotoKey) return false;
  if (value && (!UUID_PATTERN.test(value.entryId) || !UUID_PATTERN.test(value.assetId))) return false;
  archivePhotoMemory.set(scope.archivePhotoKey, value);
  if (!storage) return true;
  try {
    if (value) storage.setItem(scope.archivePhotoKey, JSON.stringify(value));
    else storage.removeItem(scope.archivePhotoKey);
    return true;
  } catch {
    // Keep the selected reference for client-side navigation during this visit.
    return true;
  }
}

/** On sign-out: forget every Collar setting and photo selection in this tab. */
export function clearCollarSession(storage: SessionStorageLike | null): void {
  memory.clear();
  archivePhotoMemory.clear();
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key) keys.push(key);
    }
    for (const key of collarSessionKeysToClear(keys)) storage.removeItem(key);
  } catch {
    // Storage may be blocked; memory is already cleared.
  }
}

/** What a page reload does: memory is gone, this tab's storage stays. */
export function forgetCollarMemory(): void {
  memory.clear();
}

/** This tab's storage in the browser, or null (server, or blocked). */
export function browserSessionStorage(): SessionStorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}
