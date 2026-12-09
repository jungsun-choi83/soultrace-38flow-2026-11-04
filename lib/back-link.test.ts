import assert from "node:assert/strict";
import test from "node:test";

import {
  BACK_PARAM,
  COLLAR_SOURCE_PARAM,
  backHrefFrom,
  backNavigationMode,
  backRouteKey,
  collarFaceHref,
  collarGalleryHref,
  collarUseHref,
  isCollarGallerySource,
  safeBackPath,
  withBack,
} from "./back-link.ts";

const PET = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function backOf(href: string): string | null {
  return new URL(href, "https://x.invalid").searchParams.get(BACK_PARAM);
}

test("back accepts only internal app paths", () => {
  assert.equal(safeBackPath(`/memories?pet=${PET}&view=months`), `/memories?pet=${PET}&view=months`);
  assert.equal(safeBackPath("https://evil.example/x"), null);
  assert.equal(safeBackPath("//evil.example/x"), null);
  assert.equal(safeBackPath("/\\evil.example"), null);
  assert.equal(safeBackPath("javascript:alert(1)"), null);
  assert.equal(safeBackPath(""), null);
  assert.equal(safeBackPath(undefined), null);
  assert.equal(safeBackPath(["/a", "/b"]), null, "two back values are ambiguous");
  assert.equal(safeBackPath(["/settings"]), "/settings");
});

test("back never reopens sign-in, APIs or one-shot pages", () => {
  for (const blocked of ["/auth", "/auth?returnTo=/x", "/auth/update-password", "/api/my/pets", "/try/save", "/family/join?token=abc"]) {
    assert.equal(safeBackPath(blocked), null, blocked);
  }
});

test("a chain of screens unwinds, but never grows past three screens", () => {
  const a = `/dashboard/living?pet=${PET}`;
  const b = withBack(`/my/pets?pet=${PET}`, a);
  const c = withBack(`/settings?pet=${PET}`, b);
  const d = withBack(`/family?pet=${PET}`, c);
  assert.equal(backHrefFrom(new URL(d, "https://x.invalid").searchParams, "/fallback"), c);
  assert.equal(backHrefFrom(new URL(c, "https://x.invalid").searchParams, "/fallback"), b);
  assert.equal(backHrefFrom(new URL(b, "https://x.invalid").searchParams, "/fallback"), a);
  const e = withBack(`/family/invite?pet=${PET}`, d);
  // e → d → c → b; the oldest screen (a) is dropped.
  const chain: string[] = [];
  let step: string | null = backOf(e);
  while (step) {
    chain.push(new URL(step, "https://x.invalid").pathname);
    step = backOf(step);
  }
  assert.deepEqual(chain, ["/family", "/settings", "/my/pets"]);
});

test("going to a screen already in the chain reuses its own back (no ping-pong growth)", () => {
  const home = `/dashboard/living?pet=${PET}`;
  const roster = withBack(`/my/pets?pet=${PET}`, home);
  const settings = withBack(`/settings?pet=${PET}`, roster);
  const rosterAgain = withBack(`/my/pets?pet=${PET}`, settings);
  assert.equal(rosterAgain, roster);
  let current = roster;
  for (let i = 0; i < 20; i += 1) {
    current = withBack(`/my/pets?pet=${PET}`, withBack(`/settings?pet=${PET}`, current));
  }
  assert.equal(current, roster);
});

test("a link to the same screen carries no back", () => {
  assert.equal(withBack(`/settings?pet=${PET}`, `/settings?pet=${PET}`), `/settings?pet=${PET}`);
});

test("an unsafe here removes back so the target uses its fallback", () => {
  assert.equal(withBack(`/settings?pet=${PET}&back=%2Fold`, "https://evil.example"), `/settings?pet=${PET}`);
  assert.equal(withBack(`/settings?pet=${PET}`, null), `/settings?pet=${PET}`);
});

test("backHrefFrom: server params, URLSearchParams and query strings", () => {
  const back = `/memories?pet=${PET}&view=months`;
  assert.equal(backHrefFrom({ back }, "/f"), back);
  assert.equal(backHrefFrom(new URLSearchParams({ back }), "/f"), back);
  assert.equal(backHrefFrom(`?back=${encodeURIComponent(back)}`, "/f"), back);
  assert.equal(backHrefFrom({}, "/f"), "/f");
  assert.equal(backHrefFrom({ back: "https://evil.example" }, "/f"), "/f");
  assert.equal(backHrefFrom(null, "/f"), "/f");
});

test("backHrefFrom never returns the screen it is on", () => {
  const settings = `/settings?pet=${PET}`;
  assert.equal(backHrefFrom({ back: settings }, "/f", settings), "/f");
  const roster = `/my/pets?pet=${PET}`;
  assert.equal(backHrefFrom({ back: withBack(settings, roster) }, "/f", settings), roster);
});

test("route keys ignore query order, hash and back", () => {
  assert.equal(backRouteKey(`/m?b=2&a=1#x`), backRouteKey(`/m?a=1&b=2&back=%2Fz`));
  assert.notEqual(backRouteKey(`/m?pet=${PET}`), backRouteKey(`/m?pet=${OTHER}`));
});

test("back steps through history only when the previous entry is the target", () => {
  const roster = `/my/pets?pet=${PET}`;
  assert.equal(backNavigationMode(roster, roster), "history");
  assert.equal(backNavigationMode(roster, `/dashboard/living?pet=${PET}`), "replace");
  assert.equal(backNavigationMode(roster, null), "replace", "direct link or new tab");
});

test("the Collar gallery marker is separate from the return path", () => {
  const face = collarFaceHref(PET);
  const gallery = collarGalleryHref(PET, face);
  const params = new URL(gallery, "https://x.invalid").searchParams;
  assert.equal(params.get(COLLAR_SOURCE_PARAM), "collar");
  assert.equal(params.get(BACK_PARAM), face);
  assert.equal(params.get("category"), "photo");
  assert.equal(params.get("pet"), PET);
  assert.ok(isCollarGallerySource(params));
  assert.ok(isCollarGallerySource({ source: "collar" }));
  assert.ok(!isCollarGallerySource({ source: "/my/collar/face" }), "a path is never a marker");
  assert.ok(!isCollarGallerySource({ back: face }), "a return path alone is not the marker");
  assert.ok(!isCollarGallerySource({ source: ["collar", "collar"] }));
  assert.ok(!isCollarGallerySource(null));
});

test("Use on Collar from a Collar gallery returns to the Collar, replacing the gallery entry", () => {
  const hub = `/my/device?pet=${PET}`;
  const face = withBack(collarFaceHref(PET), hub);
  const gallery = collarGalleryHref(PET, face);
  const params = new URL(gallery, "https://x.invalid").searchParams;
  const result = collarUseHref(PET, { entryId: "e1", assetId: "a1" }, { params, here: gallery });
  assert.equal(result.mode, "replace");
  const url = new URL(result.href, "https://x.invalid");
  assert.equal(url.pathname, "/my/collar/face");
  assert.equal(url.searchParams.get("asset"), "a1");
  assert.equal(url.searchParams.get("entry"), "e1");
  assert.equal(url.searchParams.get(BACK_PARAM), hub, "the Face page keeps its own way back to the hub");
  assert.ok(!url.searchParams.has(COLLAR_SOURCE_PARAM));
});

test("Use on Collar stays available from the normal gallery and comes back to it", () => {
  const gallery = `/memories?pet=${PET}&view=months&category=photo`;
  const result = collarUseHref(PET, { entryId: "e1", assetId: "a1" }, { params: new URLSearchParams(gallery.split("?")[1]), here: gallery });
  assert.equal(result.mode, "push");
  assert.equal(backOf(result.href), gallery);
});

test("a Collar gallery whose back names another pet's Collar does not return there", () => {
  const otherFace = collarFaceHref(OTHER);
  const gallery = collarGalleryHref(PET, otherFace);
  const params = new URL(gallery, "https://x.invalid").searchParams;
  const result = collarUseHref(PET, { entryId: "e1", assetId: "a1" }, { params, here: gallery });
  const url = new URL(result.href, "https://x.invalid");
  assert.equal(url.searchParams.get("pet"), PET);
  assert.equal(url.searchParams.get(BACK_PARAM), null);
});
