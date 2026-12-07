import "server-only";

import sharp from "sharp";

import {
  THUMBNAIL_SHORT_EDGE,
  signStorageRefs,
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

export function signMediaRefs(client: MediaStorageClient, refs: readonly StorageRef[]) {
  return signStorageRefs(refs, supabaseBucketSigner(client));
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

/** Writes a thumbnail beside its original. An existing thumbnail is left as it is. */
export async function storeThumbnail(client: MediaStorageClient, ref: StorageRef, source: Buffer): Promise<boolean> {
  try {
    const thumbnail = await renderThumbnail(source);
    const { error } = await bucketApi(client, ref.bucket).upload(thumbnailPathFor(ref.path), thumbnail, {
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

/** Originals being converted by this server instance, so overlapping requests do not repeat the same work. */
const backfillInFlight = new Set<string>();
const BACKFILL_CONCURRENCY = 3;

/** Creates missing thumbnails for already uploaded originals. Bounded per call; failures are skipped quietly. */
export async function backfillThumbnails(client: MediaStorageClient, missing: readonly StorageRef[]): Promise<number> {
  const claimed: StorageRef[] = [];
  for (const ref of missing) {
    if (claimed.length >= BACKFILL_PER_REQUEST) break;
    const key = `${ref.bucket}\n${ref.path}`;
    if (backfillInFlight.has(key)) continue;
    backfillInFlight.add(key);
    claimed.push(ref);
  }
  let created = 0;
  let next = 0;
  const worker = async () => {
    while (next < claimed.length) {
      const ref = claimed[next++];
      try {
        const { data, error } = await bucketApi(client, ref.bucket).download(ref.path);
        if (!error && data && await storeThumbnail(client, ref, Buffer.from(await data.arrayBuffer()))) created += 1;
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
