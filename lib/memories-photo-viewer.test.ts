import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const archive = readFileSync("components/memories-archive.tsx", "utf8");

test("Memories thumbnails keep their optimized source and open the full-size asset only in the viewer", () => {
  assert.match(archive, /src=\{hit\.thumbUrl \?\? hit\.url\}[^>]*loading="lazy"/);
  assert.match(archive, /onOpen=\{openViewer\}/);
  assert.match(archive, /src=\{selected\.url\}/);
  assert.match(archive, /object-contain/);
  assert.match(archive, /role="dialog"\s+aria-modal="true"/);
  // Closing is a history step now (the open photo is in the address).
  assert.match(archive, /function closeViewer\(\)/);
  assert.match(archive, /preventScroll: true/);
});

test("photo actions use existing pet-scoped routes and Collar stays owner-only for living pets", () => {
  assert.match(archive, /const canEdit = access === "owner" && pet\?\.access !== "family"/);
  assert.match(archive, /polaroidHrefFromArchive\(pet\.petId, selected\.item\.entryId, selected\.assetId\)/);
  assert.match(archive, /letterHrefForPet\(pet\.lifeStatus, pet\.petId\)/);
  assert.match(archive, /beamSceneHref\(pet\.petId, selected\.item\.entryId, selected\.assetId\)/);
  assert.match(archive, /if \(pet\.lifeStatus === "living" && selected\.item\.origin !== "polaroid" && isUuid\(selected\.item\.entryId\) && isUuid\(selected\.assetId\)\)/);
  // The Face page (pet, entry, asset) comes from the shared Collar helper.
  assert.match(archive, /collarUseHref\(pet\.petId, \{ entryId: selected\.item\.entryId, assetId: selected\.assetId \}, \{ params: searchParams, here \}\)/);
});
