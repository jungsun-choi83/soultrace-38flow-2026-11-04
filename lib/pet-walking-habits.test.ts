import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parsePetCreateInput, petInsertRow } from "./pet-first-archive.ts";

test("walking habits are optional, trimmed, limited, and included in normal pet inserts", () => {
  const omitted = parsePetCreateInput({ petName: "Momo", lifeStatus: "living" });
  assert.equal(omitted.ok, true);
  if (omitted.ok) {
    assert.equal(omitted.value.walkingHabits, null);
    assert.equal(petInsertRow("owner-1", omitted.value).walking_habits, null);
  }

  const supplied = parsePetCreateInput({ petName: "Momo", lifeStatus: "living", walkingHabits: "  Evening, riverside path  " });
  assert.equal(supplied.ok, true);
  if (supplied.ok) {
    assert.equal(supplied.value.walkingHabits, "Evening, riverside path");
    assert.equal(petInsertRow("owner-1", supplied.value).walking_habits, "Evening, riverside path");
  }

  assert.equal(parsePetCreateInput({ petName: "Momo", walkingHabits: "x".repeat(241) }).ok, false);
  assert.equal(parsePetCreateInput({ petName: "Momo", walkingHabits: 12 }).ok, false);
});

test("walking habits persist through normal and claimed guest registration paths", () => {
  const route = readFileSync("app/api/my/pets/route.ts", "utf8");
  const persistence = readFileSync("lib/free-trial-persistence-server.ts", "utf8");
  const migration = readFileSync("supabase/migration_pet_walking_habits.sql", "utf8");

  assert.match(route, /walking_habits, created_at/);
  assert.match(route, /petInsertRow\(access\.user\.id, parsed\.value\)/);
  assert.match(persistence, /p_walking_habits: input\.walkingHabits/);
  assert.match(persistence, /result\.error\?\.code === "PGRST202" && !input\.walkingHabits/);
  assert.match(persistence, /if a walking note was entered, fail safely/i);
  assert.match(migration, /add column if not exists walking_habits text/i);
  assert.match(migration, /insert into public\.soul_trace_pets\([\s\S]*walking_habits[\s\S]*p_walking_habits/i);
  assert.match(migration, /grant execute on function public\.register_pet_from_free_trial\(uuid, uuid, text, text, text, date, date, text, text\)\s+to service_role/i);
  assert.doesNotMatch(migration, /drop function/i);
});

test("final onboarding has optional living-routine questions, shared Skip/Start submission, and no birthday", () => {
  const form = readFileSync("components/pet-profile-form.tsx", "utf8");
  const onboarding = form.slice(form.indexOf("<form onSubmit={finishRegistration}"), form.indexOf("function OnboardingStepHeader"));
  assert.match(onboarding, /name="traits"/);
  assert.match(onboarding, /name="favorites"/);
  assert.match(onboarding, /name="walkingHabits"/);
  assert.match(onboarding, /rightAction=\{<button type="submit"/);
  assert.match(onboarding, /finalCopy\.skip/);
  assert.match(onboarding, /finalCopy\.start/);
  assert.doesNotMatch(onboarding, /birthday/);
});
