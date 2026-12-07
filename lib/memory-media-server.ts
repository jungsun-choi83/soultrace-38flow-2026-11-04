import "server-only";

import sharp from "sharp";

import {
  DISPLAY_LONG_EDGE,
  POSTER_BUCKET,
  THUMBNAIL_SHORT_EDGE,
  displayPathFor,
  posterPathFor,
  signStorageRefs,
  storageKey,
  thumbnailPathFor,
  type BucketBatchSigner,
  type StorageRef,
} from "./memory-media.ts";

/** Signed media links stay valid for one hour, as before. */
export const MEDIA_SIGNED_URL_TTL_SECONDS = 3600;
/** Upper bound on originals converted after one response, so a large archive backfills gradually. */
const BACKFILL_PER_REQUEST = 12;

type StorageBucketApi = {
  createSignedUrls: (
    paths: string[],
    expiresIn: number,
  ) => Promise<{ data: { path: string | null; signedUrl: string | null; error: string | null }[] | null; error: unknown }>;
  download: (path: string) => Promise<{ data: Blob | null; error: unknown }>;
  upload: (
    path: string,
    body: Buffer,
    options: { contentType: string; upsert: boolean; cacheControl?: string },
  ) => Promise<{ error: unknown }>;
};

/** The caller's own Supabase client. Signing, reading, and writing all run under that user's storage policies. */
export type MediaStorageClient = {
  storage: { from: (bucket: string) => unknown };
};

function bucketApi(client: MediaStorageClient, bucket: string): StorageBucketApi {
  return client.storage.from(bucket) as StorageBucketApi;
}

export function supabaseBucketSigner(client: MediaStorageClient): BucketBatchSigner {
  return async (bucket, paths) => {
    const { data, error } = await bucketApi(client, bucket).createSignedUrls(paths, MEDIA_SIGNED_URL_TTL_SECONDS);
    const signed = new Map<string, string | null>();
    if (error || !data) return signed;
    for (const row of data) {
      if (row.path && row.signedUrl && !row.error) signed.set(row.path, row.signedUrl);
    }
    return signed;
  };
}

/**
 * Reuse of signed links, per signed-in owner. A signed link is a new URL every time it is
 * created, so re-signing on each visit defeats the browser cache and downloads the same
 * photo again. A link is reused only for the same owner and object, and only while at
 * least REUSE_MIN_REMAINING_MS of its validity is left. Only successful signings made
 * with the owner's own client are stored; missing objects are never cached.
 */
const REUSE_MIN_REMAINING_MS = 15 * 60 * 1000;
const SIGNED_CACHE_LIMIT = 20000;
const signedCache = new Map<string, { url: string; expiresAt: number }>();

function cacheKey(ownerId: string, bucket: string, path: string) {
  return `${ownerId}\n${bucket}\n${path}`;
}

function rememberSigned(key: string, url: string, expiresAt: number) {
  signedCache.delete(key);
  signedCache.set(key, { url, expiresAt });
  while (signedCache.size > SIGNED_CACHE_LIMIT) {
    const oldest = signedCache.keys().next().value;
    if (oldest === undefined) break;
    signedCache.delete(oldest);
  }
}

/** Removes reusable links for objects that were just deleted, so they are not handed out again. */
export function forgetSignedMedia(ownerId: string, bucket: string, paths: readonly string[]) {
  for (const path of paths) signedCache.delete(cacheKey(ownerId, bucket, path));
}

/**
 * Signs refs for display. With `ownerId`, still-fresh links signed earlier for that same
 * owner are reused and the rest are signed in one batch per bucket.
 */
export async function signMediaRefs(client: MediaStorageClient, refs: readonly StorageRef[], ownerId?: string) {
  if (!ownerId) return signStorageRefs(refs, supabaseBucketSigner(client));
  const now = Date.now();
  const reused = new Map<string, string>();
  const toSign: StorageRef[] = [];
  for (const ref of refs) {
    const hit = signedCache.get(cacheKey(ownerId, ref.bucket, ref.path));
    if (hit && hit.expiresAt - now > REUSE_MIN_REMAINING_MS) reused.set(storageKey(ref.bucket, ref.path), hit.url);
    else toSign.push(ref);
  }
  const signedAt = Date.now();
  const fresh = toSign.length ? await signStorageRefs(toSign, supabaseBucketSigner(client)) : new Map<string, string | null>();
  const expiresAt = signedAt + MEDIA_SIGNED_URL_TTL_SECONDS * 1000;
  for (const ref of toSign) {
    const url = fresh.get(storageKey(ref.bucket, ref.path));
    if (url) rememberSigned(cacheKey(ownerId, ref.bucket, ref.path), url, expiresAt);
  }
  for (const [key, url] of reused) fresh.set(key, url);
  return fresh;
}

/** Resizes an image to a small WebP display copy. EXIF orientation is applied; the original file is not changed. */
export async function renderThumbnail(source: Buffer): Promise<Buffer> {
  return sharp(source, { failOn: "none" })
    .rotate()
    .resize({
      width: THUMBNAIL_SHORT_EDGE,
      height: THUMBNAIL_SHORT_EDGE,
      fit: "outside",
      withoutEnlargement: true,
    })
    .webp({ quality: 74 })
    .toBuffer();
}

/** Resizes an image to a large WebP display copy for full-width pet photos. The original file is not changed. */
export async function renderDisplayCopy(source: Buffer): Promise<Buffer> {
  return sharp(source, { failOn: "none" })
    .rotate()
    .resize({
      width: DISPLAY_LONG_EDGE,
      height: DISPLAY_LONG_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 82 })
    .toBuffer();
}

export type DerivedKind = "thumb" | "display";

const DERIVED = {
  thumb: { pathFor: thumbnailPathFor, render: renderThumbnail },
  display: { pathFor: displayPathFor, render: renderDisplayCopy },
} as const;

/** Writes a thumbnail beside its original. An existing thumbnail is left as it is. */
export async function storeThumbnail(client: MediaStorageClient, ref: StorageRef, source: Buffer): Promise<boolean> {
  return storeDerived(client, ref, "thumb", source);
}

/** Writes a smaller copy of the given kind beside its original. An existing copy is left as it is. */
export async function storeDerived(client: MediaStorageClient, ref: StorageRef, kind: DerivedKind, source: Buffer): Promise<boolean> {
  try {
    const copy = await DERIVED[kind].render(source);
    const { error } = await bucketApi(client, ref.bucket).upload(DERIVED[kind].pathFor(ref.path), copy, {
      contentType: "image/webp",
      upsert: false,
      cacheControl: "31536000",
    });
    // A duplicate means another request already wrote it.
    return !error || /exist|duplicate/i.test(String((error as { message?: unknown }).message ?? ""));
  } catch {
    return false;
  }
}

/**
 * Saves a video's still frame beside it (in the photo bucket, same owner folder). The frame
 * comes from the uploader's browser, so it is decoded and re-encoded here: only a clean,
 * small WebP is ever stored. An existing poster is left as it is.
 */
export async function storeVideoPoster(client: MediaStorageClient, videoPath: string, frame: Buffer): Promise<boolean> {
  try {
    const poster = await renderThumbnail(frame);
    const { error } = await bucketApi(client, POSTER_BUCKET).upload(posterPathFor(videoPath), poster, {
      contentType: "image/webp",
      upsert: false,
      cacheControl: "31536000",
    });
    return !error || /exist|duplicate/i.test(String((error as { message?: unknown }).message ?? ""));
  } catch {
    return false;
  }
}

/** Originals being converted by this server instance, so overlapping requests do not repeat the same work. */
const backfillInFlight = new Set<string>();
const BACKFILL_CONCURRENCY = 3;

/** Creates missing thumbnails for already uploaded originals. Bounded per call; failures are skipped quietly. */
export async function backfillThumbnails(client: MediaStorageClient, missing: readonly StorageRef[]): Promise<number> {
  return backfillDerived(client, missing.map((ref) => ({ ref, kinds: ["thumb"] as DerivedKind[] })));
}

/**
 * Creates missing smaller copies for already uploaded originals, reading each original once
 * for all the kinds it lacks. Bounded per call; failures are skipped quietly.
 */
export async function backfillDerived(
  client: MediaStorageClient,
  missing: readonly { ref: StorageRef; kinds: readonly DerivedKind[] }[],
): Promise<number> {
  const claimed: { ref: StorageRef; kinds: readonly DerivedKind[] }[] = [];
  for (const item of missing) {
    if (claimed.length >= BACKFILL_PER_REQUEST) break;
    const key = `${item.ref.bucket}\n${item.ref.path}`;
    if (!item.kinds.length || backfillInFlight.has(key)) continue;
    backfillInFlight.add(key);
    claimed.push(item);
  }
  let created = 0;
  let next = 0;
  const worker = async () => {
    while (next < claimed.length) {
      const { ref, kinds } = claimed[next++];
      try {
        const { data, error } = await bucketApi(client, ref.bucket).download(ref.path);
        if (error || !data) continue;
        const source = Buffer.from(await data.arrayBuffer());
        for (const kind of kinds) if (await storeDerived(client, ref, kind, source)) created += 1;
      } catch {
        // The original stays available; a later visit retries.
      } finally {
        backfillInFlight.delete(`${ref.bucket}\n${ref.path}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(BACKFILL_CONCURRENCY, claimed.length) }, worker));
  return created;
}
