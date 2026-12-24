import { safeInternalPath } from "./auth-redirect.ts";
import type { ServerSearchParams } from "./search-params.ts";

/**
 * Where an app back arrow or Cancel returns to.
 *
 * `back` carries an internal path (the screen the user came from). It is a
 * different parameter from:
 * - `returnTo` / `continueTo`: where sign-in or pet creation continues;
 * - `from` on /life-archive: a fixed marker ("letter" | "choose");
 * - `source=collar`: marks a gallery opened from the Collar (see COLLAR_SOURCE_PARAM).
 */
export const BACK_PARAM = "back";

/** Nested `back` values kept inside one `back`: the screen before, and the one before that. */
const MAX_BACK_DEPTH = 3;
const MAX_BACK_LENGTH = 800;
const INTERNAL_ORIGIN = "https://soul-trace.invalid";

/** Auth loops, APIs and one-shot pages a back arrow must never reopen. */
function isBlockedBackPath(pathname: string): boolean {
  return (
    pathname === "/auth" ||
    pathname.startsWith("/auth/") ||
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/try/save" ||
    pathname === "/family/join"
  );
}

function parseInternal(value: string): URL | null {
  const path = safeInternalPath(value, "");
  if (!path) return null;
  try {
    const url = new URL(path, INTERNAL_ORIGIN);
    return url.origin === INTERNAL_ORIGIN ? url : null;
  } catch {
    return null;
  }
}

function pathOf(url: URL): string {
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The screen a path opens, ignoring its own back value and hash. Query order does not matter. */
export function backRouteKey(value: string): string | null {
  const url = parseInternal(value);
  if (!url) return null;
  const params = [...url.searchParams.entries()]
    .filter(([key]) => key !== BACK_PARAM)
    .sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  const query = new URLSearchParams(params).toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
}

function singleValue(value: string | string[] | null | undefined): string | null {
  if (Array.isArray(value)) return value.length === 1 ? value[0] ?? null : null;
  return typeof value === "string" ? value : null;
}

/** A query value given exactly once, else null (for carrying `back` through a redirect). */
export const singleParam = singleValue;

/**
 * A back value that is safe to follow, or null.
 * Keeps up to MAX_BACK_DEPTH nested screens so a chain (A → B → C) can unwind,
 * and cuts the chain where a screen repeats, so ping-pong never grows the address.
 */
export function safeBackPath(value: string | string[] | null | undefined, depth = 1): string | null {
  const raw = singleValue(value)?.trim();
  if (!raw) return null;
  const url = parseInternal(raw);
  if (!url || isBlockedBackPath(url.pathname)) return null;

  const nested = url.searchParams.get(BACK_PARAM);
  url.searchParams.delete(BACK_PARAM);
  if (nested && depth < MAX_BACK_DEPTH) {
    const inner = safeBackPath(nested, depth + 1);
    const innerKey = inner ? backRouteKey(inner) : null;
    if (inner && innerKey !== backRouteKey(pathOf(url))) url.searchParams.set(BACK_PARAM, inner);
  }

  let result = pathOf(url);
  while (result.length > MAX_BACK_LENGTH) {
    // Too long: drop the oldest screens first, then give up.
    const trimmed = new URL(result, INTERNAL_ORIGIN);
    if (!trimmed.searchParams.has(BACK_PARAM)) return null;
    trimmed.searchParams.delete(BACK_PARAM);
    result = pathOf(trimmed);
  }
  return result;
}

/** The first link in a back chain whose screen equals `key`, or null. */
function chainEntryFor(back: string, key: string): string | null {
  let current: string | null = back;
  while (current) {
    if (backRouteKey(current) === key) return current;
    current = new URL(current, INTERNAL_ORIGIN).searchParams.get(BACK_PARAM);
  }
  return null;
}

/**
 * `href` with `back` set to the screen the user is on now (`here`).
 * - An unsafe or empty `here` removes `back`, so the target uses its fallback.
 * - A link to the screen the user is already on carries no `back`.
 * - A link to a screen already in the chain reuses that screen's own `back`
 *   (A → B → A becomes plain A), so repeated round trips never nest.
 */
export function withBack(href: string, here: string | null | undefined): string {
  const target = parseInternal(href);
  if (!target) return href;
  target.searchParams.delete(BACK_PARAM);
  const targetKey = backRouteKey(pathOf(target));
  const back = safeBackPath(here ?? null);

  if (back && targetKey) {
    const repeat = chainEntryFor(back, targetKey);
    if (repeat) {
      const earlier = new URL(repeat, INTERNAL_ORIGIN).searchParams.get(BACK_PARAM);
      if (earlier) target.searchParams.set(BACK_PARAM, earlier);
    } else {
      target.searchParams.set(BACK_PARAM, back);
    }
  }
  return pathOf(target);
}

type BackSource = ServerSearchParams | URLSearchParams | string | null | undefined;

function backValue(source: BackSource): string | string[] | null | undefined {
  if (source == null) return null;
  if (typeof source === "string") {
    const query = source.startsWith("?") ? source.slice(1) : source;
    const values = new URLSearchParams(query).getAll(BACK_PARAM);
    return values.length ? values : null;
  }
  if (source instanceof URLSearchParams) {
    const values = source.getAll(BACK_PARAM);
    return values.length ? values : null;
  }
  return source[BACK_PARAM];
}

/**
 * Where this screen's back arrow or Cancel goes: the safe `back` value, or the
 * screen's own `fallback` (used for direct links, new tabs and unsafe values).
 * `current` is this screen's path: a `back` that names it is ignored, so back never
 * reopens the same screen.
 */
export function backHrefFrom(source: BackSource, fallback: string, current?: string | null): string {
  const back = safeBackPath(backValue(source));
  if (!back) return fallback;
  if (current && backRouteKey(back) === backRouteKey(current)) {
    const earlier = new URL(back, INTERNAL_ORIGIN).searchParams.get(BACK_PARAM);
    return earlier ?? fallback;
  }
  return back;
}

/**
 * How a back arrow should move so that history is not duplicated:
 * - "history": the previous in-app entry is the back target, so step back in history;
 * - "replace": go to the target by replacing this entry (no new entry is added).
 * `previousInAppPath` is the in-app path shown before this one in this tab, if known.
 */
export function backNavigationMode(target: string, previousInAppPath: string | null | undefined): "history" | "replace" {
  if (!previousInAppPath) return "replace";
  const targetKey = backRouteKey(target);
  return targetKey !== null && targetKey === backRouteKey(previousInAppPath) ? "history" : "replace";
}

/* ------------------------------------------------------------------ */
/* Photo viewer                                                        */
/* ------------------------------------------------------------------ */

/** The photo open in the gallery's viewer, kept in the address so history can close and reopen it. */
export const VIEWER_PHOTO_PARAM = "photo";

/**
 * The same gallery address with the viewer showing `assetId`, or closed (null).
 * Accepts a full URL or an in-app path; returns an in-app path. Everything else in
 * the address (pet, folder, `back`, the Collar marker) is kept.
 */
export function viewerPhotoHref(current: string, assetId: string | null): string {
  const url = new URL(current, INTERNAL_ORIGIN);
  if (assetId) url.searchParams.set(VIEWER_PHOTO_PARAM, assetId);
  else url.searchParams.delete(VIEWER_PHOTO_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
}

/* ------------------------------------------------------------------ */
/* Collar gallery source marker                                        */
/* ------------------------------------------------------------------ */

/**
 * Marks a gallery opened from the Collar's "choose from archive".
 * Only a marker: it never holds a path. The way back to the Collar uses `back`.
 */
export const COLLAR_SOURCE_PARAM = "source";
export const COLLAR_SOURCE_VALUE = "collar";

export function isCollarGallerySource(source: ServerSearchParams | URLSearchParams | null | undefined): boolean {
  if (!source) return false;
  const value = source instanceof URLSearchParams
    ? (source.getAll(COLLAR_SOURCE_PARAM).length === 1 ? source.get(COLLAR_SOURCE_PARAM) : null)
    : singleValue(source[COLLAR_SOURCE_PARAM]);
  return value === COLLAR_SOURCE_VALUE;
}

/** The Collar Face screen for a pet, optionally with a chosen archive photo. */
export function collarFaceHref(petId: string, photo?: { entryId: string; assetId: string } | null): string {
  const query = new URLSearchParams({ pet: petId });
  if (photo) {
    query.set("entry", photo.entryId);
    query.set("asset", photo.assetId);
  }
  return `/my/collar/face?${query.toString()}`;
}

/**
 * The photo folder opened from the Collar: marked with `source=collar`, and with
 * `back` pointing at the Collar screen it was opened from (`collarPath`).
 */
export function collarGalleryHref(petId: string, collarPath: string): string {
  const query = new URLSearchParams({ pet: petId, view: "months", category: "photo", branch: "living" });
  query.set(COLLAR_SOURCE_PARAM, COLLAR_SOURCE_VALUE);
  return withBack(`/memories?${query.toString()}`, collarPath);
}

/**
 * Where "Use on Collar" in the photo viewer goes, and how.
 * From a Collar gallery: back to the Collar screen it came from (the `back` value
 * when it is a Collar Face path), replacing the gallery entry so back does not bounce.
 * From the normal gallery: a new Face page, pushed, with `back` to the gallery.
 */
export function collarUseHref(
  petId: string,
  photo: { entryId: string; assetId: string },
  gallery: { params: ServerSearchParams | URLSearchParams | null | undefined; here: string },
): { href: string; mode: "push" | "replace" } {
  const face = collarFaceHref(petId, photo);
  if (isCollarGallerySource(gallery.params)) {
    const back = backHrefFrom(
      gallery.params instanceof URLSearchParams ? gallery.params : (gallery.params ?? null),
      "",
    );
    const backUrl = back ? new URL(back, INTERNAL_ORIGIN) : null;
    const collarBack = backUrl && backUrl.pathname === "/my/collar/face" && backUrl.searchParams.get("pet") === petId
      ? backUrl.searchParams.get(BACK_PARAM)
      : null;
    const href = collarBack ? withBack(face, collarBack) : face;
    return { href, mode: "replace" };
  }
  return { href: withBack(face, gallery.here), mode: "push" };
}

/** Use a saved Polaroid on a Collar without treating its synthetic archive asset ID as a timeline UUID. */
export function collarPolaroidUseHref(
  petId: string,
  resultId: string,
  gallery: { params: ServerSearchParams | URLSearchParams | null | undefined; here: string },
): { href: string; mode: "push" | "replace" } {
  const query = new URLSearchParams({ pet: petId, polaroid: resultId });
  const face = `/my/collar/face?${query.toString()}`;
  if (isCollarGallerySource(gallery.params)) {
    const back = backHrefFrom(gallery.params instanceof URLSearchParams ? gallery.params : (gallery.params ?? null), "");
    const backUrl = back ? new URL(back, INTERNAL_ORIGIN) : null;
    const collarBack = backUrl && backUrl.pathname === "/my/collar/face" && backUrl.searchParams.get("pet") === petId
      ? backUrl.searchParams.get(BACK_PARAM)
      : null;
    return { href: collarBack ? withBack(face, collarBack) : face, mode: "replace" };
  }
  return { href: withBack(face, gallery.here), mode: "push" };
}

/**
 * Where a screen that finishes (a saved form) returns to: `screen`. When this
 * screen was opened from `screen` (its `back` names it), that address is used with
 * its own way back, so history can step back to it; otherwise `screen` opens with
 * this screen's way back. The finished screen itself is never kept as a way back.
 */
export function returnToScreenHref(screen: string, back: string | string[] | null | undefined): string {
  const origin = safeBackPath(back ?? null);
  if (!origin) return screen;
  if (backRouteKey(origin) === backRouteKey(screen)) return origin;
  return withBack(screen, origin);
}
