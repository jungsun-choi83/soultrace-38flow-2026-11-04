import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { letterHrefForPet, memorialJourneyHref, memoriesCategoryHref, memoriesHref, memoriesMonthHref, polaroidHrefFromArchive } from "./memory-library.ts";
import { withBack } from "./back-link.ts";
import { storyTabHrefs } from "./story-tabs.ts";

const PET = "11111111-1111-4111-8111-111111111111";
const read = (path: string) => readFileSync(path, "utf8");

test("Memorial Home opens the owner’s creation choices on Screen 21 with the current pet", () => {
  const home = read("components/memorial-home.tsx");
  const hub = read("components/memorial-memories-hub.tsx");
  assert.match(home, /withBack\(`\$\{memoriesHubHref\}#memorial-hub-create`\)/);
  assert.match(home, /!shared \? <Link href=\{createHref\}/);
  assert.match(hub, /!shared && pet\?\.lifeStatus === "memorial" \? <section aria-labelledby="memorial-hub-create"/);
  assert.match(hub, /id="memorial-hub-create"/);
  const origin = storyTabHrefs(PET, true, "memorial").home;
  const target = new URL(withBack(memoriesHref(PET, "memorial") + "#memorial-hub-create", origin), "https://example.org");
  assert.equal(target.pathname, "/memories");
  assert.equal(target.hash, "#memorial-hub-create");
  assert.equal(target.searchParams.get("back"), origin);
  assert.equal(target.searchParams.get("pet"), PET);
  assert.equal(target.searchParams.get("branch"), "memorial");
  assert.equal(letterHrefForPet("memorial", PET), `/memorial?petId=${PET}`);
  assert.equal(polaroidHrefFromArchive(PET), `/polaroid?petId=${PET}`);
});

test("Memorial tabs keep the selected pet and open Home, Screen 27_m, Screen 21, and Screen 33", () => {
  const memorial = storyTabHrefs(PET, true, "memorial");
  assert.equal(memorial.home, `/dashboard/memorial?pet=${PET}`);
  assert.equal(memorial.journey, memorialJourneyHref(PET));
  assert.equal(memorial.journey, `/memories?pet=${PET}&view=timeline&branch=memorial`);
  assert.equal(memorial.memories, memoriesHref(PET, "memorial"));
  assert.equal(memorial.memories, `/memories?pet=${PET}&branch=memorial`);
  assert.equal(memorial.pet, `/my/pets?pet=${PET}`);

  const living = storyTabHrefs(PET, true, "living");
  assert.equal(living.home, `/dashboard/living?pet=${PET}`);
  assert.equal(living.memories, `/memories?pet=${PET}&view=timeline&branch=living`);
  assert.equal(living.create, `/create?pet=${PET}&branch=living`);
  assert.equal(living.pet, `/my/pets?pet=${PET}`);

  const memorialHome = read("components/memorial-home.tsx");
  const myPet = read("components/pet-roster.tsx");
  assert.match(memorialHome, /StoryTabbar current="home"/);
  assert.match(myPet, /StoryTabbar current="pet" \{\.\.\.storyTabProps\(copy, petId, active\?\.access !== "family", active\?\.lifeStatus \?\? null\)\}/);
});

test("Screen 21 View All opens Memorial Journey, which uses the Stitch-specific view and keeps Journey active", () => {
  const hub = read("components/memorial-memories-hub.tsx");
  const archive = read("components/memories-archive.tsx");
  const tabbar = read("components/storybook/story-tabbar.tsx");

  assert.match(hub, /const journeyHref = memorialJourneyHref\(petId\)/);
  assert.match(hub, /StoryTabbar current="memories"/);
  assert.match(archive, /isMemorialJourney \? <JourneyTimeline/);
  assert.match(archive, /isMemorialJourney \? <JourneySectionNav/);
  assert.doesNotMatch(archive, /isMemorialArchive \? <JourneySectionNav/);
  assert.match(archive, /data-testid=\{isMemorialJourney \? "memorial-journey"/);
  assert.match(archive, /current=\{homeBranch === "memorial" && folderView \? "journey" : "memories"\}/);
  assert.match(tabbar, /const MEMORIAL_TABS: StoryTab\[\] = \["home", "journey", "memories", "pet"\]/);
});

test("Memorial Journey view shortcuts retain the pet and open existing archive destinations", () => {
  const archive = read("components/memories-archive.tsx");
  assert.equal(memoriesMonthHref(PET, null, "memorial"), `/memories?pet=${PET}&view=months&branch=memorial`);
  assert.equal(memoriesCategoryHref(PET, "photo", "memorial"), `/memories?pet=${PET}&view=months&category=photo&branch=memorial`);
  assert.equal(memoriesCategoryHref(PET, "polaroid", "memorial"), `/memories?pet=${PET}&view=months&category=polaroid&branch=memorial`);
  assert.match(archive, /memorialMediaPair && \(category === "photo" \|\| category === "video"\)\) return "all"/);
  assert.match(archive, /branch="memorial" active="timeline"/);
  assert.match(archive, /fallback=\{memoriesTimelineHref\(petId, branch\)\}/);
});

