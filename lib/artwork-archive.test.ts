import assert from "node:assert/strict";
import test from "node:test";
import { archiveItems, resolveArtwork } from "./artwork-archive.ts";
import { artworkHref, memoryDetailHref } from "./memory-library.ts";
import { myPolaroidImageUrl, type SavedSeasonalPolaroid } from "./my-polaroids-client.ts";

const photo: SavedSeasonalPolaroid = {
  petId: "maple", petName: "Maple", resultId: "one", createdAt: "2026-12-02",
  species: "dog", themeId: "felt", occasionId: null, status: "living", costumeId: "",
  source: "seasonal", presentation: "composition-v1",
};
const letter = { petId: "maple", submissionId: "one", content: "Dear Maple", title: null, createdAt: "2026-12-03" };

test("one chronological card per creation, exact pet association and completed letters only", () => {
  const entries = archiveItems("maple", [letter, letter, { ...letter, petId: "other", submissionId: "two" },
    { ...letter, content: " ", submissionId: "draft" }], [photo, photo,
    { ...photo, petId: null, resultId: "missing" }, { ...photo, petId: "other", resultId: "other" }]);
  assert.deepEqual(entries.map(entry => entry.key), ["letter:one", "seasonal:one"]);
  assert.equal(resolveArtwork(entries, "one"), photo);
  assert.equal(resolveArtwork(entries, "other"), null);
});

test("trial and seasonal IDs cannot shadow each other or resolve ambiguous old links", () => {
  const trial = { ...photo, source: "free-trial" as const, presentation: undefined };
  const entries = archiveItems("maple", [], [photo, trial]);
  assert.equal(resolveArtwork(entries, "one"), null);
  assert.equal(resolveArtwork(entries, "free-trial:one"), trial);
  assert.equal(resolveArtwork(entries, "seasonal:one"), photo);
  assert.equal(myPolaroidImageUrl("one", trial.source), "/api/try/results/one");
  assert.equal(myPolaroidImageUrl("one", photo.source), "/api/account-result/seasonal-polaroid?resultId=one");
  assert.equal(memoryDetailHref("maple", "polaroid:free-trial:one"), artworkHref("maple", "free-trial:one"));
  assert.equal(memoryDetailHref("maple", "polaroid:one"), artworkHref("maple", "one"));
  assert.equal(memoryDetailHref("maple", "memory"), "/my/pets/maple/memories/memory");
});
