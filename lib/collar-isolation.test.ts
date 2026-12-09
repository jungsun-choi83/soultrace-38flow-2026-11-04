import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { collarContactStorageKey } from "./collar-contact.ts";
import {
  DEFAULT_COLLAR_CONFIG,
  LEGACY_COLLAR_CONFIG_KEY,
  editCollarConfig,
  type CollarConfig,
  type CollarEdit,
} from "./collar-config.ts";
import {
  clearCollarSession,
  collarConfigInMemory,
  collarScope,
  dropLegacyCollarRecords,
  forgetCollarMemory,
  loadCollarConfig,
  loadCollarPhoto,
  saveCollarConfig,
  saveCollarPhoto,
  type SessionStorageLike,
} from "./collar-session-store.ts";

const ACCOUNT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ACCOUNT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PET_1 = "11111111-1111-4111-8111-111111111111";
const PET_2 = "22222222-2222-4222-8222-222222222222";
const PHOTO_1 = "data:image/png;base64,AAAA";
const PHOTO_2 = "data:image/jpeg;base64,BBBB";

/** A browser tab's sessionStorage. */
function tabStorage(): SessionStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get length() { return map.size; },
    key: (index: number) => [...map.keys()][index] ?? null,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, String(value)); },
    removeItem: (key: string) => { map.delete(key); },
  };
}

/** What the provider does for an edit: apply it to the shown settings, then keep it for that scope. */
function editAndKeep(account: string | null, petId: string, changes: CollarEdit[], storage: SessionStorageLike): CollarConfig {
  const scope = collarScope(account, petId);
  let config = loadCollarConfig(scope, storage);
  for (const change of changes) config = editCollarConfig(config, change);
  assert.equal(saveCollarConfig(scope, config, storage), true);
  return config;
}

const CUSTOM: CollarEdit[] = [
  { type: "face", value: "ring" },
  { type: "top", value: "battery" },
  { type: "bottom", value: "distance" },
  { type: "brightness", value: 35 },
  { type: "wake", value: "raise" },
];

test("each pet keeps its own design, information, brightness and wake settings", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(ACCOUNT_A, PET_1, CUSTOM, storage);
  const pet2 = loadCollarConfig(collarScope(ACCOUNT_A, PET_2), storage);
  assert.deepEqual(pet2, { ...DEFAULT_COLLAR_CONFIG, petId: PET_2 }, "a pet with nothing saved gets the default design");
  editAndKeep(ACCOUNT_A, PET_2, [{ type: "face", value: "minimal" }], storage);

  // Back to pet 1, then pet 2 again: each shows only its own settings.
  const back1 = loadCollarConfig(collarScope(ACCOUNT_A, PET_1), storage);
  assert.deepEqual(
    [back1.petId, back1.face, back1.top, back1.bottom, back1.brightness, back1.wake],
    [PET_1, "ring", "battery", "distance", 35, "raise"],
  );
  const back2 = loadCollarConfig(collarScope(ACCOUNT_A, PET_2), storage);
  assert.deepEqual([back2.petId, back2.face, back2.top, back2.brightness], [PET_2, "minimal", "name", 70]);
});

test("a chosen archive photo stays with its own pet", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(ACCOUNT_A, PET_1, [{ type: "archive_photo", assetId: "asset-of-pet-1" }], storage);
  assert.equal(loadCollarConfig(collarScope(ACCOUNT_A, PET_1), storage).assetId, "asset-of-pet-1");
  const pet2 = loadCollarConfig(collarScope(ACCOUNT_A, PET_2), storage);
  assert.equal(pet2.assetId, null);
  assert.equal(pet2.face, "video");
});

test("an uploaded phone photo stays with its own account and pet", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  assert.equal(saveCollarPhoto(collarScope(ACCOUNT_A, PET_1), PHOTO_1, storage), true);
  assert.equal(saveCollarPhoto(collarScope(ACCOUNT_B, PET_1), PHOTO_2, storage), true);
  assert.equal(loadCollarPhoto(collarScope(ACCOUNT_A, PET_1), storage), PHOTO_1);
  assert.equal(loadCollarPhoto(collarScope(ACCOUNT_B, PET_1), storage), PHOTO_2);
  assert.equal(loadCollarPhoto(collarScope(ACCOUNT_A, PET_2), storage), null);
  assert.equal(loadCollarPhoto(collarScope(null, PET_1), storage), null, "a guest never sees an account's photo");
  // Choosing an archive photo removes only this pet's phone photo.
  assert.equal(saveCollarPhoto(collarScope(ACCOUNT_A, PET_1), null, storage), true);
  assert.equal(loadCollarPhoto(collarScope(ACCOUNT_A, PET_1), storage), null);
  assert.equal(loadCollarPhoto(collarScope(ACCOUNT_B, PET_1), storage), PHOTO_2);
});

test("switching accounts in the same tab never shows the other account's settings", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(ACCOUNT_A, PET_1, CUSTOM, storage);
  // A family member (account B) opens the same pet: its own default, not A's design.
  const forB = loadCollarConfig(collarScope(ACCOUNT_B, PET_1), storage);
  assert.equal(forB.face, "video");
  assert.equal(forB.brightness, 70);
  editAndKeep(ACCOUNT_B, PET_1, [{ type: "face", value: "steps" }], storage);
  assert.equal(loadCollarConfig(collarScope(ACCOUNT_A, PET_1), storage).face, "ring");
  assert.equal(loadCollarConfig(collarScope(ACCOUNT_B, PET_1), storage).face, "steps");
});

test("guest and signed-in settings are kept apart", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(null, PET_1, [{ type: "face", value: "minimal" }], storage);
  assert.equal(loadCollarConfig(collarScope(ACCOUNT_A, PET_1), storage).face, "video");
  editAndKeep(ACCOUNT_A, PET_1, [{ type: "face", value: "ring" }], storage);
  assert.equal(loadCollarConfig(collarScope(null, PET_1), storage).face, "minimal");
});

test("after a refresh each pet gets back its own unsent changes", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(ACCOUNT_A, PET_1, CUSTOM, storage);
  editAndKeep(ACCOUNT_A, PET_2, [{ type: "brightness", value: 90 }], storage);
  forgetCollarMemory(); // the page reloads: memory is gone, this tab's storage stays
  assert.equal(collarConfigInMemory(collarScope(ACCOUNT_A, PET_1)).face, "video", "before loading, only the default is shown");
  const pet1 = loadCollarConfig(collarScope(ACCOUNT_A, PET_1), storage);
  const pet2 = loadCollarConfig(collarScope(ACCOUNT_A, PET_2), storage);
  assert.deepEqual([pet1.face, pet1.brightness, pet1.version], ["ring", 35, 1 + CUSTOM.length]);
  assert.deepEqual([pet2.face, pet2.brightness], ["video", 90]);
});

test("in memory, a pet's settings are found only under its own account and pet", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(ACCOUNT_A, PET_1, CUSTOM, storage);
  assert.equal(collarConfigInMemory(collarScope(ACCOUNT_A, PET_1)).face, "ring");
  assert.equal(collarConfigInMemory(collarScope(ACCOUNT_A, PET_2)).face, "video");
  assert.equal(collarConfigInMemory(collarScope(ACCOUNT_B, PET_1)).face, "video");
  assert.equal(collarConfigInMemory(collarScope(null, PET_1)).face, "video");
});

test("settings for one pet are refused when offered for another", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  const pet1 = editCollarConfig({ ...DEFAULT_COLLAR_CONFIG, petId: PET_1 }, { type: "face", value: "ring" });
  assert.equal(saveCollarConfig(collarScope(ACCOUNT_A, PET_2), pet1, storage), false);
  assert.equal(storage.length, 0);
  // A record copied under another pet's key is not restored for that pet.
  const key2 = collarScope(ACCOUNT_A, PET_2).configKey!;
  storage.setItem(key2, JSON.stringify(pet1));
  assert.equal(loadCollarConfig(collarScope(ACCOUNT_A, PET_2), storage).face, "video");
});

test("without a known account nothing is read or kept", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(null, PET_1, [{ type: "face", value: "ring" }], storage);
  const unknown = collarScope(undefined, PET_1);
  assert.equal(unknown.configKey, null);
  assert.equal(loadCollarConfig(unknown, storage).face, "video");
  assert.equal(saveCollarConfig(unknown, { ...DEFAULT_COLLAR_CONFIG, petId: PET_1 }, storage), false);
  assert.equal(saveCollarPhoto(unknown, PHOTO_1, storage), false);
});

test("old shared settings and photos are dropped, never given to a pet", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  const legacy = editCollarConfig({ ...DEFAULT_COLLAR_CONFIG, petId: PET_1 }, { type: "face", value: "ring" });
  storage.setItem(LEGACY_COLLAR_CONFIG_KEY, JSON.stringify(legacy));
  storage.setItem(`soultrace.collar.photo.v1:${PET_1}`, PHOTO_1);
  storage.setItem("soultrace.entry.branch", "living");
  dropLegacyCollarRecords(storage);
  assert.deepEqual([...storage.map.keys()], ["soultrace.entry.branch"]);
  assert.equal(loadCollarConfig(collarScope(ACCOUNT_A, PET_1), storage).face, "video");
  assert.equal(loadCollarPhoto(collarScope(ACCOUNT_A, PET_1), storage), null);
});

test("sign-out clears every Collar setting and photo, keeps the lost-pet contact, and a returning pet starts fresh", () => {
  forgetCollarMemory();
  const storage = tabStorage();
  editAndKeep(ACCOUNT_A, PET_1, CUSTOM, storage);
  saveCollarPhoto(collarScope(ACCOUNT_A, PET_1), PHOTO_1, storage);
  editAndKeep(null, PET_2, [{ type: "face", value: "steps" }], storage);
  const contactKey = collarContactStorageKey(ACCOUNT_A, PET_1)!;
  storage.setItem(contactKey, "01012345678");
  storage.setItem("soultrace.entry.branch", "living");

  clearCollarSession(storage);

  assert.deepEqual([...storage.map.keys()].sort(), [contactKey, "soultrace.entry.branch"].sort());
  assert.equal(collarConfigInMemory(collarScope(ACCOUNT_A, PET_1)).face, "video");
  // Signing back in and opening the pet that was customised: the default design.
  assert.deepEqual(loadCollarConfig(collarScope(ACCOUNT_A, PET_1), storage), { ...DEFAULT_COLLAR_CONFIG, petId: PET_1 });
  assert.equal(loadCollarPhoto(collarScope(ACCOUNT_A, PET_1), storage), null);
});

test("the provider keeps settings per account and pet and only keeps edits", () => {
  const provider = readFileSync("components/collar/collar-provider.tsx", "utf8");
  assert.doesNotMatch(provider, /let memoryConfig|SESSION_KEY|soultrace\.collar\.config\.v1/, "no shared copy for every pet");
  assert.match(provider, /collarScope\(pet\?\.ownerUserId, pet\?\.petId \?\? null\)/);
  assert.match(provider, /if \(action\.scopeId !== state\.scopeId\) return state;/, "an edit for one pet never lands on another");
  assert.match(provider, /const config = configState\.scopeId === scopeId \? configState\.config : collarConfigInMemory\(scope\);/);
  assert.match(provider, /dropLegacyCollarRecords\(storage\);/);
  assert.match(provider, /dispatch\(\{ type: "load", scopeId, value: loadCollarConfig\(scope, storage\) \}\);/);
  assert.match(provider, /if \(!pendingSave\.current \|\| configState\.scopeId !== scopeId\) return;/, "loading never writes back");
  assert.match(provider, /if \(scopeRef\.current !== sentFor\) return;/, "a transfer's status shows only for the pet it was sent for");
  assert.match(provider, /setTransfer\("draft"\);\s+setProgress\(0\);\s+setLastSyncAt\(null\);\s+setSentVersion\(null\);/);
});

test("every Collar screen tells the provider which account is signed in; sign-out clears the session", () => {
  assert.match(readFileSync("lib/collar-route-pet.ts", "utf8"), /ownerUserId: null, lifeStatus: "living"/);
  assert.match(readFileSync("lib/collar-route-pet.ts", "utf8"), /ownerUserId: user\.id/);
  assert.match(readFileSync("app/my/device/page.tsx", "utf8"), /ownerUserId: user\.id/);
  assert.match(readFileSync("components/living-home.tsx", "utf8"), /ownerUserId: accountId \}/);
  assert.match(readFileSync("app/dashboard/living/page.tsx", "utf8"), /accountId=\{home\.accountId\}/);
  assert.match(readFileSync("lib/load-entry-home.ts", "utf8"), /accountId: user\.id/);
  assert.match(readFileSync("components/account-settings.tsx", "utf8"), /clearCollarSession\(browserSessionStorage\(\)\);/);
});
