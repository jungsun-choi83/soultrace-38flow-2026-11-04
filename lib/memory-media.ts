/**
 * Batched private-media signing and display thumbnails.
 *
 * Originals stay untouched in their private bucket. A display thumbnail, when
 * one exists, lives beside its original at `<original path>.thumb.webp`, so it
 * sits under the same owner folder and the same storage policies apply.
 */

export const THUMBNAIL_SUFFIX = ".thumb.webp";
/** Shortest edge of a display thumbnail, in pixels. Tiles render at ~120 CSS px (~360 device px). */
export const THUMBNAIL_SHORT_EDGE = 640;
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

export function isThumbnailPath(path: string): boolean {
  return path.endsWith(THUMBNAIL_SUFFIX);
}

export function canHaveThumbnail(contentType: string, path: string): boolean {
  return THUMBNAIL_SOURCE_TYPES.has(contentType) && !isThumbnailPath(path);
}

/** Thumbnail paths for every image path given, for removal alongside the originals. */
export function thumbnailPathsFor(paths: readonly string[]): string[] {
  return paths.filter((path) => !isThumbnailPath(path)).map(thumbnailPathFor);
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
  contentType: string;
  order: number;
};

/** Every ref needed to show these assets: each original, plus a thumbnail lookup for each image. */
export function displayRefsFor(assets: readonly SignableAsset[]): StorageRef[] {
  return assets.flatMap((asset) => {
    const original = { bucket: asset.storage_bucket, path: asset.storage_path };
    return canHaveThumbnail(asset.content_type, asset.storage_path)
      ? [original, { bucket: asset.storage_bucket, path: thumbnailPathFor(asset.storage_path) }]
      : [original];
  });
}

/**
 * Builds display assets from batch-signed URLs. An asset whose original could not be
 * signed is left out and counted, matching the previous per-asset behavior. Images
 * without a thumbnail yet fall back to the original and are reported for backfill.
 */
export function toDisplayAssets(
  assets: readonly SignableAsset[],
  signed: ReadonlyMap<string, string | null>,
): { assets: DisplayAsset[]; failedCount: number; missingThumbnails: StorageRef[] } {
  const available: DisplayAsset[] = [];
  const missingThumbnails: StorageRef[] = [];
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
    if (canHaveThumbnail(asset.content_type, asset.storage_path)) {
      const thumbUrl = signed.get(storageKey(asset.storage_bucket, thumbnailPathFor(asset.storage_path))) ?? null;
      if (thumbUrl) display.thumbUrl = thumbUrl;
      else missingThumbnails.push({ bucket: asset.storage_bucket, path: asset.storage_path });
    }
    available.push(display);
  }
  return { assets: available, failedCount, missingThumbnails };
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
