import { preload } from "react-dom";

/*
 * Latin files that most screens need at once, fetched early the way next/font did.
 * Korean files are not preloaded: the browser picks the few slices a page uses.
 */
const SITE_FONTS = [
  new URL("./google/Marcellus/latin.woff2", import.meta.url),
  new URL("./google/Playfair_Display/latin.woff2", import.meta.url),
  new URL("./google/Cormorant_Garamond/latin.woff2", import.meta.url),
  new URL("./google/Inter/latin.woff2", import.meta.url),
  new URL("./google/Courier_Prime/latin-400.woff2", import.meta.url),
  new URL("./google/Courier_Prime/latin-700.woff2", import.meta.url),
];

const LETTER_FONTS = [
  new URL("./google/Caveat/latin.woff2", import.meta.url),
  new URL("./google/Allura/latin.woff2", import.meta.url),
  new URL("./google/Gowun_Dodum/latin.woff2", import.meta.url),
];

function preloadAll(fonts: URL[]) {
  for (const font of fonts) preload(font.href, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
}

export function preloadSiteFonts() {
  preloadAll(SITE_FONTS);
}

export function preloadLetterFonts() {
  preloadAll(LETTER_FONTS);
}
