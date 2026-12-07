import assert from "node:assert/strict";
import test from "node:test";

import {
  canHaveThumbnail,
  derivedPathsFor,
  displayPathFor,
  displayRefsFor,
  missingDerivedItems,
  posterPathFor,
  wantsLargeDisplay,
  signStorageRefs,
  storageKey,
  thumbnailPathFor,
  thumbnailPathsFor,
  toDisplayAssets,
  type SignableAsset,
  assetsForScope,
  parseMemoryScope,
  summarizeMemoryMedia,
} from "./memory-media.ts";

const photo = (id: string, path: string, type = "image/jpeg"): SignableAsset => ({
  asset_id: id,
  storage_bucket: "life-archive-photos",
  storage_path: path,
  content_type: type,
  asset_order: 0,
});

test("thumbnails live beside the original, inside the same owner folder", () => {
  const original = "owner-1/pet-1/pet-first/entry-1/asset-1.jpg";
  assert.equal(thumbnailPathFor(original), `${original}.thumb.webp`);
  assert.equal(thumbnailPathFor(original).split("/")[0], "owner-1");
  assert.deepEqual(thumbnailPathsFor([original, `${original}.thumb.webp`]), [`${original}.thumb.webp`]);
});

test("display copies sit beside the original and are removed with it, never as originals", () => {
  const original = "owner-1/pet-1/pet-first/entry-1/asset-1.jpg";
  assert.equal(displayPathFor(original), `${original}.display.webp`);
  assert.deepEqual(derivedPathsFor([original, `${original}.thumb.webp`, `${original}.display.webp`]), [
    `${original}.thumb.webp`,
    `${original}.display.webp`,
  ]);
  assert.equal(canHaveThumbnail("image/webp", `${original}.display.webp`), false);
});

test("only still images get a thumbnail; videos and thumbnails themselves do not", () => {
  assert.equal(canHaveThumbnail("image/jpeg", "a/b.jpg"), true);
  assert.equal(canHaveThumbnail("image/png", "a/b.png"), true);
  assert.equal(canHaveThumbnail("video/mp4", "a/b.mp4"), false);
  assert.equal(canHaveThumbnail("image/webp", "a/b.jpg.thumb.webp"), false);
});

test("signing makes one request per bucket chunk, not one per object", async () => {
  const calls: { bucket: string; count: number }[] = [];
  const refs = [
    ...Array.from({ length: 1200 }, (_, index) => ({ bucket: "photos", path: `u/p/${index}.jpg` })),
    { bucket: "videos", path: "u/p/clip.mp4" },
    { bucket: "photos", path: "u/p/0.jpg" },
  ];
  const signed = await signStorageRefs(refs, async (bucket, paths) => {
    calls.push({ bucket, count: paths.length });
    return new Map(paths.map((path) => [path, `https://signed/${bucket}/${path}`]));
  });
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.filter((call) => call.bucket === "photos").map((call) => call.count).sort((a, b) => a - b), [200, 500, 500]);
  assert.equal(signed.size, 1201);
  assert.equal(signed.get(storageKey("videos", "u/p/clip.mp4")), "https://signed/videos/u/p/clip.mp4");
});

test("a failed bucket request leaves only that bucket unsigned", async () => {
  const signed = await signStorageRefs(
    [{ bucket: "photos", path: "a.jpg" }, { bucket: "videos", path: "b.mp4" }],
    async (bucket, paths) => {
      if (bucket === "videos") throw new Error("storage offline");
      return new Map(paths.map((path) => [path, `https://signed/${path}`]));
    },
  );
  assert.equal(signed.get(storageKey("photos", "a.jpg")), "https://signed/a.jpg");
  assert.equal(signed.get(storageKey("videos", "b.mp4")), null);
});

test("display assets keep the original URL, add a thumbnail when present, and report missing ones", () => {
  const assets = [photo("a", "u/p/a.jpg"), photo("b", "u/p/b.jpg"), photo("c", "u/p/c.jpg"), photo("v", "u/p/v.mp4", "video/mp4")];
  // Each photo: original + thumbnail; the video: original + its still frame.
  assert.equal(displayRefsFor(assets).length, 8);
  const signed = new Map<string, string | null>([
    [storageKey("life-archive-photos", "u/p/a.jpg"), "https://signed/a"],
    [storageKey("life-archive-photos", "u/p/a.jpg.thumb.webp"), "https://signed/a-thumb"],
    [storageKey("life-archive-photos", "u/p/b.jpg"), "https://signed/b"],
    [storageKey("life-archive-photos", "u/p/b.jpg.thumb.webp"), null],
    [storageKey("life-archive-photos", "u/p/c.jpg"), null],
    [storageKey("life-archive-photos", "u/p/v.mp4"), "https://signed/v"],
  ]);
  const result = toDisplayAssets(assets, signed);
  assert.equal(result.failedCount, 1);
  assert.deepEqual(result.assets.map((asset) => [asset.assetId, asset.url, asset.thumbUrl]), [
    ["a", "https://signed/a", "https://signed/a-thumb"],
    ["b", "https://signed/b", undefined],
    ["v", "https://signed/v", undefined],
  ]);
  assert.deepEqual(result.missingThumbnails, [{ bucket: "life-archive-photos", path: "u/p/b.jpg" }]);
  assert.equal(JSON.stringify(result.assets).includes("u/p/"), false, "storage paths never reach the client");
});

test("memory scopes default to the full archive and only accept known values", () => {
  assert.equal(parseMemoryScope(null), "all");
  assert.equal(parseMemoryScope("summary"), "summary");
  assert.equal(parseMemoryScope("photo"), "photo");
  assert.equal(parseMemoryScope("video"), "video");
  assert.equal(parseMemoryScope("meta"), "meta");
  assert.equal(parseMemoryScope("../all"), "all");
});

test("a folder scope keeps only its own kind of media", () => {
  const assets = [photo("a", "u/a.jpg"), photo("v", "u/v.mp4", "video/mp4"), photo("t", "u/t.txt", "text/plain")];
  assert.deepEqual(assetsForScope(assets, "photo").map((asset) => asset.asset_id), ["a"]);
  assert.deepEqual(assetsForScope(assets, "video").map((asset) => asset.asset_id), ["v"]);
  assert.equal(assetsForScope(assets, "all").length, 3);
});

test("the folder summary counts each file and picks the newest photo as cover", () => {
  const items = [
    { assets: [] },
    { assets: [photo("v1", "u/v1.mp4", "video/mp4")] },
    { assets: [photo("p1", "u/p1.jpg"), photo("p2", "u/p2.png", "image/png")] },
    { assets: [photo("p3", "u/p3.jpg")] },
  ];
  const { summary, cover } = summarizeMemoryMedia(items);
  assert.deepEqual(summary, { photoCount: 3, videoCount: 1 });
  assert.equal(cover?.asset_id, "p1");
  assert.equal(summarizeMemoryMedia([]).cover, null);
});

test("large display copies are signed and returned only when asked for, with missing ones reported", () => {
  const assets = [photo("a", "u/p/a.jpg"), photo("v", "u/p/v.mp4", "video/mp4")];
  assert.equal(displayRefsFor(assets).length, 4);
  assert.deepEqual(displayRefsFor(assets, { large: true }).map((ref) => ref.path), ["u/p/a.jpg", "u/p/a.jpg.thumb.webp", "u/p/a.jpg.display.webp", "u/p/v.mp4", "u/p/v.mp4.poster.webp"]);
  const signed = new Map<string, string | null>([
    [storageKey("life-archive-photos", "u/p/a.jpg"), "https://signed/a"],
    [storageKey("life-archive-photos", "u/p/a.jpg.thumb.webp"), "https://signed/a-thumb"],
    [storageKey("life-archive-photos", "u/p/a.jpg.display.webp"), null],
    [storageKey("life-archive-photos", "u/p/v.mp4"), "https://signed/v"],
  ]);
  assert.equal(toDisplayAssets(assets, signed).assets[0].displayUrl, undefined);
  assert.deepEqual(toDisplayAssets(assets, signed).missingDisplays, []);
  const large = toDisplayAssets(assets, signed, { large: true });
  assert.equal(large.assets[0].displayUrl, undefined, "a missing display copy falls back to the original url");
  assert.equal(large.assets[0].url, "https://signed/a");
  assert.deepEqual(large.missingDisplays, [{ bucket: "life-archive-photos", path: "u/p/a.jpg" }]);
  signed.set(storageKey("life-archive-photos", "u/p/a.jpg.display.webp"), "https://signed/a-display");
  assert.equal(toDisplayAssets(assets, signed, { large: true }).assets[0].displayUrl, "https://signed/a-display");
  assert.equal(wantsLargeDisplay("large"), true);
  assert.equal(wantsLargeDisplay("original"), false);
  assert.equal(wantsLargeDisplay(null), false);
});

test("missing copies of one original are made from a single read", () => {
  const a = { bucket: "life-archive-photos", path: "u/p/a.jpg" };
  const b = { bucket: "life-archive-photos", path: "u/p/b.jpg" };
  assert.deepEqual(missingDerivedItems({ thumb: [a, b], display: [a] }), [
    { ref: a, kinds: ["thumb", "display"] },
    { ref: b, kinds: ["thumb"] },
  ]);
});

test("a video's still frame is looked up in the photo bucket under the video's own path", () => {
  const video = { ...photo("v", "owner-1/pet-1/pet-first/e/v.mp4", "video/mp4"), storage_bucket: "life-archive-videos" };
  const refs = displayRefsFor([video]);
  assert.deepEqual(refs, [
    { bucket: "life-archive-videos", path: "owner-1/pet-1/pet-first/e/v.mp4" },
    { bucket: "life-archive-photos", path: "owner-1/pet-1/pet-first/e/v.mp4.poster.webp" },
  ]);
  assert.equal(posterPathFor(video.storage_path).split("/")[0], "owner-1", "the frame stays in the owner's folder");
  const withoutPoster = toDisplayAssets([video], new Map([[storageKey("life-archive-videos", video.storage_path), "https://signed/v"]]));
  assert.equal(withoutPoster.assets[0].posterUrl, undefined);
  assert.deepEqual(withoutPoster.missingThumbnails, [], "videos are never sent for image backfill");
  const withPoster = toDisplayAssets([video], new Map([
    [storageKey("life-archive-videos", video.storage_path), "https://signed/v"],
    [storageKey("life-archive-photos", posterPathFor(video.storage_path)), "https://signed/v-poster"],
  ]));
  assert.equal(withPoster.assets[0].posterUrl, "https://signed/v-poster");
  assert.equal(withPoster.assets[0].url, "https://signed/v", "playback still uses the original video");
  assert.equal(canHaveThumbnail("image/webp", posterPathFor(video.storage_path)), false);
});
