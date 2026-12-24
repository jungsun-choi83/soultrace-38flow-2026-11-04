import type { MemoryLibraryItem } from "./memory-library.ts";

export type MemorialHighlightPeriod =
  | { kind: "month"; key: string }
  | { kind: "year"; key: string };

export type HighlightMedia = {
  assetId: string;
  entryId: string;
  happenedOn: string;
  title: string | null;
  url: string;
  displayUrl?: string;
  thumbUrl?: string;
  posterUrl?: string;
  contentType: string;
};

export type MemorialHighlight = {
  period: MemorialHighlightPeriod;
  media: HighlightMedia[];
  fallback: boolean;
};

export type MemorialHighlightSlide = {
  layout: "full" | "pair" | "scrapbook" | "collage";
  media: HighlightMedia[];
  seconds: number;
};

export const MEMORIAL_HIGHLIGHT_MEDIA_LIMIT = 6;

export function previousMonthKey(today: string): string {
  const [year, month] = todayParts(today);
  const previous = new Date(Date.UTC(year, month - 2, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function previousYearKey(today: string): string {
  return String(todayParts(today)[0] - 1);
}

/** Periods are derived only from explicit Memory Timeline dates, never upload dates. */
export function availableHighlightPeriods(
  timeline: readonly MemoryLibraryItem[],
  today: string,
): MemorialHighlightPeriod[] {
  const currentMonth = today.slice(0, 7);
  const currentYear = today.slice(0, 4);
  const months = new Set<string>();
  const years = new Set<string>();
  for (const item of timeline) {
    if (!validTimelineDate(item.happenedOn) || !mediaFor(item).length) continue;
    const month = item.happenedOn.slice(0, 7);
    const year = item.happenedOn.slice(0, 4);
    if (month < currentMonth) months.add(month);
    if (year < currentYear) years.add(year);
  }

  // Always offer the just-completed month, even when it needs the older-memory fallback.
  months.add(previousMonthKey(today));
  years.add(previousYearKey(today));
  return [
    ...[...years].sort((a, b) => b.localeCompare(a)).map((key) => ({ kind: "year" as const, key })),
    ...[...months].sort((a, b) => b.localeCompare(a)).map((key) => ({ kind: "month" as const, key })),
  ];
}

export function initialHighlightPeriod(today: string): MemorialHighlightPeriod {
  const [year, month] = todayParts(today);
  return month === 1
    ? { kind: "year", key: String(year - 1) }
    : { kind: "month", key: previousMonthKey(today) };
}

export function buildMemorialHighlight(
  timeline: readonly MemoryLibraryItem[],
  period: MemorialHighlightPeriod,
): MemorialHighlight {
  const matches = timeline.flatMap((item) => {
    if (!validTimelineDate(item.happenedOn)) return [];
    const matchesPeriod = period.kind === "month"
      ? item.happenedOn.slice(0, 7) === period.key
      : item.happenedOn.slice(0, 4) === period.key;
    return matchesPeriod ? mediaFor(item) : [];
  });
  if (matches.length) {
    return { period, media: spreadSelection(matches), fallback: false };
  }

  const cutoff = period.kind === "month" ? `${period.key}-01` : `${period.key}-01-01`;
  const older = timeline.flatMap((item) =>
    validTimelineDate(item.happenedOn) && item.happenedOn < cutoff ? mediaFor(item) : [],
  );
  return { period, media: spreadSelection(older), fallback: older.length > 0 };
}

export function memorialHighlightSlides(items: readonly HighlightMedia[]): MemorialHighlightSlide[] {
  const media = [...items];
  const count = media.length;
  if (count < 1) return [];
  if (count === 1) return [{ layout: "full", media: [media[0]], seconds: 14 }];
  if (count === 2) return [
    { layout: "full", media: [media[0]], seconds: 6 },
    { layout: "pair", media: [media[0], media[1]], seconds: 6 },
  ];
  if (count === 3) return [
    { layout: "full", media: [media[0]], seconds: 6 },
    { layout: "pair", media: [media[1], media[2]], seconds: 6 },
    { layout: "scrapbook", media: [media[2]], seconds: 6 },
  ];
  if (count === 4) return [
    { layout: "full", media: [media[0]], seconds: 5 },
    { layout: "pair", media: [media[1], media[2]], seconds: 5 },
    { layout: "scrapbook", media: [media[3]], seconds: 5 },
    { layout: "collage", media: [media[0], media[2], media[3]], seconds: 5 },
  ];
  const selected = media.slice(0, MEMORIAL_HIGHLIGHT_MEDIA_LIMIT);
  return [
    { layout: "full", media: [selected[0]], seconds: 5.5 },
    { layout: "pair", media: [selected[1], selected[2]], seconds: 5.5 },
    { layout: "scrapbook", media: [selected[3]], seconds: 5.5 },
    { layout: "collage", media: selected.length > 5 ? selected.slice(4) : [selected[4], selected[1]], seconds: 5.5 },
  ];
}

/** Pseudorandom soundtrack selection tied to a highlight, so each replay stays the same. */
export function stableMemorialMusicIndex(petId: string, period: MemorialHighlightPeriod, trackCount: number): number {
  if (trackCount < 1) return 0;
  const seed = `${petId}:${period.kind}:${period.key}`;
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % trackCount;
}

function mediaFor(item: MemoryLibraryItem): HighlightMedia[] {
  return item.assets
    .filter((asset) => asset.contentType.startsWith("image/") || asset.contentType.startsWith("video/"))
    .map((asset) => ({
      assetId: asset.assetId,
      entryId: item.entryId,
      happenedOn: item.happenedOn!,
      title: item.title,
      url: asset.url,
      displayUrl: asset.displayUrl,
      thumbUrl: asset.thumbUrl,
      posterUrl: asset.posterUrl,
      contentType: asset.contentType,
    }));
}

function spreadSelection(media: readonly HighlightMedia[]): HighlightMedia[] {
  const ordered = [...media].sort((a, b) =>
    a.happenedOn.localeCompare(b.happenedOn)
    || a.entryId.localeCompare(b.entryId)
    || a.assetId.localeCompare(b.assetId),
  );
  if (ordered.length <= MEMORIAL_HIGHLIGHT_MEDIA_LIMIT) return ordered;
  const last = ordered.length - 1;
  return Array.from({ length: MEMORIAL_HIGHLIGHT_MEDIA_LIMIT }, (_, index) =>
    ordered[Math.round(index * last / (MEMORIAL_HIGHLIGHT_MEDIA_LIMIT - 1))],
  );
}

function validTimelineDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() + 1 === month && parsed.getUTCDate() === day;
}

function todayParts(today: string): [number, number] {
  if (!validTimelineDate(today)) throw new Error("Expected today as YYYY-MM-DD.");
  const [year, month] = today.split("-").map(Number);
  return [year, month];
}
