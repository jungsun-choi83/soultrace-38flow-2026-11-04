import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { petCreationContinuePath } from "./auth-redirect.ts";
import {
  isPolaroidOccasionMissing,
  validateSeasonalPolaroidRequest,
} from "./seasonal-polaroid-contract.ts";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

// Privacy ---------------------------------------------------------------------

test("the memory recorder never offers a private journal it cannot provide", () => {
  const recorder = read("components/pet-memory-recorder-screen.tsx");
  assert.doesNotMatch(recorder, /value="mood"|"mood"|moodJournal/);
  assert.match(recorder, /value="reflection"/, "the other record types stay");
});

test("deleting an account also removes the original free-trial photo", () => {
  const route = read("app/api/account/delete/route.ts");
  const storage = read("lib/free-trial-persistence-server.ts").match(/const BUCKET = "([^"]+)"/)?.[1];
  assert.equal(route.match(/const FREE_TRIAL_BUCKET = "([^"]+)"/)?.[1], storage, "the bucket the trial writes to");
  assert.match(route, /optionalRows\(db, "free_trial_pets", "owner_user_id", user\.id, "original_photo_object_key"\)/);
  assert.match(route, /addObjectPath\(objects, FREE_TRIAL_BUCKET, row\.original_photo_object_key\)/);
  assert.match(route, /addObjectPath\(objects, FREE_TRIAL_BUCKET, row\.object_key\)/);
});

// Registration ----------------------------------------------------------------

test("registration carries its destination and partner code to the end, also when the photo fails", () => {
  const page = read("app/my/pets/new/page.tsx");
  const form = read("components/pet-profile-form.tsx");
  const creation = form.slice(form.indexOf("function PetCreationFlow("), form.indexOf("function PetProfileEditForm("));
  assert.match(page, /continueTo=\{continueTo\}/);
  assert.match(creation, /petCreationContinuePath\(continueTo, saved\.petId, savedStatus\) \?\? petHomeHref\(saved\.petId, savedStatus\)/);
  assert.match(creation, /photoError: "1" \}\);\n\s+if \(continueTo\) params\.set\("continueTo", continueTo\)/);
  const pet = "11111111-1111-4111-8111-111111111111";
  assert.equal(petCreationContinuePath("/living?ch=pension&p=PART-1", pet, "living"), `/living?ch=pension&p=PART-1&petId=${pet}`);
  assert.equal(petCreationContinuePath("/my/pets", pet, "living"), null, "adding from My Pets still opens the pet's Home");
});

// Polaroid --------------------------------------------------------------------

const PHOTO = { name: "pet.jpg", type: "image/jpeg", size: 1024 };
const POLAROID = {
  questionnaireVersion: "occasion-v2" as const,
  themeId: "gouache-story", occasionId: "", locale: "en" as const, petName: "Maple", species: "dog", status: "living",
  costume: "", scene: "", vibe: "", personalities: [], habit: "", customHabit: "", callName: "", customCallName: "",
};

test("the Polaroid screen and server agree on when a theme is missing", () => {
  const cases = [
    { ...POLAROID },
    { ...POLAROID, occasionId: "sunny-window" },
    { ...POLAROID, generationMode: "preserve-original-scene" as const },
  ];
  assert.deepEqual(cases.map(isPolaroidOccasionMissing), [true, false, false]);
  for (const answers of cases) {
    const result = validateSeasonalPolaroidRequest({ answers, primaryPhoto: PHOTO } as never);
    const rejected = !result.valid && result.issues.some((issue) => issue.field === "occasionId");
    assert.equal(rejected, isPolaroidOccasionMissing(answers), JSON.stringify(result));
  }
});

test("My Photo & Background is accepted and stays that way through the queue", () => {
  const result = validateSeasonalPolaroidRequest({
    answers: { ...POLAROID, generationMode: "preserve-original-scene" }, primaryPhoto: PHOTO,
  } as never);
  assert.equal(result.valid, true, JSON.stringify(result));
  assert.equal(result.valid && result.answers.generationMode, "preserve-original-scene");
  assert.match(read("lib/seasonal-polaroid-admission.ts"), /keepsOriginalPolaroidScene\(answers\) \? \{ generationMode: "preserve-original-scene"/);
});

test("the theme step stops with a message in both languages", () => {
  assert.match(read("components/polaroid-entry.tsx"), /if \(occasionMissing\) return t\("seasonalPolaroid\.flow\.yearRound\.occasionRequired"\)/);
  for (const lang of ["en", "ko"]) assert.match(read(`locales/${lang}.json`), /"occasionRequired": "[^"]+"/);
  assert.doesNotMatch(read("locales/en.json"), /special-day theme is optional/);
});

// Account accessibility and family --------------------------------------------

test("My Pets keeps Settings and status review reachable without an active pet", () => {
  const roster = read("components/pet-roster.tsx");
  const empty = roster.slice(roster.indexOf("{!active ? <>"), roster.indexOf("</section></> : <>"));
  assert.match(empty, /unclassified\.length > 0 \? <Link href=\{withBack\("\/my\/pets\/review"\)\}/);
  assert.match(empty, /href=\{withBack\(settingsPagePath\(null\)\)\}/);
  assert.match(roster, /\.\.\.\(petId \? \{ pet: petId \} : \{\}\), manage: "1"/, "no empty pet id, which would drop manage=1");
});

test("family members are not offered owner-only pages", () => {
  assert.match(read("components/pet-roster.tsx"), /\{active\.access !== "family" \? <Link href=\{withBack\(`\/my\/pets\/\$\{encodeURIComponent\(active\.petId\)\}\/edit/);
  assert.match(read("components/living-home.tsx"), /\{anniversary && !shared \? \(\n\s+<Link/);
});

test("a journal that cannot be saved is explained without technical terms", () => {
  assert.doesNotMatch(read("components/mood-journal.tsx"), /마이그레이션|database migration/i);
});
