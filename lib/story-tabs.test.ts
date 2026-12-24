import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { petFirstCopy } from "./storybook-copy.ts";
import { storyTabHrefs, storyTabLabels } from "./story-tabs.ts";

const tabbar = readFileSync("components/storybook/story-tabbar.tsx", "utf8");
const createPage = readFileSync("app/create/page.tsx", "utf8");
const createHub = readFileSync("components/create-hub.tsx", "utf8");
const living = readFileSync("app/living/page.tsx", "utf8");
const memorial = readFileSync("app/memorial/page.tsx", "utf8");
const polaroid = readFileSync("app/polaroid/page.tsx", "utf8");
const memorialSpace = readFileSync("app/memorial-space/page.tsx", "utf8");
const petMemory = readFileSync("components/pet-first-memory.tsx", "utf8");
const petRoster = readFileSync("components/pet-roster.tsx", "utf8");
const myPetsPage = readFileSync("app/my/pets/page.tsx", "utf8");
const petProfile = readFileSync("components/pet-first-profile.tsx", "utf8");
const selector = readFileSync("components/pet-context-selector.tsx", "utf8");
const newPetPage = readFileSync("app/my/pets/new/page.tsx", "utf8");
const petForm = readFileSync("components/pet-profile-form.tsx", "utf8");

test("living and memorial navigation retain their branch-specific tabs", () => {
  const livingTabs = storyTabHrefs("pet-1", true, "living");
  const memorialTabs = storyTabHrefs("pet-1", true, "memorial");
  const openTabs = storyTabHrefs(null, true, "unspecified");
  const labels = storyTabLabels(petFirstCopy("ko"), "living");

  assert.deepEqual(Object.keys(livingTabs), ["home", "journey", "memories", "create", "pet"]);
  assert.equal(livingTabs.home, "/dashboard/living?pet=pet-1");
  assert.equal(livingTabs.journey, "/memories?pet=pet-1&view=timeline&branch=memorial");
  assert.equal(livingTabs.memories, "/memories?pet=pet-1&view=timeline&branch=living");
  assert.equal(livingTabs.create, "/create?pet=pet-1&branch=living");
  assert.equal(livingTabs.pet, "/my/pets?pet=pet-1");
  assert.equal(memorialTabs.home, "/dashboard/memorial?pet=pet-1");
  assert.equal(memorialTabs.journey, "/memories?pet=pet-1&view=timeline&branch=memorial");
  assert.equal(memorialTabs.memories, "/memories?pet=pet-1&branch=memorial");
  assert.equal(memorialTabs.create, "/create?pet=pet-1&branch=memorial");
  assert.equal(storyTabHrefs("pet-2", true, "living").memories, "/memories?pet=pet-2&view=timeline&branch=living");
  assert.equal(openTabs.memories, "/memories?view=months");
  assert.equal(storyTabHrefs(null, false, "unspecified").memories, "/memories?view=months");
  assert.equal(storyTabHrefs("pet-1", false, "living").memories, "/memories?pet=pet-1&view=timeline&branch=living");
  assert.match(petRoster, /\/my\/pets\/new\?\$\{new URLSearchParams/);
  assert.match(petMemory, /<StoryTabbar current="memories"/);
  // The recording screen keeps its compose section; the album list moved to the Memories timeline.
  assert.match(petMemory, /<section id="compose"/);
  assert.doesNotMatch(readFileSync("app/memories/page.tsx", "utf8"), /LifeArchiveAccessRequired|eternal-beam-access/);
  assert.match(readFileSync("app/life-archive/page.tsx", "utf8"), /LifeArchiveAccessRequired/);
  assert.match(readFileSync("components/memories-archive.tsx", "utf8"), /아직 기록한 추억이 없어요/);
  assert.equal(labels.home, "홈");
  assert.equal(labels.memories, "여정");
  assert.equal(labels.pet, "내 아이");
  assert.equal(Object.keys(labels).includes("context"), false);
  assert.doesNotMatch(JSON.stringify(livingTabs), /beam-scene|eternal-beam|memorial-space|\/my\/device/);
  assert.match(tabbar, /LIVING_TABS: StoryTab\[\] = \["home", "memories", "create", "pet"\]/);
  assert.match(tabbar, /MEMORIAL_TABS: StoryTab\[\] = \["home", "journey", "memories", "pet"\]/);
  assert.match(tabbar, /grid-cols-4/);
  assert.doesNotMatch(tabbar, /"context"|grid-cols-5/);
  assert.doesNotMatch(tabbar, /"letter"|"polaroid"/);
});

test("create hub reuses letter and polaroid engines instead of replacing them", () => {
  assert.match(createPage, /CreateHub/);
  assert.match(createHub, /letterPathForLifeStatus/);
  assert.match(createHub, /polaroidHrefFromArchive|\/polaroid/);
  assert.match(createHub, /current="create"/);
  assert.match(living, /SoulTraceFlow mode="living"/);
  assert.match(memorial, /SoulTraceFlow mode="memorial"/);
  assert.match(polaroid, /PolaroidEntry/);
  assert.match(memorialSpace, /MemorialSpace/);
  assert.doesNotMatch(createHub, /checkout|tosspayments|결제하기/);
});

test("My Pets keeps account management separate from the active pet and preserves the selected pet in profiles", () => {
  assert.match(petRoster, /activePetId = null/);
  assert.match(petRoster, /current\.find\(\(pet\) => pet\.petId === activePetId\)/);
  assert.match(petRoster, /const profileHref = `\/my\/pets\/\$\{encodeURIComponent\(pet\.petId\)\}\?pet=\$\{encodeURIComponent\(pet\.petId\)\}`/);
  assert.match(petRoster, /<Link href=\{withBack\(profileHref\)\}/);
  assert.doesNotMatch(petRoster, /View profile|Open space/);
  assert.match(petRoster, /copy\.addAnother/);
  assert.match(myPetsPage, /activePetId/);
  assert.match(petProfile, /storyTabProps\(copy, petId, true, profile\.lifeStatus\)/);
  assert.match(petProfile, /Open \$\{profile\.petName\}'s space/);
  assert.match(storyTabHrefs("pet-1", true, "living").pet, /\/my\/pets\?pet=pet-1/);
});

test("pet selector stays compact for one pet and offers status, selection, and pet management for multiple pets", () => {
  assert.match(selector, /if \(pets\.length < 2\)/);
  assert.match(selector, /<details/);
  assert.match(selector, /selectedPetId/);
  assert.match(selector, /statusLabels\[pet\.lifeStatus\]/);
  assert.match(selector, /manageHref/);
  assert.match(selector, /closePetSelector\(event\); onNavigate\?\.\(event, hrefFor\(pet\)\)/, "pet selection closes before client navigation or a draft prompt");
  assert.match(selector, /function closePetSelector[\s\S]*?currentTarget\.closest\("details"\)[\s\S]*?disclosure\.open = false/);
  assert.match(selector, /onClick=\{closePetSelector\}[^>]*>\{manageLabel\}/, "manage-pets navigation also closes the selector");
});

test("adding a pet preserves the old selection on cancel and opens the new pet after save", () => {
  assert.match(petRoster, /continueTo: manageHref/);
  assert.match(newPetPage, /safeAuthReturnPath\(rawContinueTo, "\/my\/pets"\)/);
  assert.match(petForm, /Cancel and return to My Pets/);
  assert.match(petForm, /continuation \?\? \(finishingCreate \? `\/dashboard\?pet=/);
});
