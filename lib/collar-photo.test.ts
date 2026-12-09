import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { COLLAR_PHOTO_MAX_BYTES, validateCollarPhotoFile } from "./collar-photo.ts";

test("Collar upload accepts supported photos under 10 MB", () => {
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    assert.equal(validateCollarPhotoFile({ name: "pet.photo", size: 100, type }), null);
  }
  assert.equal(validateCollarPhotoFile({ name: "phone.webp", size: COLLAR_PHOTO_MAX_BYTES, type: "" }), null);
});

test("Collar upload rejects empty, oversized, and unsupported files", () => {
  assert.equal(validateCollarPhotoFile({ name: "empty.png", size: 0, type: "image/png" }), "empty");
  assert.equal(validateCollarPhotoFile({ name: "large.jpg", size: COLLAR_PHOTO_MAX_BYTES + 1, type: "image/jpeg" }), "size");
  assert.equal(validateCollarPhotoFile({ name: "clip.gif", size: 10, type: "image/gif" }), "type");
  assert.equal(validateCollarPhotoFile({ name: "photo.heic", size: 10, type: "" }), "type");
});

test("phone photos stay in a pet-scoped session and use the existing photo-mode screen", () => {
  const provider = readFileSync("components/collar/collar-provider.tsx", "utf8");
  const studio = readFileSync("components/collar-studio.tsx", "utf8");
  // Kept per account and pet (collar-session-store), no longer per pet only.
  assert.match(provider, /const storage = browserSessionStorage\(\);[\s\S]*saveCollarPhoto\(scope, value, storage\)/);
  assert.match(provider, /loadCollarPhoto\(scope, storage\)/);
  assert.match(provider, /loadCollarArchivePhoto\(scope, storage\)/);
  assert.match(provider, /saveCollarArchivePhoto\(scope, value, browserSessionStorage\(\)\)/);
  assert.doesNotMatch(provider, /soultrace\.collar\.photo\.v1/);
  assert.match(studio, /type="file"[\s\S]*accept=\{COLLAR_PHOTO_ACCEPT\}/);
  assert.match(studio, /Upload from phone/);
  assert.match(studio, /Choose a photo from the archive/);
  assert.match(studio, /collar\.edit\(\{ type: "local_photo" \}\)/);
  assert.match(studio, /const storedArchivePhoto = collar\.archivePhoto[\s\S]*collar\.config\.assetId === collar\.archivePhoto\.assetId/);
  assert.match(studio, /collar\.setArchivePhoto\(archivePhoto\)/);
  assert.match(studio, /archivePhotoUrl=\{archivePhotoUrl\}[\s\S]*uploadedPhotoUrl=\{collar\.photoDataUrl\}[\s\S]*contactPreview/);
  assert.match(studio, /\(config\.face === "photo" \|\| contactPreview\) && photoUrl/);
  assert.match(studio, /const archivePhotoUrl = collar\.archivePhoto && petId && collar\.config\.assetId === collar\.archivePhoto\.assetId/);
  assert.doesNotMatch(studio, /soultrace-splash-background\.png/, "photo mode never falls back to the Goya illustration while a selected photo loads");
  assert.doesNotMatch(studio, /fetch\([^\n]*(?:collar|photos)|FormData/);
});
