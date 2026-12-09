import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  BACK_PARAM,
  backHrefFrom,
  backNavigationMode,
  backRouteKey,
  collarFaceHref,
  collarGalleryHref,
  collarUseHref,
  COLLAR_SOURCE_PARAM,
  VIEWER_PHOTO_PARAM,
  viewerPhotoHref,
  withBack,
} from "./back-link.ts";

const read = (path: string) => readFileSync(path, "utf8");
const PET = "11111111-1111-4111-8111-111111111111";
const ENTRY = "33333333-3333-4333-8333-333333333333";
const ASSET = "44444444-4444-4444-8444-444444444444";
const ASSET_2 = "55555555-5555-4555-8555-555555555555";
const HOME = `/dashboard/living?pet=${PET}`;
const params = (href: string) => new URL(href, "https://x.invalid").searchParams;
/** What a screen's back control resolves to when opened at `href`. */
const backOf = (href: string, fallback = "/fallback") => backHrefFrom(params(href), fallback, href);
/** Same screen, as the app compares them (parameter order aside), with the same way back. */
function assertSameScreen(actual: string, expected: string, message?: string) {
  assert.equal(backRouteKey(actual), backRouteKey(expected), message);
  const actualBack = params(actual).get(BACK_PARAM);
  const expectedBack = params(expected).get(BACK_PARAM);
  if (actualBack && expectedBack) assertSameScreen(actualBack, expectedBack, message);
  else assert.equal(actualBack, expectedBack, message);
}

// The normal Photos folder, opened from Home.
const GALLERY = withBack(`/memories?pet=${PET}&view=months&category=photo&branch=living`, HOME);
const VIEWER = viewerPhotoHref(GALLERY, ASSET);

test("the open photo is part of the gallery address; closing keeps everything else", () => {
  assert.equal(params(VIEWER).get(VIEWER_PHOTO_PARAM), ASSET);
  assert.equal(params(VIEWER).get(BACK_PARAM), HOME, "the gallery's own way back is kept");
  assert.equal(viewerPhotoHref(VIEWER, null), GALLERY);
  assert.equal(params(viewerPhotoHref(VIEWER, ASSET_2)).get(VIEWER_PHOTO_PARAM), ASSET_2, "moving between photos changes only the photo");
  assert.equal(viewerPhotoHref(`https://soul-trace.example${VIEWER}`, null), GALLERY, "a full browser URL becomes an in-app path");
  const collar = viewerPhotoHref(collarGalleryHref(PET, collarFaceHref(PET)), ASSET);
  assert.equal(params(viewerPhotoHref(collar, null)).get(COLLAR_SOURCE_PARAM), "collar", "the Collar marker survives the viewer");
});

test("browser back closes the viewer before leaving the gallery", () => {
  // Opening pushes VIEWER after GALLERY, so closing steps back to the gallery entry.
  assert.equal(backNavigationMode(viewerPhotoHref(VIEWER, null), GALLERY), "history");
  // A viewer reopened from a link (no gallery entry before it) closes in place.
  assert.equal(backNavigationMode(viewerPhotoHref(VIEWER, null), "/beam-scene?pet=x"), "replace");
});

test("returning from Polaroid, AI Letter or Beam reopens the photo viewer", () => {
  for (const feature of [
    `/polaroid?pet=${PET}&entry=${ENTRY}&asset=${ASSET}`,
    `/living?pet=${PET}`,
    `/beam-scene?pet=${PET}&entry=${ENTRY}&asset=${ASSET}`,
  ]) {
    const opened = withBack(feature, VIEWER);
    const back = backOf(opened);
    assert.equal(params(back).get(VIEWER_PHOTO_PARAM), ASSET, feature);
    assert.equal(backNavigationMode(back, VIEWER), "history", "with the viewer entry just before, back steps to it");
  }
});

test("from the normal gallery, Use on Collar opens Face, whose back returns to the viewer", () => {
  const use = collarUseHref(PET, { entryId: ENTRY, assetId: ASSET }, { params: params(VIEWER), here: VIEWER });
  assert.equal(use.mode, "push", "the normal gallery keeps its entry");
  assert.equal(new URL(use.href, "https://x.invalid").pathname, "/my/collar/face");
  assert.equal(params(use.href).get("asset"), ASSET);
  assertSameScreen(backOf(use.href), VIEWER);
});

test("Choose from archive → Use on Collar returns to the Collar Face with the photo, no loop", () => {
  const hub = `/my/device?pet=${PET}`;
  const face = withBack(collarFaceHref(PET), hub);
  const gallery = collarGalleryHref(PET, face);
  const viewer = viewerPhotoHref(gallery, ASSET);
  // Cancel (the gallery's back) returns to the same Face screen, unchanged.
  assert.equal(backOf(gallery), face);
  assert.equal(backOf(viewer), face, "cancel from an open photo also returns to that Face");
  const use = collarUseHref(PET, { entryId: ENTRY, assetId: ASSET }, { params: params(viewer), here: viewer });
  assert.equal(use.mode, "replace");
  assert.equal(params(use.href).get("asset"), ASSET);
  assert.equal(backOf(use.href), hub, "the new Face goes back to the hub, never to the gallery");
  // The gallery's back (the Face entry to return to) is what the viewer steps back to.
  assert.equal(backHrefFrom(params(viewer), use.href), face);
});

test("Face → Information → Send keep the way back to where the Collar was opened", () => {
  const faceFromViewer = collarUseHref(PET, { entryId: ENTRY, assetId: ASSET }, { params: params(VIEWER), here: VIEWER }).href;
  const info = withBack(`/my/collar/info?pet=${PET}`, faceFromViewer);
  const send = withBack(`/my/collar/send?pet=${PET}`, info);
  assert.equal(backRouteKey(backOf(send)), backRouteKey(info));
  // An address keeps at most three screens back (Info → Face → photo viewer); the
  // gallery's own way back to Home is the oldest and is dropped from Send's address.
  assert.equal(params(backOf(backOf(backOf(send)))).get(BACK_PARAM), null);
  // Opened from Info itself (one level less), the full way back is there.
  const infoBack = backOf(info);
  assert.equal(params(infoBack).get("asset"), ASSET, "back to Face keeps the selected photo");
  assert.equal(params(infoBack).get("entry"), ENTRY);
  assertSameScreen(backOf(infoBack), VIEWER, "and Face still returns to the photo viewer");
  // Walk the whole chain from Send, as the back arrows would.
  const fromSend = backOf(backOf(backOf(send)));
  assert.equal(params(fromSend).get(VIEWER_PHOTO_PARAM), ASSET);
  assert.ok(send.length < 1200, `address stays short (${send.length})`);
});

test("the step indicator chains forward and unwinds backward without a loop", () => {
  const face = withBack(`/my/collar/face?pet=${PET}`, HOME);
  const info = withBack(`/my/collar/info?pet=${PET}`, face);
  const send = withBack(`/my/collar/send?pet=${PET}`, info);
  // From Info, the "1 · Face" step reopens Face with Face's own way back (Home), not Info.
  assert.equal(params(withBack(`/my/collar/face?pet=${PET}`, info)).get(BACK_PARAM), HOME);
  // From Send, it never points back at Send or Info (no loop); Face's way back beyond
  // three screens is not in Send's address, so Face uses its own fallback (the hub).
  const faceFromSend = params(withBack(`/my/collar/face?pet=${PET}`, send)).get(BACK_PARAM);
  assert.ok(faceFromSend === null || faceFromSend === HOME, String(faceFromSend));
  // From Face, the "3 · Send" step comes back to Face.
  assert.equal(backRouteKey(backOf(withBack(`/my/collar/send?pet=${PET}`, face))), backRouteKey(face));
});

test("the gallery opens and closes the viewer through history and keeps its place", () => {
  const archive = read("components/memories-archive.tsx");
  assert.match(archive, /const viewerPhotoId = searchParams\.get\(VIEWER_PHOTO_PARAM\);/);
  assert.match(archive, /const selected: MediaHit \| null = viewerPhotoId \? visible\.find\(\(hit\) => hit\.assetId === viewerPhotoId\) \?\? null : null;/);
  assert.doesNotMatch(archive, /setSelected/, "selection follows the address only");
  assert.match(archive, /window\.history\.pushState\(null, "", viewerPhotoHref\(window\.location\.href, hit\.assetId\)\)/, "Next keeps its own state when given null");
  assert.match(archive, /backNavigationMode\(galleryHref, previousEntryPath\(\)\) === "history"\) window\.history\.back\(\)/);
  assert.match(archive, /else window\.history\.replaceState\(null, "", galleryHref\)/);
  assert.match(archive, /window\.history\.replaceState\(null, "", viewerPhotoHref\(window\.location\.href, visible\[next\]\.assetId\)\)/, "next and previous do not add entries");
  assert.match(archive, /data-asset-id=\{hit\.assetId\}/, "a reopened viewer returns to its own tile");
  assert.doesNotMatch(archive, /window\.history\.(push|replace)State\(window\.history\.state/);
});

test("Use on Collar from a Collar gallery steps back to that Collar screen and replaces it", () => {
  const archive = read("components/memories-archive.tsx");
  assert.match(archive, /collarReturn: use\.mode === "replace"/);
  assert.match(archive, /returnToEntryThenReplace\(collarScreen, href, \(next\) => router\.replace\(next\)\)/);
  const back = read("components/storybook/story-back.tsx");
  assert.match(back, /await navigation\.traverseTo\(entries\[i\]\.key\)\.finished;\s+replace\(replacement\);/);
  // The Collar action is still offered for eligible living pets in the normal gallery.
  assert.match(archive, /if \(pet\.lifeStatus === "living" && selected\.item\.origin !== "polaroid"/);
});

test("the photo folder's back follows `back` (Cancel to the Collar), else the month index", () => {
  assert.match(read("components/memories-archive.tsx"), /<BackFromUrlLink fallback=\{memoriesMonthHref\(petId, null, branch\)\} ariaLabel=\{copy\.back\}/);
});

test("the Collar opens this pet's Photos marked as its own and chains its steps", () => {
  const studio = read("components/collar-studio.tsx");
  assert.match(studio, /const archiveHref = petId \? collarGalleryHref\(petId, here\) : "\/memories";/);
  assert.match(studio, /nextHref=\{withBack\(infoHref, here\)\}/);
  assert.match(studio, /<InfoPanel t=\{t\} labels=\{labels\} nextHref=\{withBack\(sendHref, here\)\} \/>/);
  assert.match(studio, /href=\{withBack\(withPet\(PATHS\[value\], petId\), here\)\}/, "the step indicator keeps the way back too");
});
