import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { backHrefFrom, singleParam, withBack } from "./back-link.ts";
import { petHomeHref } from "./entry-branch.ts";

const read = (path: string) => readFileSync(path, "utf8");
const PET = "11111111-1111-4111-8111-111111111111";

test("shared back control: follows `back`, steps back only when history matches, else replaces", () => {
  const back = read("components/storybook/story-back.tsx");
  assert.match(back, /<Link href=\{href\} replace onClick=\{onClick\}/, "a fallback back replaces this entry instead of adding one");
  assert.match(back, /backNavigationMode\(href, previousEntryPath\(\)\) === "history"/);
  assert.match(back, /window\.history\.back\(\)/);
  assert.match(back, /confirmLeave && !confirmLeave\(\)/, "unsaved work can stop the move");
  // Self-contained address reading, safe on any page.
  assert.match(back, /<Suspense fallback=\{<BackNavLink href=\{fallback\}/);
  assert.match(back, /<Suspense fallback=\{<Link href=\{href\}/);
});

test("the header back arrow and the settings gear use the shared pieces", () => {
  const chrome = read("components/storybook/story-chrome.tsx");
  assert.match(chrome, /<StoryBackArrow fallback=\{backHref\}/, "backHref is the fallback; a safe `back` wins");
  assert.match(chrome, /<WithBackLink href=\{settingsHref\}/, "Settings comes back to the screen that opened it");
});

test("Family, Walks and Beam information get the existing back arrow", () => {
  const flowNote = read("components/flow-note.tsx");
  assert.match(flowNote, /backHref \? <div className="-mt-4 mb-2"><StoryBackArrow fallback=\{backHref\}/);
  const family = read("components/family-sharing.tsx");
  assert.match(family, /backHref=\{settingsPagePath\(pet\.petId\)\}/, "Family falls back to Settings for its pet");
  assert.match(family, /backHref=\{familyPagePath\(pet\.petId\)\} title=\{t\.inviteTitle\}/, "Invite falls back to Family");
  assert.match(family, /links=\{\[\{ href: backHref, label: t\.back \}\]\}/, "the invite's own Back button follows the same way back");
  const walks = read("components/pet-walks.tsx");
  assert.match(walks, /backHref=\{petHomeHref\(pet\.petId, pet\.lifeStatus\)\}/);
  assert.match(walks, /keepBack\(walkPagePath\(pet\.petId, "history"\)\)/, "history and start share one way back");
  assert.doesNotMatch(walks, /hrefFor=\{\(item\) => withBack/, "switching pets does not carry the old pet's way back");
  for (const page of ["app/beam/device-info/page.tsx", "app/beam/scenes/page.tsx"]) {
    const source = read(page);
    assert.match(source, /backHref=\{backHref\}/, page);
    assert.match(source, /`\/beam-scene\?pet=\$\{encodeURIComponent\(petId\)\}`/, page);
  }
});

test("pet-aware fallbacks replace bare /dashboard and /choose backs", () => {
  assert.match(read("components/account-settings.tsx"), /<StoryBrandHeader backHref=\{storyHomeHref\(petId \?\? null, true, lifeStatus \?\? null\)\}/);
  assert.match(read("components/pet-roster.tsx"), /<StoryBrandHeader backHref=\{storyHomeHref\(contextPetId, true, active\?\.lifeStatus \?\? null\)\}/);
  // The recording screen returns to the pet's Memories (its `back` wins); Home stays pet-aware.
  assert.match(read("components/pet-first-memory.tsx"), /<StoryBrandHeader backHref=\{memoriesBase\} homeHref=\{homeHref\}/);
  assert.match(read("components/memorial-space.tsx"), /<StoryBrandHeader backHref=\{storyHomeHref\(petId, true, "memorial"\)\}/);
  assert.match(read("components/pet-first-profile.tsx"), /backHref=\{`\/my\/pets\?pet=\$\{encodeURIComponent\(activePetId \?\? petId\)\}`\}/);
  // Beam's fallback is the pet's Memories (the old Album address now redirects there).
  assert.match(read("components/beam-scene-preview.tsx"), /backHref=\{memoriesMonthHref\(petId\)\}/);
  assert.match(read("components/collar-studio.tsx"), /step === "hub" \? storyHomeHref\(petId, true, homeStatus\)/);
  assert.match(read("components/device-living-only.tsx"), /href=\{petHomeHref\(petId, lifeStatus\)\}/);
  assert.match(read("components/memorial-space.tsx"), /href=\{petHomeHref\(petId, lifeStatus\)\}/);
  assert.match(read("components/soul-trace-flow.tsx"), /useBackHref\(tabPetId \? letterTabs\.hrefs\.home : "\/choose"\)/, "the choice screen only when no pet is known");
  assert.match(read("components/polaroid-entry.tsx"), /useBackHref\(selectedPet\s*\? `\/my\/pets\/\$\{encodeURIComponent\(selectedPet\.petId\)\}\?pet=/);
  assert.doesNotMatch(read("components/my-polaroids-page.tsx"), /href="\/choose"/);
});

test("editing a pet returns to its profile; adding a pet still opens the new pet's Home", () => {
  assert.match(read("app/my/pets/[petId]/edit/page.tsx"), /backHref=\{`\/my\/pets\/\$\{encodeURIComponent\(petId\)\}\?pet=\$\{encodeURIComponent\(petId\)\}`\}/);
  const form = read("components/pet-profile-form.tsx");
  assert.match(form, /useBackHref\(petId \? `\/my\/pets\/\$\{encodeURIComponent\(petId\)\}\?pet=/);
  assert.match(form, /const finishingCreate = mode === "create" \|\| initialError === "photo";/);
  assert.match(form, /continuation \?\? \(finishingCreate \? `\/dashboard\?pet=\$\{encodeURIComponent\(saved\.petId\)\}` : editReturnHref\)/);
  assert.match(form, /router\.replace\(next\)/, "the submitted form is replaced, so back cannot submit it again");
  assert.doesNotMatch(form, /router\.push\(/);
  assert.match(form, /<BackNavLink href=\{continueTo\}/, "Cancel returns to where adding started");
  assert.match(read("components/pet-review-roster.tsx"), /withBack\(`\/my\/pets\/\$\{encodeURIComponent\(pet\.petId\)\}\/edit\?focus=status`\)/);
});

test("Create, Polaroid and Letter logos open the pet's Home and protect unsaved work", () => {
  assert.match(read("components/create-hub.tsx"), /<Link href=\{storyHomeHref\(petId, signedIn, lifeStatus\)\} className="inline-flex items-center gap-1\.5/);
  const polaroid = read("components/polaroid-entry.tsx");
  assert.equal((polaroid.match(/onClick=\{\(event\) => \{ if \(!confirmLeave\(\)\) event\.preventDefault\(\); \}\}/g) ?? []).length, 2);
  assert.match(polaroid, /<BackNavLink href=\{backHref\} confirmLeave=\{confirmLeave\}/);
  assert.match(polaroid, /\? primaryPhoto !== null/, "a chosen photo is not part of the saved draft");
  assert.match(polaroid, /window\.confirm\(/);
  const letter = read("components/soul-trace-flow.tsx");
  assert.equal((letter.match(/<Link href=\{letterTabs\.hrefs\.home\} onClick=\{\(event\) => \{ if \(!confirmLeave\(\)\) event\.preventDefault\(\); \}\}/g) ?? []).length, 2);
  assert.match(letter, /const confirmLeave = \(\) => !isLoading \|\|/, "answers are a saved draft; only a letter being written asks");
});

test("a pet named in the address is never swapped for another pet", () => {
  assert.match(read("app/my/device/page.tsx"), /if \(petId && !isUuid\(petId\)\) notFound\(\);/);
  assert.match(read("app/my/device/page.tsx"), /pickCollarPet\(pets, null, await readRememberedPet\(\)\)/);
  assert.match(read("lib/pet-walks-page.ts"), /if \(requested && !requestedPetId\) notFound\(\);/);
  assert.match(read("lib/family-page.ts"), /if \(requested && !petId\) notFound\(\);/);
  assert.match(read("app/memorial-space/page.tsx"), /if \(petId && !isUuid\(petId\)\) return <MemorialSpaceClosed reason="not_found" \/>;/);
  assert.match(read("app/mood-journal/page.tsx"), /if \(petId && !isUuid\(petId\)\) return <MemorialSpaceClosed reason="not_found" \/>;/);
  assert.match(read("app/my/pets/page.tsx"), /if \(rawPet !== undefined && !roster\.pets\.some\(\(pet\) => pet\.petId === activePetId\)\) redirect\("\/my\/pets"\);/);
  for (const route of ["app/dashboard/page.tsx", "app/dashboard/living/page.tsx", "app/dashboard/memorial/page.tsx"]) {
    assert.match(read(route), /requestedPetMissing\(home\.pets, requested\)\) redirect\(MISSING_PET_PATH\)/, route);
  }
});

test("redirects that choose a pet keep the way back", () => {
  assert.match(read("lib/pet-walks-page.ts"), /redirect\(withBack\(walkPagePath\(living\.petId, page\), singleParam\(params\.back\)\)\)/);
  assert.match(read("lib/family-page.ts"), /redirect\(withBack\(familyPagePath\(first\.petId, page\), singleParam\(params\.back\)\)\)/);
  assert.equal(singleParam(["/a"]), "/a");
  assert.equal(singleParam(["/a", "/b"]), null);
  assert.equal(withBack(`/walks?pet=${PET}`, singleParam(undefined)), `/walks?pet=${PET}`);
});

test("pets without a status keep their id and go to the status choice", () => {
  assert.equal(petHomeHref(PET, "unspecified"), `/choose?pet=${PET}`);
  assert.match(read("components/living-home.tsx"), /const homeStatus = selected\?\.lifeStatus === "unspecified" \? "unspecified" : "living";/);
  assert.match(read("components/memorial-home.tsx"), /const homeStatus = selected\?\.lifeStatus === "unspecified" \? "unspecified" : "memorial";/);
  assert.match(read("lib/collar-route-pet.ts"), /lifeStatus: result\.profile\.lifeStatus/);
  assert.match(read("components/pet-first-memory.tsx"), /const homeHref = storyHomeHref\(petId, true, status\)/);
});

test("a full back chain: Home → My Pets → Settings → Family unwinds one screen at a time", () => {
  const home = `/dashboard/living?pet=${PET}`;
  const roster = withBack(`/my/pets?pet=${PET}`, home);
  const settings = withBack(`/settings?pet=${PET}`, roster);
  const family = withBack(`/family?pet=${PET}`, settings);
  const fallbackFamily = `/settings?pet=${PET}`;
  const params = (href: string) => new URL(href, "https://x.invalid").searchParams;
  assert.equal(backHrefFrom(params(family), fallbackFamily, family), settings);
  assert.equal(backHrefFrom(params(settings), petHomeHref(PET, "living"), settings), roster);
  assert.equal(backHrefFrom(params(roster), petHomeHref(PET, "living"), roster), home);
  // A direct link (no back) uses the pet-aware fallback.
  assert.equal(backHrefFrom(params(`/family?pet=${PET}`), fallbackFamily), fallbackFamily);
});
