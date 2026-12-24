import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { letterPathForLifeStatus } from "./pet-first-archive.ts";
import { memoryRecordHref, polaroidHrefFromArchive } from "./memory-library.ts";

const hub = readFileSync("components/create-hub.tsx", "utf8");

test("Create keeps the original letter and Polaroid destinations and adds the real memory recorder", () => {
  assert.match(hub, /letterPathForLifeStatus\(lifeStatus, petId\)/);
  assert.match(hub, /polaroidHrefFromArchive\(petId\)/);
  assert.match(hub, /memoryRecordHref\(petId\)/);
  assert.match(hub, /href=\{withBack\(letterHref\)\}/);
  assert.match(hub, /href=\{withBack\(polaroidHref\)\}/);
  assert.match(hub, /href=\{withBack\(recordHref\)\}/);
  assert.match(hub, /dailyLifeGrowth: "Daily Life & Growth Records"/);
  assert.match(hub, /growthWeightVeterinary: "Growth · Weight · Veterinary Notes"/);
  assert.match(hub, /moodJournal: "Today's Mood Journal"/);
  assert.match(hub, /dailyLifeGrowth: "일상과 성장 기록"/);
  assert.match(hub, /growthWeightVeterinary: "성장 · 몸무게 · 병원 메모"/);
  assert.match(hub, /moodJournal: "오늘의 마음 일기 쓰기"/);
  assert.equal((hub.match(/href=\{withBack\(recordHref\)\}/g) ?? []).length, 2);
  // The journal tile opens the private journal, never the family-readable recorder.
  assert.match(hub, /petId && lifeStatus === "memorial" \? <Link\s+href=\{withBack\(moodJournalHref\(petId\)\)\}/);
  assert.equal(letterPathForLifeStatus("living", "pet-1"), "/living?petId=pet-1");
  assert.equal(letterPathForLifeStatus("memorial", "pet-1"), "/memorial?petId=pet-1");
  assert.equal(polaroidHrefFromArchive("pet 1"), "/polaroid?petId=pet+1");
  assert.equal(memoryRecordHref("pet 1"), "/my/pets/pet%201/memories/record");
});

test("Create preserves pet context and does not link to Stitch prototype paths", () => {
  assert.match(hub, /<PetContextSelector\s+variant="header"/);
  assert.match(hub, /hrefFor=\{\(pet\) =>/);
  assert.match(hub, /`\/create\?\$\{params\.toString\(\)\}`/);
  assert.match(hub, /<StoryTabbar current="create"/);
  assert.doesNotMatch(hub, /\/(?:14|16|18)\/code\.html/);

  const selector = readFileSync("components/pet-context-selector.tsx", "utf8");
  assert.match(selector, /variant === "header"/);
  assert.match(selector, /fallback="paw"/);
  assert.match(selector, /bg-\[#f0eee7\] text-\[#85907e\]/);
});
