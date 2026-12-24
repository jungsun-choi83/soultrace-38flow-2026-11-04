import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { petHomeHref } from "./entry-branch.ts";
import { parsePetCreateInput, petInsertRow } from "./pet-first-archive.ts";

const form = readFileSync("components/pet-profile-form.tsx", "utf8");
const page = readFileSync("app/my/pets/new/page.tsx", "utf8");
const handoff = readFileSync("app/try/save/page.tsx", "utf8");
const shell = readFileSync("components/pet-form-shell.tsx", "utf8");
const petsApi = readFileSync("app/api/my/pets/route.ts", "utf8");
const entryChoice = readFileSync("components/entry-choice.tsx", "utf8");

test("pet creation Next only validates and advances; profile creation is submitted on the later stage", () => {
  const nextStart = form.indexOf("function continueToDetails()");
  const submitStart = form.indexOf("async function finishRegistration(", nextStart);
  const nextHandler = form.slice(nextStart, submitStart);
  assert.match(nextHandler, /setStage\("status"\)/);
  assert.doesNotMatch(nextHandler, /fetch\(|\/api\/my\/pets/);
  assert.match(form.slice(submitStart), /fetch\("\/api\/my\/pets"/);
});

test("status is a separate second step, prefilled from trial state, with back and next navigation", () => {
  assert.match(form, /useState<"profile" \| "status" \| "details">\("profile"\)/);
  assert.match(form, /initial\?\.lifeStatus === "memorial" \? "memorial" : "living"/);
  assert.match(form, /<StatusChoice selected=\{lifeStatus === "living"\}/);
  assert.match(form, /<StatusChoice selected=\{lifeStatus === "memorial"\}/);
  assert.match(form, /aria-pressed=\{selected\}/);
  assert.match(form, /onBack=\{\(\) => setStage\("profile"\)\}/);
  assert.match(form, /onClick=\{\(\) => setStage\("details"\)\}/);
  assert.match(form, /onBack=\{\(\) => setStage\("status"\)\}/);
  assert.doesNotMatch(form.slice(form.indexOf('if (stage === "status")'), form.indexOf("function OnboardingStepHeader")), /fetch\(|\/api\/my\/pets/);
  assert.match(form, /rounded-\[18px\] p-3/);
  assert.match(form, /bg-\[#EEE9F1\]/);
  assert.match(form, /size-6 shrink-0 items-center justify-center rounded-full border-2/);
});

test("profile stage uses clearly visible fields and a labeled photo change control", () => {
  assert.match(form, /!bg-white !text-\[#2F352D\] !placeholder:text-\[#A6A399\]/);
  assert.match(form, /border border-dashed border-\[#C6D0B8\] bg-white p-3\.5/);
  assert.match(form, /uploadCopy\.helper/);
  assert.match(form, /uploadCopy\.action/);
});

test("creation state retains the editable photo and profile selections across stages", () => {
  assert.match(form, /const \[selectedPhoto, setSelectedPhoto\] = useState<File \| null>/);
  assert.match(form, /const \[breed, setBreed\] = useState\(initial\?\.species/);
  assert.match(form, /species: breed/);
  assert.match(form, /adoptedOn,/);
  assert.match(form, /sourceTrialPetId/);
  assert.match(form, /PET_PHOTO_MAX_BYTES/);
  assert.match(form, /PET_PHOTO_TYPES/);
});

test("guest preservation is conditional and completed onboarding opens the pet's home", () => {
  assert.match(form, /sourceTrialPetId && polaroidPreviewUrl/);
  assert.match(form, /const savedStatus = saved\.lifeStatus === "living" \|\| saved\.lifeStatus === "memorial" \|\| saved\.lifeStatus === "unspecified"/);
  assert.match(form, /petHomeHref\(saved\.petId, savedStatus\)/);
  assert.match(page, /getClaimedFreeTrialResultId/);
  assert.match(page, /redirect\(petHomeHref\(trialPet\.registeredPetId, trialPet\.lifeStatus\)\)/);
  assert.match(handoff, /redirect\(petHomeHref\(pet\.registeredPetId, pet\.lifeStatus\)\)/);
  assert.doesNotMatch(page + handoff, /my-polaroids/);
});

test("Skip and Start submit the selected status and open its matching home", () => {
  const detailsStage = form.slice(form.indexOf("<form onSubmit={finishRegistration}"), form.indexOf("function OnboardingStepHeader"));
  assert.match(detailsStage, /rightAction=\{<button type="submit"[^>]*>\{finalCopy\.skip\}/);
  assert.match(detailsStage, /<button type="submit"[^>]*>\s*\{saving \? copy\.saving : finalCopy\.start\}/);
  assert.match(petsApi, /life_status: parsed\.value\.lifeStatus/);
  assert.match(petsApi, /created\.error\?\.code === "42703" \|\| created\.error\?\.code === "PGRST204"/);
  assert.match(petsApi, /rowWithoutWalkingHabits/);
  assert.match(petsApi, /insert\(\{ owner_user_id: access\.user\.id, pet_name: parsed\.value\.petName, life_status: parsed\.value\.lifeStatus \}\)/);
  assert.match(petsApi, /if \(parsed\.value\.lifeStatus !== "unspecified"\)[\s\S]*?return privateJson\(\{ error: "save_failed" \}, 503\);[\s\S]*?const fallback = await writer/);

  for (const status of ["living", "memorial"] as const) {
    const parsed = parsePetCreateInput({ petName: "Mandu", lifeStatus: status });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) continue;
    assert.equal(petInsertRow("owner", parsed.value).life_status, status);
    assert.equal(petHomeHref("pet-id", status), `/dashboard/${status}?pet=pet-id`);
  }
  assert.equal(petHomeHref("pet-id", "unspecified"), "/choose?pet=pet-id");
});

test("legacy Choose saves a specific pet status before opening its dashboard", () => {
  assert.match(entryChoice, /if \(!petId\)[\s\S]*?writeEntryBranch\(window\.sessionStorage, branch\)[\s\S]*?return;/);
  assert.match(entryChoice, /method: "PATCH"[\s\S]*?body: JSON\.stringify\(\{ lifeStatus: branch \}\)/);
  assert.match(entryChoice, /if \(!response\.ok\)[\s\S]*?setSaveError\(true\)[\s\S]*?return;/);
  assert.match(entryChoice, /router\.replace\(entryHomePath\(branch, petId\)\)/);
  assert.match(entryChoice, /saveError:/);
});

test("birthday is absent from the onboarding stages but remains in the profile edit form", () => {
  const profileStage = form.slice(form.indexOf('if (stage === "profile")'), form.indexOf('if (stage === "status")'));
  assert.doesNotMatch(profileStage, /create-pet-birthday|birthday/);
  assert.match(form, /id="pet-birthday"/);
  assert.match(shell, /if \(creating\)/);
  const detailsStage = form.slice(form.indexOf("<form onSubmit={finishRegistration}"), form.indexOf("function OnboardingStepHeader"));
  assert.doesNotMatch(detailsStage, /birthday/);
  assert.doesNotMatch(detailsStage, /name="lifeStatus"/);
  assert.match(detailsStage, /finalCopy\.skip/);
  assert.match(detailsStage, /finalCopy\.start/);
  assert.match(detailsStage, /name="walkingHabits"/);
});
