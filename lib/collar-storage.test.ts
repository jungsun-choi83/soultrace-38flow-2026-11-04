import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_COLLAR_CONFIG,
  LEGACY_COLLAR_CONFIG_KEY,
  collarArchivePhotoStorageKey,
  collarConfigStorageKey,
  collarPhotoStorageKey,
  collarSessionKeysToClear,
  collarStorageScope,
  editCollarConfig,
  pickCollarPet,
  restoreCollarConfigForPet,
} from "./collar-config.ts";
import { collarScope, loadCollarArchivePhoto, saveCollarArchivePhoto } from "./collar-session-store.ts";
import { collarContactStorageKey } from "./collar-contact.ts";

const OWNER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OWNER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PET_1 = "11111111-1111-4111-8111-111111111111";
const PET_2 = "22222222-2222-4222-8222-222222222222";
const PET_3 = "33333333-3333-4333-8333-333333333333";

test("each account and pet gets its own Collar settings and photo key", () => {
  const keys = [
    collarConfigStorageKey(OWNER_A, PET_1),
    collarConfigStorageKey(OWNER_A, PET_2),
    collarConfigStorageKey(OWNER_B, PET_1),
    collarConfigStorageKey(null, PET_1),
    collarPhotoStorageKey(OWNER_A, PET_1),
    collarPhotoStorageKey(OWNER_B, PET_1),
    collarPhotoStorageKey(null, PET_1),
    collarArchivePhotoStorageKey(OWNER_A, PET_1),
    collarArchivePhotoStorageKey(OWNER_B, PET_1),
  ];
  assert.ok(keys.every(Boolean));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(collarConfigStorageKey(null, PET_1), `soultrace.collar.config.v2:guest:${PET_1}`);
  assert.equal(collarConfigStorageKey(OWNER_A.toUpperCase(), PET_1.toUpperCase()), collarConfigStorageKey(OWNER_A, PET_1));
  assert.notEqual(collarConfigStorageKey(OWNER_A, PET_1), LEGACY_COLLAR_CONFIG_KEY);
  assert.notEqual(collarArchivePhotoStorageKey(OWNER_A, PET_1), collarArchivePhotoStorageKey(OWNER_B, PET_1));
});

test("no key without a valid pet, and no key for a malformed account", () => {
  assert.equal(collarConfigStorageKey(OWNER_A, null), null);
  assert.equal(collarConfigStorageKey(OWNER_A, "x:y"), null);
  assert.equal(collarPhotoStorageKey(OWNER_A, ""), null);
  assert.equal(collarConfigStorageKey("guest", PET_1), null, "an account id cannot pose as the guest scope");
  assert.equal(collarStorageScope(undefined), "guest");
  assert.equal(collarStorageScope("a:b"), null);
});

test("settings saved for one pet are never restored for another", () => {
  const forPet1 = editCollarConfig({ ...DEFAULT_COLLAR_CONFIG, petId: PET_1 }, { type: "face", value: "ring" });
  const raw = JSON.stringify(forPet1);
  assert.equal(restoreCollarConfigForPet(raw, PET_1)?.face, "ring");
  assert.equal(restoreCollarConfigForPet(raw, PET_2), null);
  assert.equal(restoreCollarConfigForPet(raw, null), null);
  assert.equal(restoreCollarConfigForPet(JSON.stringify({ ...forPet1, petId: null }), PET_1), null);
  assert.equal(restoreCollarConfigForPet("{bad", PET_1), null);
});

test("a chosen archive photo stays with its own pet", () => {
  const withPhoto = editCollarConfig({ ...DEFAULT_COLLAR_CONFIG, petId: PET_1 }, { type: "archive_photo", assetId: "asset-1" });
  const raw = JSON.stringify(withPhoto);
  assert.equal(restoreCollarConfigForPet(raw, PET_1)?.assetId, "asset-1");
  assert.equal(restoreCollarConfigForPet(raw, PET_2), null);
});

test("sign-out clears Collar session keys, old and new, but not other data or the lost-pet contact", () => {
  const contact = collarContactStorageKey(OWNER_A, PET_1) ?? "";
  const archivePhoto = collarArchivePhotoStorageKey(OWNER_A, PET_1) ?? "";
  const keys = [
    LEGACY_COLLAR_CONFIG_KEY,
    `soultrace.collar.photo.v1:${PET_1}`,
    collarConfigStorageKey(OWNER_A, PET_1) ?? "",
    collarPhotoStorageKey(null, PET_2) ?? "",
    archivePhoto,
    contact,
    "soultrace.entry.branch",
    "other",
  ];
  assert.deepEqual(collarSessionKeysToClear(keys), keys.slice(0, 5));
});

test("an archive photo reference persists per account and pet without storing the image", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() { return data.size; },
  };
  const firstPet = collarScope(OWNER_A, PET_1);
  const otherPet = collarScope(OWNER_A, PET_2);
  const selection = {
    entryId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    assetId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  };
  assert.equal(loadCollarArchivePhoto(firstPet, storage), null);
  assert.equal(saveCollarArchivePhoto(firstPet, selection, storage), true);
  assert.deepEqual(loadCollarArchivePhoto(firstPet, storage), selection);
  assert.equal(loadCollarArchivePhoto(otherPet, storage), null);
  assert.equal(saveCollarArchivePhoto(firstPet, { ...selection, assetId: "invalid" }, storage), false);
  assert.equal(saveCollarArchivePhoto(firstPet, null, storage), true);
  assert.equal(loadCollarArchivePhoto(firstPet, storage), null);
});

test("a Collar screen never swaps the named pet for another living pet", () => {
  const pets = [
    { petId: PET_1, lifeStatus: "living" },
    { petId: PET_2, lifeStatus: "memorial" },
    { petId: PET_3, lifeStatus: "unspecified" },
  ];
  assert.deepEqual(pickCollarPet(pets, PET_1), { kind: "pet", petId: PET_1 });
  assert.deepEqual(pickCollarPet(pets, PET_2), { kind: "living_only", petId: PET_2 });
  assert.deepEqual(pickCollarPet(pets, PET_3), { kind: "living_only", petId: PET_3 });
  assert.deepEqual(pickCollarPet(pets, "44444444-4444-4444-8444-444444444444"), { kind: "not_found" });
});

test("with no pet named, the remembered pet is kept even when it is memorial", () => {
  const pets = [
    { petId: PET_1, lifeStatus: "living" },
    { petId: PET_2, lifeStatus: "memorial" },
  ];
  assert.deepEqual(pickCollarPet(pets, null, PET_2), { kind: "living_only", petId: PET_2 });
  assert.deepEqual(pickCollarPet(pets, null, PET_1), { kind: "pet", petId: PET_1 });
});

test("with no pet named or remembered, only a single living pet opens by itself", () => {
  assert.deepEqual(pickCollarPet([{ petId: PET_1, lifeStatus: "living" }, { petId: PET_2, lifeStatus: "memorial" }], null), { kind: "pet", petId: PET_1 });
  assert.deepEqual(pickCollarPet([{ petId: PET_1, lifeStatus: "living" }, { petId: PET_3, lifeStatus: "living" }], null), { kind: "choose" });
  assert.deepEqual(pickCollarPet([{ petId: PET_2, lifeStatus: "memorial" }], null), { kind: "choose" });
  assert.deepEqual(pickCollarPet([], null, PET_1), { kind: "choose" }, "a remembered pet this account cannot open is ignored");
});
