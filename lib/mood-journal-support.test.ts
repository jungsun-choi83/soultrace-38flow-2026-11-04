import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const route = readFileSync("app/api/my/pets/[petId]/mood-journal/route.ts", "utf8");
const migration = readFileSync("supabase/migration_mood_journal_details_and_attachments.sql", "utf8");
const screen = readFileSync("components/mood-journal.tsx", "utf8");

test("journal GET, POST, and DELETE keep memorial-owner authorization", () => {
  assert.equal((route.match(/requireMemorialPet\(petId\)/g) ?? []).length, 3);
  assert.match(route, /\.eq\("owner_user_id", access\.user\.id\)/);
  assert.match(route, /\.eq\("pet_id", access\.pet\.pet_id\)/);
  assert.match(route, /visibility: "private"/);
});

test("journal writes never fall back to the family-readable timeline", () => {
  const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function DELETE"));
  assert.doesNotMatch(post, /from\("pet_timeline_entries"\)\s*\.insert/);
  assert.match(route, /const PRIVATE_JOURNAL_BUCKET = "private-mood-journal"/);
  assert.match(post, /memory attachment validation failed/);
});

test("journal photo cleanup is scoped to journal uploads and leaves source memories alone", () => {
  const removeStart = route.indexOf("export async function DELETE");
  const remove = route.slice(removeStart);
  assert.match(remove, /\.eq\("attachment_kind", "photo"\)/);
  assert.match(remove, /storage\.from\(PRIVATE_JOURNAL_BUCKET\)\.remove\(paths\)/);
  assert.doesNotMatch(remove, /storage\.from\("life-archive-photos"\)\.remove/);
});

test("additive migration keeps journal rows private and validates both attachment sources", () => {
  assert.match(migration, /add column if not exists mood text/);
  assert.match(migration, /add column if not exists journal_date date/);
  assert.match(migration, /create table if not exists public\.pet_mood_journal_attachments/);
  assert.match(migration, /public = false/);
  assert.match(migration, /Owners can read private mood journal uploads/);
  assert.match(migration, /Owners can upload private mood journal photos/);
  assert.match(migration, /memory\.owner_user_id = auth\.uid\(\)/);
  assert.match(migration, /memory\.pet_id = pet_mood_journal_attachments\.pet_id/);
  assert.match(migration, /visibility = 'private'/);
});

test("Screen 23 submits selected fields and attachments then shows saved journal values", () => {
  assert.match(screen, /payload\.set\("journalDate", journalDate\)/);
  assert.match(screen, /payload\.set\("mood", mood\)/);
  assert.match(screen, /payload\.append\("photos", photo\)/);
  assert.match(screen, /entry\.attachments\?\.length/);
  assert.match(screen, /text\.moods\[MOODS\.indexOf\(entry\.mood\)\]/);
});
