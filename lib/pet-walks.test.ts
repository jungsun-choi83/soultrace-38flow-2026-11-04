import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  clockOffsetMs,
  elapsedWalkSeconds,
  formatWalkClock,
  formatWalkDuration,
  isWalkStoreMissing,
  mapWalkRow,
  WALK_COPY,
  walkErrorFromDatabase,
  walkPagePath,
} from "./pet-walks.ts";

const migration = readFileSync("supabase/migration_pet_walks.sql", "utf8");
const rollback = readFileSync("supabase/rollback_pet_walks.sql", "utf8");
const walksRoute = readFileSync("app/api/my/pets/[petId]/walks/route.ts", "utf8");
const endRoute = readFileSync("app/api/my/pets/[petId]/walks/[walkId]/end/route.ts", "utf8");
const walksServer = readFileSync("lib/pet-walks-server.ts", "utf8");
const walksPage = readFileSync("lib/pet-walks-page.ts", "utf8");
const screen = readFileSync("components/pet-walks.tsx", "utf8");
const historyPage = readFileSync("app/walks/page.tsx", "utf8");
const startPage = readFileSync("app/walks/new/page.tsx", "utf8");
const livingHome = readFileSync("components/living-home.tsx", "utf8");
const collar = readFileSync("components/collar-studio.tsx", "utf8");

const PET = "11111111-1111-4111-8111-111111111111";
const WALK = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";

test("a finished walk row maps with its server duration and who started it", () => {
  const walk = mapWalkRow({
    walk_id: WALK,
    pet_id: PET,
    started_at: "2026-12-08T01:00:00+00:00",
    ended_at: "2026-12-08T01:31:05+00:00",
    duration_seconds: 1865,
    started_by_user_id: USER,
    ended_by_user_id: USER,
    source: "manual",
    activity_sync_status: "pending",
  });
  assert.equal(walk?.durationSeconds, 1865);
  assert.equal(walk?.startedByUserId, USER);
  assert.equal(walk?.activitySyncStatus, "pending");
  assert.equal(walk?.source, "manual");
});

test("an active walk has no duration and unknown sync values fall back to pending", () => {
  const walk = mapWalkRow({ walk_id: WALK, pet_id: PET, started_at: "2026-12-08T01:00:00Z", ended_at: null, activity_sync_status: "weird" });
  assert.equal(walk?.endedAt, null);
  assert.equal(walk?.durationSeconds, null);
  assert.equal(walk?.activitySyncStatus, "pending");
  assert.equal(mapWalkRow({ pet_id: PET }), null);
  assert.equal(mapWalkRow(null), null);
});

test("a running walk is timed on the server clock, not the browser's", () => {
  const clientNow = Date.parse("2026-12-08T01:00:00Z");
  // Browser clock is 5 minutes slow.
  const offset = clockOffsetMs("2026-12-08T01:05:00Z", clientNow);
  assert.equal(offset, 300_000);
  assert.equal(elapsedWalkSeconds("2026-12-08T01:00:00Z", clientNow + 10_000, offset), 310);
  // A start time "in the future" for a fast browser never shows negative time.
  assert.equal(elapsedWalkSeconds("2026-12-08T02:00:00Z", clientNow, 0), 0);
  assert.equal(clockOffsetMs("not a date", clientNow), 0);
});

test("durations read naturally in Korean and English", () => {
  assert.equal(formatWalkDuration(45, "ko"), "45초");
  assert.equal(formatWalkDuration(1865, "ko"), "31분 5초");
  assert.equal(formatWalkDuration(3725, "ko"), "1시간 2분");
  assert.equal(formatWalkDuration(1865, "en"), "31m 5s");
  assert.equal(formatWalkDuration(3725, "en"), "1h 2m");
  assert.equal(formatWalkClock(249), "0:04:09");
});

test("Korean and English walk copy have the same keys", () => {
  assert.deepEqual(Object.keys(WALK_COPY.en).sort(), Object.keys(WALK_COPY.ko).sort());
});

test("database errors map to safe API errors", () => {
  assert.deepEqual(walkErrorFromDatabase("pet_not_living", "22023"), { status: 403, error: "not_living" });
  assert.deepEqual(walkErrorFromDatabase("pet_not_found", "P0002"), { status: 404, error: "not_found" });
  assert.deepEqual(walkErrorFromDatabase("walk_not_found", "P0002"), { status: 404, error: "not_found" });
  assert.deepEqual(walkErrorFromDatabase(null, "PGRST202"), { status: 503, error: "walks_unavailable" });
  assert.deepEqual(walkErrorFromDatabase("boom", "XX000"), { status: 500, error: "walk_failed" });
  assert.equal(isWalkStoreMissing("42P01"), true);
  assert.equal(isWalkStoreMissing("23505"), false);
});

test("walk links keep the selected pet", () => {
  assert.equal(walkPagePath(PET), `/walks?pet=${PET}`);
  assert.equal(walkPagePath(PET, "start"), `/walks/new?pet=${PET}`);
  assert.equal(walkPagePath(null), "/walks");
  assert.match(livingHome, /href=\{withBack\(walkPagePath\(petId\)\)\}/);
  assert.match(collar, /href=\{withBack\(withPet\("\/walks", petId\)\)\}/);
  assert.doesNotMatch(livingHome, /href="\/walks"/);
  assert.doesNotMatch(collar, /href="\/walks"/);
});

test("migration: one active walk per pet, server timestamps, no direct writes", () => {
  assert.match(migration, /create unique index if not exists pet_walk_sessions_one_active_per_pet\s+on public\.pet_walk_sessions \(pet_id\) where ended_at is null/);
  assert.match(migration, /on conflict \(pet_id\) where ended_at is null do nothing/);
  assert.match(migration, /set ended_at = now\(\), ended_by_user_id = auth\.uid\(\)/);
  assert.match(migration, /started_by_user_id, source\)\s+values \(v_owner, p_pet_id, auth\.uid\(\), 'manual'\)/);
  assert.match(migration, /revoke all on table public\.pet_walk_sessions from public, anon, authenticated;/);
  assert.match(migration, /grant select on table public\.pet_walk_sessions to authenticated;/);
  assert.doesNotMatch(migration, /grant (insert|update|delete|all)[^;]*pet_walk/);
  assert.match(migration, /duration_seconds integer generated always as/);
  assert.match(migration, /if v_status is distinct from 'living' then/);
});

test("migration: access goes through one function that family sharing can extend", () => {
  // Created only when missing, so the family migration's version is never replaced.
  assert.match(migration, /if to_regprocedure\('public\.can_access_pet\(uuid\)'\) is null then/);
  assert.match(migration, /create function public\.can_access_pet\(p_pet_id uuid\)/);
  assert.match(migration, /using \(public\.can_access_pet\(pet_id\)\)/);
  assert.match(migration, /if not public\.can_access_pet\(p_pet_id\) then/);
  assert.match(migration, /activity_sync_status text not null default 'pending'/);
  assert.match(migration, /create table if not exists public\.pet_walk_activity/);
  assert.match(rollback, /drop table if exists public\.pet_walk_sessions;/);
  assert.match(rollback, /if to_regclass\('public\.pet_members'\) is null then\s+execute 'drop function if exists public\.can_access_pet\(uuid\)'/);
});

test("routes: owner or family; start needs a living pet; both via the database functions", () => {
  assert.match(walksRoute, /requirePetAccess\(petId\)/);
  assert.match(walksRoute, /access\.pet\.life_status !== "living"\) return privateJson\(\{ error: "not_living" \}, 403\)/);
  assert.match(endRoute, /requirePetAccess\(petId\)/);
  assert.doesNotMatch(walksRoute, /requireOwnedPet|requireLivingPet/);
  assert.match(endRoute, /isUuid\(walkId\)/);
  assert.match(walksServer, /rpc\("start_pet_walk"/);
  assert.match(walksServer, /rpc\("end_pet_walk"/);
  assert.doesNotMatch(walksServer, /\.(insert|update|upsert)\(/);
});

test("pages: signed-in, selected pet, active walk recovered from the server", () => {
  assert.match(walksPage, /redirect\(authEntryForPage\(walkPagePath\(null, page\), params\)\)/);
  assert.match(walksPage, /loadPetWalkState\(supabase, pet\.petId\)/);
  assert.match(historyPage, /loadWalkPage\(await searchParams, "history"\)/);
  assert.match(startPage, /loadWalkPage\(await searchParams, "start"\)/);
  assert.match(screen, /visibilitychange/);
  assert.match(screen, /petId=\{pet\.petId\}/);
  // No invented measurements on screen.
  assert.doesNotMatch(screen, /step_count|distance_meters|stepCount|distanceMeters/);
});
