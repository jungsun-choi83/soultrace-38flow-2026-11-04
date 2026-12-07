/**
 * Batched private-media signing and smaller display copies.
 *
 * Originals stay untouched in their private bucket. Smaller copies, when they
 * exist, live beside their original, so they sit under the same owner folder
 * and the same storage policies apply:
 * - `<original path>.thumb.webp`: a small tile thumbnail
 * - `<original path>.display.webp`: a large copy for full-width pet photos
 * - `<video path>.poster.webp`: a still frame of a video, kept in the photo bucket
 *   (which accepts only images) under the same owner folder as the video
 */

export const THUMBNAIL_SUFFIX = ".thumb.webp";
/** Shortest edge of a display thumbnail, in pixels. Tiles render at ~120 CSS px (~360 device px). */
export const THUMBNAIL_SHORT_EDGE = 640;
export const DISPLAY_SUFFIX = ".display.webp";
/** Longest edge of a display copy, in pixels: sharp across a phone-wide hero at 3x density. */
export const DISPLAY_LONG_EDGE = 1600;
export const POSTER_SUFFIX = ".poster.webp";
/** Video posters are images, so they live in the photo bucket under the video's own path. */
export const POSTER_BUCKET = "life-archive-photos";
/** Largest still frame accepted from the browser with a video upload. */
export const VIDEO_POSTER_MAX_BYTES = 1_000_000;
const THUMBNAIL_SOURCE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
/** Supabase accepts large path lists; chunking keeps each request body small. */
const SIGN_CHUNK = 500;

export type StorageRef = { bucket: string; path: string };

/** Signs many paths in one bucket. Returns a signed URL, or null when that object is missing or not readable. */
export type BucketBatchSigner = (bucket: string, paths: string[]) => Promise<Map<string, string | null>>;

export function storageKey(bucket: string, path: string): string {
  return `${bucket}\n${path}`;
}

export function thumbnailPathFor(path: string): string {
  return `${path}${THUMBNAIL_SUFFIX}`;
}

export function displayPathFor(path: string): string {
  return `${path}${DISPLAY_SUFFIX}`;
}

export function posterPathFor(videoPath: string): string {
  return `${videoPath}${POSTER_SUFFIX}`;
}

export function isThumbnailPath(path: string): boolean {
  return path.endsWith(THUMBNAIL_SUFFIX);
}

/** A smaller copy made by this app (thumbnail or display copy), never an original. */
export function isDerivedPath(path: string): boolean {
  return path.endsWith(THUMBNAIL_SUFFIX) || path.endsWith(DISPLAY_SUFFIX) || path.endsWith(POSTER_SUFFIX);
}

export function canHaveThumbnail(contentType: string, path: string): boolean {
  return THUMBNAIL_SOURCE_TYPES.has(contentType) && !isDerivedPath(path);
}

/** Thumbnail paths for every image path given, for removal alongside the originals. */
export function thumbnailPathsFor(paths: readonly string[]): string[] {
  return paths.filter((path) => !isDerivedPath(path)).map(thumbnailPathFor);
}

/** Every smaller copy that may exist for these originals, for removal alongside them. */
export function derivedPathsFor(paths: readonly string[]): string[] {
  const originals = paths.filter((path) => !isDerivedPath(path));
  return [...originals.map(thumbnailPathFor), ...originals.map(displayPathFor)];
}

/**
 * Signs every ref with one request per bucket (chunked), instead of one request per object.
 * A failed bucket request leaves its refs unsigned (null) rather than failing the others.
 */
export async function signStorageRefs(
  refs: readonly StorageRef[],
  signBucket: BucketBatchSigner,
): Promise<Map<string, string | null>> {
  const byBucket = new Map<string, Set<string>>();
  for (const ref of refs) {
    if (!ref.bucket || !ref.path) continue;
    const paths = byBucket.get(ref.bucket) ?? new Set<string>();
    paths.add(ref.path);
    byBucket.set(ref.bucket, paths);
  }

  const result = new Map<string, string | null>();
  const jobs: Promise<void>[] = [];
  for (const [bucket, pathSet] of byBucket) {
    const paths = [...pathSet];
    for (let start = 0; start < paths.length; start += SIGN_CHUNK) {
      const chunk = paths.slice(start, start + SIGN_CHUNK);
      jobs.push((async () => {
        let signed: Map<string, string | null>;
        try {
          signed = await signBucket(bucket, chunk);
        } catch {
          signed = new Map();
        }
        for (const path of chunk) result.set(storageKey(bucket, path), signed.get(path) ?? null);
      })());
    }
  }
  await Promise.all(jobs);
  return result;
}

export type SignableAsset = {
  asset_id: string;
  storage_bucket: string;
  storage_path: string;
  content_type: string;
  asset_order: number;
};

export type DisplayAsset = {
  assetId: string;
  /** The original, full-resolution object. Used for detail views, video playback, and downloads. */
  url: string;
  /** A small display copy for tiles and covers, when one exists. */
  thumbUrl?: string;
  /** A large display copy for photos shown wide, when it was asked for and exists. */
  displayUrl?: string;
  /** A still frame for a video, when one was saved with it. */
  posterUrl?: string;
  contentType: string;
  order: number;
};

export type DisplayOptions = {
  /** Also look up the large display copy of each image (for screens that show photos wide). */
  large?: boolean;
};

/** Every ref needed to show these assets: each original, plus a thumbnail (and, if asked, a display copy) lookup for each image. */
export function displayRefsFor(assets: readonly SignableAsset[], options: DisplayOptions = {}): StorageRef[] {
  return assets.flatMap((asset) => {
    const original = { bucket: asset.storage_bucket, path: asset.storage_path };
    if (mediaKindOf(asset.content_type) === "video") return [original, { bucket: POSTER_BUCKET, path: posterPathFor(asset.storage_path) }];
    if (!canHaveThumbnail(asset.content_type, asset.storage_path)) return [original];
    const refs = [original, { bucket: asset.storage_bucket, path: thumbnailPathFor(asset.storage_path) }];
    if (options.large) refs.push({ bucket: asset.storage_bucket, path: displayPathFor(asset.storage_path) });
    return refs;
  });
}

/** Whether a request asked for large display copies (`?display=large`). */
export function wantsLargeDisplay(value: string | null | undefined): boolean {
  return value === "large";
}

/**
 * Builds display assets from batch-signed URLs. An asset whose original could not be
 * signed is left out and counted, matching the previous per-asset behavior. Images
 * without a thumbnail yet fall back to the original and are reported for backfill.
 */
export function toDisplayAssets(
  assets: readonly SignableAsset[],
  signed: ReadonlyMap<string, string | null>,
  options: DisplayOptions = {},
): { assets: DisplayAsset[]; failedCount: number; missingThumbnails: StorageRef[]; missingDisplays: StorageRef[] } {
  const available: DisplayAsset[] = [];
  const missingThumbnails: StorageRef[] = [];
  const missingDisplays: StorageRef[] = [];
  let failedCount = 0;
  for (const asset of assets) {
    const url = signed.get(storageKey(asset.storage_bucket, asset.storage_path)) ?? null;
    if (!url) {
      failedCount += 1;
      continue;
    }
    const display: DisplayAsset = {
      assetId: asset.asset_id,
      url,
      contentType: asset.content_type || "application/octet-stream",
      order: asset.asset_order,
    };
    if (mediaKindOf(asset.content_type) === "video") {
      const posterUrl = signed.get(storageKey(POSTER_BUCKET, posterPathFor(asset.storage_path))) ?? null;
      if (posterUrl) display.posterUrl = posterUrl;
    }
    if (canHaveThumbnail(asset.content_type, asset.storage_path)) {
      const thumbUrl = signed.get(storageKey(asset.storage_bucket, thumbnailPathFor(asset.storage_path))) ?? null;
      if (thumbUrl) display.thumbUrl = thumbUrl;
      else missingThumbnails.push({ bucket: asset.storage_bucket, path: asset.storage_path });
      if (options.large) {
        const displayUrl = signed.get(storageKey(asset.storage_bucket, displayPathFor(asset.storage_path))) ?? null;
        if (displayUrl) display.displayUrl = displayUrl;
        else missingDisplays.push({ bucket: asset.storage_bucket, path: asset.storage_path });
      }
    }
    available.push(display);
  }
  return { assets: available, failedCount, missingThumbnails, missingDisplays };
}

/**
 * What a Memories screen needs from the archive:
 * - "all": every memory with signed media (the archive grid and older callers; the default)
 * - "summary": folder counts and the photo-folder cover only (the folder index)
 * - "photo" / "video": only memories with media of that kind (one folder)
 * - "meta": no timeline at all (the Polaroid and Letter folders)
 */
export type MemoryScope = "all" | "summary" | "photo" | "video" | "meta";

export function parseMemoryScope(value: string | null | undefined): MemoryScope {
  return value === "summary" || value === "photo" || value === "video" || value === "meta" ? value : "all";
}

export function mediaKindOf(contentType: string): "photo" | "video" | null {
  if (contentType.startsWith("image/")) return "photo";
  if (contentType.startsWith("video/")) return "video";
  return null;
}

/** The assets a scope shows. Unscoped views keep every asset as before. */
export function assetsForScope<T extends { content_type: string }>(assets: readonly T[], scope: MemoryScope): T[] {
  if (scope === "photo" || scope === "video") return assets.filter((asset) => mediaKindOf(asset.content_type) === scope);
  return [...assets];
}

export type MemoryFolderSummary = {
  photoCount: number;
  videoCount: number;
};

type Derived = "thumb" | "display";

/** Merges missing thumbnails and display copies into one backfill item per original. */
export function missingDerivedItems(missing: { thumb?: readonly StorageRef[]; display?: readonly StorageRef[] }) {
  const items = new Map<string, { ref: StorageRef; kinds: Derived[] }>();
  for (const kind of ["thumb", "display"] as const) {
    for (const ref of missing[kind] ?? []) {
      const key = storageKey(ref.bucket, ref.path);
      const item = items.get(key) ?? { ref, kinds: [] };
      if (!item.kinds.includes(kind)) item.kinds.push(kind);
      items.set(key, item);
    }
  }
  return [...items.values()];
}

/**
 * Folder counts as the folder index shows them: one per photo or video file, across
 * memories in newest-first order. Also returns the first photo, which is the folder cover.
 */
export function summarizeMemoryMedia<T extends { content_type: string }>(
  items: readonly { assets: readonly T[] }[],
): { summary: MemoryFolderSummary; cover: T | null } {
  let photoCount = 0;
  let videoCount = 0;
  let cover: T | null = null;
  for (const item of items) {
    for (const asset of item.assets) {
      const kind = mediaKindOf(asset.content_type);
      if (kind === "photo") {
        photoCount += 1;
        cover ??= asset;
      } else if (kind === "video") {
        videoCount += 1;
      }
    }
  }
  return { summary: { photoCount, videoCount }, cover };
}
