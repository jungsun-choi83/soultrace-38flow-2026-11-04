import assert from "node:assert/strict";
import test from "node:test";

import {
  availableHighlightPeriods,
  buildMemorialHighlight,
  initialHighlightPeriod,
  memorialHighlightSlides,
  previousMonthKey,
  previousYearKey,
  stableMemorialMusicIndex,
} from "./memorial-highlights.ts";
import type { MemoryLibraryItem } from "./memory-library.ts";

function memory(entryId: string, happenedOn: string | null, createdAt: string, assetCount = 1): MemoryLibraryItem {
  return {
    entryId,
    kind: "photo",
    title: entryId,
    story: null,
    place: null,
    favorite: false,
    happenedOn,
    createdAt,
    origin: "pet_first",
    deletable: true,
    assets: Array.from({ length: assetCount }, (_, order) => ({
      assetId: `${entryId}-${order}`,
      url: `https://private.invalid/${entryId}/${order}`,
      contentType: "image/jpeg",
      order,
    })),
  };
}

test("month and year boundaries select the last completed periods", () => {
  assert.equal(previousMonthKey("2026-01-01"), "2025-12");
  assert.equal(previousMonthKey("2026-03-01"), "2026-02");
  assert.equal(previousYearKey("2026-01-01"), "2025");
  assert.deepEqual(initialHighlightPeriod("2026-01-01"), { kind: "year", key: "2025" });
  assert.deepEqual(initialHighlightPeriod("2026-02-01"), { kind: "month", key: "2026-01" });
});

test("monthly and yearly highlights use explicit Memory Timeline dates, never createdAt", () => {
  const timeline = [
    memory("dated-december", "2025-12-03", "2026-02-04T00:00:00Z"),
    memory("saved-in-december", null, "2025-12-04T00:00:00Z"),
    memory("dated-january", "2026-01-02", "2025-11-01T00:00:00Z"),
  ];

  assert.deepEqual(buildMemorialHighlight(timeline, { kind: "month", key: "2025-12" }).media.map((item) => item.entryId), ["dated-december"]);
  assert.deepEqual(buildMemorialHighlight(timeline, { kind: "year", key: "2025" }).media.map((item) => item.entryId), ["dated-december"]);
  assert.deepEqual(availableHighlightPeriods(timeline, "2026-01-01").slice(0, 3), [
    { kind: "year", key: "2025" },
    { kind: "month", key: "2025-12" },
  ]);
});

test("an empty month falls back to older dated media without borrowing the selected month label", () => {
  const timeline = [
    memory("older", "2025-10-14", "2025-10-14T12:00:00Z"),
    memory("after-target", "2025-12-02", "2025-12-02T12:00:00Z"),
  ];
  const highlight = buildMemorialHighlight(timeline, { kind: "month", key: "2025-11" });
  assert.equal(highlight.fallback, true);
  assert.deepEqual(highlight.media.map((item) => item.entryId), ["older"]);
});

test("empty archives stay empty and dated selections are capped deterministically", () => {
  assert.deepEqual(buildMemorialHighlight([], { kind: "month", key: "2025-11" }), {
    period: { kind: "month", key: "2025-11" }, media: [], fallback: false,
  });
  const timeline = Array.from({ length: 12 }, (_, index) =>
    memory(`m${index}`, `2025-11-${String(index + 1).padStart(2, "0")}`, `2025-11-${String(index + 1).padStart(2, "0")}T00:00:00Z`),
  );
  const first = buildMemorialHighlight(timeline, { kind: "month", key: "2025-11" });
  const second = buildMemorialHighlight(timeline, { kind: "month", key: "2025-11" });
  assert.equal(first.media.length, 6);
  assert.deepEqual(first.media.map((item) => item.assetId), second.media.map((item) => item.assetId));
  assert.deepEqual(first.media.map((item) => item.entryId), ["m0", "m2", "m4", "m7", "m9", "m11"]);
});

test("slideshow layouts and runtimes adapt to media availability", () => {
  const media = Array.from({ length: 8 }, (_, index) => ({
    assetId: String(index), entryId: String(index), happenedOn: "2025-11-01", title: null,
    url: `https://private.invalid/${index}`, contentType: "image/jpeg",
  }));
  assert.deepEqual(memorialHighlightSlides([]), []);
  assert.deepEqual(memorialHighlightSlides(media.slice(0, 1)).map((slide) => slide.layout), ["full"]);
  assert.equal(memorialHighlightSlides(media.slice(0, 1)).reduce((sum, slide) => sum + slide.seconds, 0), 14);
  assert.deepEqual(memorialHighlightSlides(media.slice(0, 2)).map((slide) => slide.layout), ["full", "pair"]);
  assert.equal(memorialHighlightSlides(media.slice(0, 2)).reduce((sum, slide) => sum + slide.seconds, 0), 12);
  assert.equal(memorialHighlightSlides(media.slice(0, 3)).reduce((sum, slide) => sum + slide.seconds, 0), 18);
  assert.deepEqual(memorialHighlightSlides(media.slice(0, 4)).map((slide) => slide.layout), ["full", "pair", "scrapbook", "collage"]);
  assert.equal(memorialHighlightSlides(media.slice(0, 4)).reduce((sum, slide) => sum + slide.seconds, 0), 20);
  const full = memorialHighlightSlides(media);
  assert.deepEqual(full.map((slide) => slide.layout), ["full", "pair", "scrapbook", "collage"]);
  assert.equal(full.reduce((sum, slide) => sum + slide.seconds, 0), 22);
  assert.ok(full.flatMap((slide) => slide.media).length <= 9);
});

test("music selection is pseudorandom but stable for each highlight period", () => {
  const period = { kind: "month" as const, key: "2025-11" };
  const first = stableMemorialMusicIndex("pet-1", period, 3);
  assert.equal(stableMemorialMusicIndex("pet-1", period, 3), first);
  assert.ok(first >= 0 && first < 3);
});
