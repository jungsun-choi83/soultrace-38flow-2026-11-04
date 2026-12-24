import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { backRouteKey, returnToScreenHref } from "./back-link.ts";
import {
  legacyAlbumHref,
  memorialJourneyHref,
  memoriesHref,
  memoriesMonthHref,
  memoriesTimelineHref,
  memoryRecordHref,
} from "./memory-library.ts";
import { storyTabHrefs } from "./story-tabs.ts";

const read = (path: string) => readFileSync(path, "utf8");
const PET = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://soul-trace.invalid";
const query = (href: string) => new URL(href, ORIGIN).searchParams;

const archive = read("components/memories-archive.tsx");
const record = read("components/pet-first-memory.tsx");
const profile = read("components/pet-first-profile.tsx");

// ---------------------------------------------------------------------------
// One Memories page for the profile, the tab and the homes
// ---------------------------------------------------------------------------

test("the profile's album, the Memories tab and the homes open the same Memories page", () => {
  const unified = memoriesMonthHref(PET);
  assert.equal(unified, `/memories?pet=${PET}&view=months`);
  assert.equal(storyTabHrefs(PET, true, "living").memories, memoriesTimelineHref(PET, "living"));
  assert.equal(storyTabHrefs(PET, true, "memorial").memories, memoriesHref(PET, "memorial"));
  assert.equal(storyTabHrefs(PET, true, "memorial").journey, memorialJourneyHref(PET));
  // "Open the album" carries the profile as its way back.
  assert.match(profile, /const albumHref = memoriesMonthHref\(petId\);/);
  assert.match(profile, /<Link href=\{withBack\(albumHref\)\}/);
  // The Memories back arrow follows that `back` (the profile), else Home.
  assert.match(archive, /<BackFromUrlLink fallback=\{homeHref\} ariaLabel=\{copy\.back\}/);
  assert.match(read("components/memorial-home.tsx"), /withBack\(memoriesMonthHref\(petId, null, "memorial"\)\)/);
  assert.match(read("components/memorial-space.tsx"), /withBack\(memoriesMonthHref\(petId, null, "memorial"\)\)/);
});

test("the Memories page: Keep today's memory, the four folders, the timeline and Together", () => {
  const index = archive.slice(archive.indexOf('data-testid="memory-folders"'));
  const keep = index.indexOf('data-testid="keep-today"');
  const folders = index.indexOf("<CategoryFolderGrid");
  const timeline = index.indexOf("unified.timeline");
  const together = index.indexOf("unified.together");
  assert.ok(keep > 0 && keep < folders && folders < timeline && timeline < together, "order: keep, folders, timeline, together");
  // The original folder artwork and order are unchanged.
  assert.match(archive, /const CATEGORY_ORDER: MemoryFolderCategory\[\] = \["photo", "video", "polaroid", "letter"\];/);
  assert.match(archive, /<path d="M8 38h62l12 16h110v94H8V38z" fill="#ead6c4" \/>/);
  // Recording is the owner's only (family members get a view-only page).
  assert.match(archive, /const recordHref = canAdd && petId \? withBack\(memoryRecordHref\(petId\)\) : null;/);
  assert.match(archive, /canAdd=\{canEdit\}/);
  assert.match(archive, /const canEdit = access === "owner" && pet\?\.access !== "family";/);
  // Korean and English.
  assert.match(archive, /keepTitle: "오늘의 기억 남기기"/);
  assert.match(archive, /keepTitle: "Keep today's memory"/);
});

// ---------------------------------------------------------------------------
// Recording screen
// ---------------------------------------------------------------------------

test("Keep today's memory opens a dedicated recording screen with the existing forms", () => {
  assert.equal(memoryRecordHref(PET), `/my/pets/${PET}/memories/record`);
  for (const kept of [
    'fetch(`/api/my/pets/${petId}/photos`, { method: "POST", body: data })',
    'fetch(`/api/my/pets/${petId}/videos`, { method: "POST", body: data })',
    'fetch(`/api/my/pets/${petId}/memories`, {',
    "<LiveCamera",
    'name="place"',
    'name="memoryDate"',
    'textarea id="story-body" name="story" required maxLength={2000}',
    "captureVideoPoster(file)",
    "videoDuration(file)",
    "copy.saving",
  ]) {
    assert.ok(record.includes(kept), `recording keeps ${kept}`);
  }
  // No Album on this screen: no stats, Record/Collection/Together tabs or big previews.
  assert.doesNotMatch(record, /role="tablist"|<Stat |function AlbumEntry|scene="timeline"|display=large/);
  // Family members are sent to the view-only Memories instead of a dead end.
  assert.match(read("app/my/pets/[petId]/memories/record/page.tsx"), /=== "family"\) redirect\(memoriesMonthHref\(petId\)\)/);
});

test("saving returns to Memories without repeating it in history; Cancel returns without saving", () => {
  const memories = memoriesMonthHref(PET);
  const profileHref = `/my/pets/${PET}?pet=${PET}`;
  const fromMemories = `${memories}&back=${encodeURIComponent(profileHref)}`;
  // Opened from Memories: back to that same entry, with its own way back (the profile).
  assert.equal(returnToScreenHref(memories, fromMemories), fromMemories);
  // Opened from Home: Memories opens with Home as its way back.
  const home = `/dashboard/living?pet=${PET}`;
  const viaHome = returnToScreenHref(memories, home);
  assert.equal(backRouteKey(viaHome), backRouteKey(memories));
  assert.equal(query(viaHome).get("back"), home);
  // Nothing, or something unsafe: plain Memories.
  assert.equal(returnToScreenHref(memories, null), memories);
  assert.equal(returnToScreenHref(memories, "https://evil.example/"), memories);
  assert.equal(returnToScreenHref(memories, "/auth?returnTo=/"), memories);

  assert.match(record, /const memories = returnToScreenHref\(memoriesBase, searchParams\.get\(BACK_PARAM\)\);/);
  assert.match(record, /void returnToEntryThenReplace\(memories, memories, \(href\) => router\.replace\(href\)\);/);
  assert.match(record, /<BackFromUrlLink fallback=\{memoriesBase\} className="st-btn st-btn-quiet mt-3 w-full">\{RECORD_COPY\[lang === "en" \? "en" : "ko"\]\.cancel\}<\/BackFromUrlLink>/);
  // A failed save stays on the screen with the existing error.
  assert.match(record, /if \(!response\.ok\) \{\s*setSaving\(false\);\s*setSaveError\(true\);\s*return;\s*\}\s*finish\(form\);/);
});

// ---------------------------------------------------------------------------
// Organization
// ---------------------------------------------------------------------------

test("the timeline shows photos, videos and stories; Polaroids and Letters stay in their folders", () => {
  assert.equal(memoriesTimelineHref(PET), `/memories?pet=${PET}&view=timeline`);
  assert.match(archive, /const records = items\.filter\(\(item\) => item\.origin !== "polaroid" && !isMoodJournalItem\(item\)\);/);
  // The whole archive (with written stories) is read for the timeline.
  assert.match(archive, /\/\/ The timeline shows written stories too, so it reads the whole archive\.\r?\n\s*if \(view !== "months"\) return "all";/);
  // Same records: thumbnails are the gallery's small copies and open the same viewer.
  assert.match(archive, /function TimelineEntry[\s\S]*<MediaThumb hit=\{hit\}/);
  assert.match(archive, /<img src=\{hit\.thumbUrl \?\? hit\.url\}/);
  // Favorites (the old Collection), editing and deletion use the same patch/delete route.
  assert.match(archive, /aria-pressed=\{favoritesOnly\} onClick=\{\(\) => onFavoritesOnly\(!favoritesOnly\)\}/);
  assert.match(archive, /async function patchItem[\s\S]*method: "PATCH"[\s\S]*entryId: item\.entryId/);
  assert.match(archive, /async function removeItem[\s\S]*method: "DELETE"/);
  assert.match(archive, /canEdit=\{canEdit && item\.deletable\}/);
  const route = read("app/memories/page.tsx");
  assert.match(route, /viewValue === "months" \|\| viewValue === "timeline"/);
});

// ---------------------------------------------------------------------------
// Legacy routes
// ---------------------------------------------------------------------------

test("the old Album address opens the same pet's Memories, keeping month and back", () => {
  const profileHref = `/my/pets/${PET}`;
  assert.equal(legacyAlbumHref(PET, {}), memoriesMonthHref(PET));
  assert.equal(legacyAlbumHref(PET, { folder: "2026-11" }), memoriesMonthHref(PET, "2026-11"));
  assert.equal(legacyAlbumHref(PET, { folder: "2026-13" }), memoriesMonthHref(PET));
  assert.equal(legacyAlbumHref(PET, { pane: "collection" }), memoriesTimelineHref(PET));
  assert.equal(legacyAlbumHref(PET, { entry: "abc" }), memoriesTimelineHref(PET));
  assert.equal(legacyAlbumHref(PET, { pane: "together" }), memoriesMonthHref(PET));
  assert.equal(query(legacyAlbumHref(PET, { back: profileHref })).get("back"), profileHref);

  const albumRoute = read("app/my/pets/[petId]/memories/page.tsx");
  assert.match(albumRoute, /const target = legacyAlbumHref\(petId, await searchParams\);/);
  assert.match(albumRoute, /if \(!supabase \|\| !user\) redirect\(authEntryPath\(target\)\);\r?\n\s*redirect\(target\);/);
  assert.doesNotMatch(albumRoute, /PetFirstMemory/);
  // The old import screen and its alias.
  const memoriesRoute = read("app/memories/page.tsx");
  assert.match(memoriesRoute, /if \(view === "archive" && selected && \(!requested \|\| selected\.petId === requestedPetId\)\)/);
  assert.match(read("app/memories/import/page.tsx"), /hash === "compose" \? memoryRecordHref\(pet\)/);
  // The profile's old #album / #compose links.
  assert.match(profile, /window\.location\.hash === "#compose"\s*\? memoryRecordHref\(petId\)\s*: window\.location\.hash === "#album"\s*\? memoriesMonthHref\(petId\)/);
  // The guest journey keeps its own landing screen.
  assert.match(archive, /const showLandingHero = !folderView && \(access === "guest" \|\| \(access === "owner" && !pet\)\);/);
});
