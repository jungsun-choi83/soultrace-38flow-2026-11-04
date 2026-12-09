import assert from "node:assert/strict";
import test from "node:test";

import { petHomeHref } from "./entry-branch.ts";
import {
  REMEMBERED_PET_COOKIE,
  branchHomePetId,
  dashboardPetId,
  requestedPetMissing,
  clearRememberedPetCookie,
  petIdForShownPage,
  pickHomePet,
  readRememberedPetId,
  rememberedPetCookie,
} from "./remembered-pet.ts";

const PET = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const SHARED = "33333333-3333-4333-8333-333333333333";

test("petHomeHref opens the pet's own Home and keeps an unset pet", () => {
  assert.equal(petHomeHref(PET, "living"), `/dashboard/living?pet=${PET}`);
  assert.equal(petHomeHref(PET, "memorial"), `/dashboard/memorial?pet=${PET}`);
  // An unset pet keeps its id and goes to its status choice; never assumed living.
  assert.equal(petHomeHref(PET, "unspecified"), `/choose?pet=${PET}`);
  assert.equal(petHomeHref(PET, null), `/choose?pet=${PET}`);
  assert.equal(petHomeHref(null, "living"), "/dashboard");
});

test("the pet of a shown page comes from pet, petId or /my/pets/{id}", () => {
  assert.equal(petIdForShownPage("/dashboard/living", `?pet=${PET}`), PET);
  assert.equal(petIdForShownPage("/polaroid", `petId=${PET}`), PET);
  assert.equal(petIdForShownPage(`/my/pets/${PET}/memories`, ""), PET);
  assert.equal(petIdForShownPage(`/my/pets/${PET}`, `?pet=${PET}`), PET);
  assert.equal(petIdForShownPage("/my/pets", ""), null);
  assert.equal(petIdForShownPage("/my/pets/new", ""), null);
});

test("pages that conflict or are not about one pet remember nothing", () => {
  assert.equal(petIdForShownPage(`/my/pets/${PET}`, `?pet=${OTHER}`), null);
  assert.equal(petIdForShownPage("/memories", `?pet=${PET}&pet=${OTHER}`), null);
  assert.equal(petIdForShownPage("/memories", "?pet=not-a-uuid"), null);
  for (const path of ["/", "/auth", "/auth/update-password", "/try", "/try/save", "/family/join", `/api/my/pets/${PET}`, "/dev-preview/storybook"]) {
    assert.equal(petIdForShownPage(path, `?pet=${PET}`), null, path);
  }
});

test("the cookie holds only a pet id and is cleared on sign-out", () => {
  assert.equal(rememberedPetCookie("../x", true), null);
  const cookie = rememberedPetCookie(PET, true) ?? "";
  assert.match(cookie, new RegExp(`^${REMEMBERED_PET_COOKIE}=${PET}; Path=/;`));
  assert.match(cookie, /SameSite=Lax; Secure$/);
  assert.doesNotMatch(rememberedPetCookie(PET, false) ?? "", /Secure/);
  assert.match(clearRememberedPetCookie(), /Max-Age=0/);
  assert.equal(readRememberedPetId(` ${PET} `), PET);
  assert.equal(readRememberedPetId("x"), null);
  assert.equal(readRememberedPetId(undefined), null);
});

test("an explicit pet always wins over the remembered pet", () => {
  assert.deepEqual(pickHomePet([PET, OTHER], OTHER, PET), { petId: OTHER, source: "explicit" });
});

test("the remembered pet is used only when no openable pet is named", () => {
  assert.deepEqual(pickHomePet([PET, OTHER], null, PET), { petId: PET, source: "remembered" });
  assert.deepEqual(pickHomePet([PET], "44444444-4444-4444-8444-444444444444", PET), { petId: PET, source: "remembered" });
});

test("a pet another account owns, or a deleted pet, is never opened", () => {
  assert.deepEqual(pickHomePet([PET], null, OTHER), { petId: null, source: "none" });
  assert.deepEqual(pickHomePet([PET], OTHER, null), { petId: null, source: "none" });
  assert.deepEqual(pickHomePet([], null, PET), { petId: null, source: "none" });
});

test("a shared (family) pet counts when it is in the account's list", () => {
  assert.deepEqual(pickHomePet([PET, SHARED], null, SHARED), { petId: SHARED, source: "remembered" });
  assert.deepEqual(pickHomePet([PET, SHARED.toUpperCase()], null, SHARED), { petId: SHARED, source: "remembered" });
});

const MEMORIAL = "55555555-5555-4555-8555-555555555555";
const UNSET = "66666666-6666-4666-8666-666666666666";
const HOME_PETS = [
  { petId: PET, lifeStatus: "living" },
  { petId: OTHER, lifeStatus: "living" },
  { petId: MEMORIAL, lifeStatus: "memorial" },
  { petId: UNSET, lifeStatus: "unspecified" },
  { petId: SHARED, lifeStatus: "memorial" },
];

test("/dashboard: the named pet wins, then the remembered pet with a set status", () => {
  assert.equal(dashboardPetId(HOME_PETS, OTHER, PET), OTHER);
  assert.equal(dashboardPetId(HOME_PETS, UNSET, PET), UNSET, "a named unset pet keeps the existing choice rule");
  assert.equal(dashboardPetId(HOME_PETS, null, MEMORIAL), MEMORIAL);
  assert.equal(dashboardPetId(HOME_PETS, null, SHARED), SHARED, "family-shared pets count");
  assert.equal(dashboardPetId(HOME_PETS, null, UNSET), null, "a remembered unset pet never forces the choice screen");
  assert.equal(dashboardPetId(HOME_PETS, null, "77777777-7777-4777-8777-777777777777"), null, "another account's pet");
  assert.equal(dashboardPetId([], null, PET), null, "a user without pets");
  assert.equal(dashboardPetId(HOME_PETS, "77777777-7777-4777-8777-777777777777", PET), null, "an unopenable named pet never becomes another pet");
  assert.equal(dashboardPetId(HOME_PETS, "not-a-uuid", PET), null);
});

test("living and memorial Homes use the remembered pet only on their own side", () => {
  assert.equal(branchHomePetId(HOME_PETS, "living", null, OTHER), OTHER);
  assert.equal(branchHomePetId(HOME_PETS, "living", null, MEMORIAL), null, "never moves the living Home to a memorial pet");
  assert.equal(branchHomePetId(HOME_PETS, "memorial", null, PET), null, "never moves the memorial Home to a living pet");
  assert.equal(branchHomePetId(HOME_PETS, "memorial", null, MEMORIAL), MEMORIAL);
  assert.equal(branchHomePetId(HOME_PETS, "living", PET, OTHER), PET, "the named pet wins");
  assert.equal(branchHomePetId(HOME_PETS, "living", MEMORIAL, OTHER), MEMORIAL, "a named pet on the other side keeps the existing redirect");
  assert.equal(branchHomePetId([], "living", null, PET), null);
  assert.equal(branchHomePetId(HOME_PETS, "living", "77777777-7777-4777-8777-777777777777", OTHER), null, "never another pet");
});

test("a named pet the account cannot open is reported, never replaced", () => {
  assert.equal(requestedPetMissing(HOME_PETS, PET), false);
  assert.equal(requestedPetMissing(HOME_PETS, SHARED), false);
  assert.equal(requestedPetMissing(HOME_PETS, "77777777-7777-4777-8777-777777777777"), true);
  assert.equal(requestedPetMissing(HOME_PETS, "garbage"), true);
  assert.equal(requestedPetMissing(HOME_PETS, null), false);
  assert.equal(requestedPetMissing(HOME_PETS, " "), false);
});
