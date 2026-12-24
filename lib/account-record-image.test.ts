import assert from "node:assert/strict";
import test from "node:test";
import { accountRecordLetterExcerpt, accountRecordsCanvasSize, buildAccountRecordStories } from "./account-record-image.ts";

test("story models keep each pet's real saved records and status in its own section", () => {
  const stories = buildAccountRecordStories({
    records: {
      pets: [
        { pet_id: "bibo", pet_name: "Bibo", life_status: "living", species: "Dog", birthday: "2020-01-02", adopted_on: "2020-02-03" },
        { pet_id: "loo", pet_name: "Loo", life_status: "memorial", species: "Cat", memorial_date: "2024-05-06" },
      ],
      timelineEntries: [
        { entry_id: "photo-entry", pet_id: "bibo", kind: "photo", title: "At the beach", story: "Running in the sand", happened_on: "2024-07-01" },
        { entry_id: "text-entry", pet_id: "bibo", kind: "text", title: "Sunny afternoon", story: "We rested by the window.", happened_on: "2024-06-01" },
        { entry_id: "loo-text", pet_id: "loo", kind: "text", title: "Soft purrs", story: "A favorite quiet evening.", happened_on: "2022-03-01" },
      ],
      timelineAssets: [{ asset_id: "bibo-photo", entry_id: "photo-entry", pet_id: "bibo", content_type: "image/jpeg", byte_size: 5000 }],
      memories: [{ memory_id: "saved-memory", pet_id: "bibo", title: "A small ritual", story: "Breakfast together.", memory_date: "2024-05-01" }],
      photoMoments: [{ moment_id: "moment", pet_id: "bibo", caption: "Garden day", memory_date: "2024-04-01" }],
      photos: [{ photo_id: "archive-photo", moment_id: "moment", content_type: "image/png", byte_size: 7000 }],
      letters: [{ letter_id: "letter", pet_id: "loo", letter_title: "Dear Loo", generated_letter: "A real saved letter excerpt.", created_at: "2024-04-01" }],
      legacyLetters: [],
      polaroids: [{ result_id: "polaroid", pet_id: "bibo", created_at: "2024-03-01" }],
      videos: [],
      walks: [{ walk_id: "walk", pet_id: "bibo", started_at: "2024-08-01T09:00:00Z", duration_seconds: 1800 }],
      walkActivity: [{ walk_id: "walk", pet_id: "bibo", walking_seconds: 1200 }],
    },
  });

  assert.equal(stories.length, 2);
  const bibo = stories.find((story) => story.id === "bibo");
  const loo = stories.find((story) => story.id === "loo");
  assert.ok(bibo && loo);
  assert.equal(bibo.status, "living");
  assert.deepEqual(bibo.photos.map((photo) => photo.caption), ["Running in the sand", "Garden day"]);
  assert.deepEqual(bibo.writtenMemories.map((memory) => memory.title), ["Sunny afternoon", "A small ritual"]);
  assert.equal(bibo.polaroidCount, 1);
  assert.equal(bibo.walkDurationSeconds, 1200);
  assert.equal(loo.status, "memorial");
  assert.equal(loo.remembrance, "2024-05-06");
  assert.equal(loo.letter?.title, "Dear Loo");
  assert.equal(loo.photos.length, 0);
  assert.deepEqual(loo.writtenMemories.map((memory) => memory.title), ["Soft purrs"]);
});

test("pets without saved story content keep their actual status and zero counts", () => {
  const [pet] = buildAccountRecordStories({ records: { pets: [{ pet_id: "quiet", pet_name: "Quiet", life_status: "memorial" }] } });
  assert.equal(pet.status, "memorial");
  assert.equal(pet.memoryCount, 0);
  assert.equal(pet.letterCount, 0);
  assert.equal(pet.polaroidCount, 0);
  assert.equal(pet.photoCount, 0);
  assert.equal(pet.videoCount, 0);
  assert.equal(pet.walkCount, 0);
  assert.deepEqual(pet.photos, []);
  assert.deepEqual(pet.writtenMemories, []);
  assert.equal(pet.letter, null);
});

test("name-only legacy content is excluded when duplicate pet names make ownership ambiguous", () => {
  const stories = buildAccountRecordStories({ records: {
    pets: [
      { pet_id: "one", pet_name: "Momo", life_status: "living" },
      { pet_id: "two", pet_name: "Momo", life_status: "memorial" },
    ],
    legacyLetters: [{ pet_name: "Momo", generated_letter: "Ambiguous letter", created_at: "2024-01-01" }],
    polaroids: [{ pet_name: "Momo", result_id: "ambiguous-polaroid", created_at: "2024-01-01" }],
  } });
  assert.deepEqual(stories.map((story) => story.letterCount), [0, 0]);
  assert.deepEqual(stories.map((story) => story.polaroidCount), [0, 0]);
});

test("canvas output stays under the pixel cap and rejects impractically narrow exports", () => {
  assert.deepEqual(accountRecordsCanvasSize(1440, 3000), { width: 1440, height: 3000, scale: 1 });
  const scaled = accountRecordsCanvasSize(1440, 24000);
  assert.ok(scaled.width * scaled.height <= 18_000_000);
  assert.throws(() => accountRecordsCanvasSize(1440, 50000), /image_too_long/);
});

test("long pet names and letter excerpts retain source text while the excerpt stays bounded", () => {
  const name = "Momo the little adventurer ".repeat(12);
  const body = "A real saved letter, written with love. ".repeat(30);
  const [pet] = buildAccountRecordStories({ records: {
    pets: [{ pet_id: "long", pet_name: name, life_status: "memorial" }],
    letters: [{ letter_id: "long-letter", pet_id: "long", letter_title: "A long saved letter", generated_letter: body, created_at: "2024-01-01" }],
  } });
  assert.equal(pet.name, name.trim());
  assert.equal(pet.letter?.body, body.trim());
  const excerpt = accountRecordLetterExcerpt(body);
  assert.ok(excerpt.length <= 283);
  assert.ok(body.startsWith(excerpt.slice(0, -3)));
  assert.ok(excerpt.endsWith("..."));
});
