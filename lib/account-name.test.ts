import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ACCOUNT_NAME_COPY, accountNameErrorFromDatabase, accountNameInput } from "./account-name.ts";
import { mapFamilyOverview, ownerLabel, walkPersonFor, type PetPerson } from "./pet-family.ts";
import { nameWalk, type PetWalk } from "./pet-walks.ts";

const read = (path: string) => readFileSync(path, "utf8");
const migration = read("supabase/migration_account_display_name.sql");
const rollback = read("supabase/rollback_account_display_name.sql");
const familyMigration = read("supabase/migration_family_sharing.sql");

const PET = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const MOM = "33333333-3333-4333-8333-333333333333";

test("account name input: trimmed, up to 30 characters, blank clears it", () => {
  assert.deepEqual(accountNameInput("  민지 "), { ok: true, name: "민지" });
  assert.deepEqual(accountNameInput(""), { ok: true, name: null });
  assert.deepEqual(accountNameInput("   "), { ok: true, name: null });
  assert.deepEqual(accountNameInput(null), { ok: true, name: null });
  assert.deepEqual(accountNameInput("a".repeat(31)), { ok: false });
  assert.deepEqual(accountNameInput("mom\u0007"), { ok: false });
  assert.deepEqual(accountNameInput(12), { ok: false });
});

test("account name errors are safe and say when the migration is missing", () => {
  assert.deepEqual(accountNameErrorFromDatabase(null, "PGRST202"), { status: 503, error: "account_name_unavailable" });
  assert.deepEqual(accountNameErrorFromDatabase(null, "42703"), { status: 503, error: "account_name_unavailable" });
  assert.deepEqual(accountNameErrorFromDatabase("invalid_display_name", "22023"), { status: 400, error: "invalid_display_name" });
  assert.deepEqual(accountNameErrorFromDatabase("x", "23514"), { status: 400, error: "invalid_display_name" });
  assert.deepEqual(accountNameErrorFromDatabase("boom", "XX000"), { status: 500, error: "account_name_failed" });
  assert.deepEqual(Object.keys(ACCOUNT_NAME_COPY.en).sort(), Object.keys(ACCOUNT_NAME_COPY.ko).sort());
});

test("walk history and Family Sharing show the owner's name when set, otherwise 'Owner'", () => {
  const named: PetPerson[] = [
    { userId: OWNER, displayName: "민지", role: "owner", active: true },
    { userId: MOM, displayName: "엄마", role: "family", active: true },
  ];
  assert.deepEqual(walkPersonFor(OWNER, MOM, named), { kind: "owner", name: "민지" });
  assert.deepEqual(walkPersonFor(OWNER, OWNER, named), { kind: "you" });
  assert.deepEqual(walkPersonFor(OWNER, MOM, [{ ...named[0]!, displayName: null }, named[1]!]), { kind: "owner" });
  assert.equal(ownerLabel("민지", "보호자"), "민지 · 보호자");
  assert.equal(ownerLabel(null, "Owner"), "Owner");

  const walk: PetWalk = {
    walkId: "w", petId: PET, startedAt: "2026-12-08T01:00:00Z", endedAt: null, durationSeconds: null,
    startedByUserId: OWNER, endedByUserId: null, source: "manual", activitySyncStatus: "pending",
  };
  const shown = nameWalk(walk, MOM, named);
  assert.deepEqual(shown.startedBy, { kind: "owner", name: "민지" });
  assert.equal(JSON.stringify(shown).includes(OWNER), false, "still no account ids");

  assert.equal(mapFamilyOverview({ role: "family", owner_name: "민지", members: [], invitations: [] })?.ownerName, "민지");
  assert.equal(mapFamilyOverview({ role: "owner", owner_name: null, members: [], invitations: [] })?.ownerName, null);
  assert.equal(mapFamilyOverview({ role: "owner", members: [], invitations: [] })?.ownerName, null, "before this migration");
});

test("migration: one name per account, only the caller's own, same rule as family names", () => {
  assert.match(migration, /raise exception 'Apply migration_family_sharing\.sql before migration_account_display_name\.sql'/);
  assert.match(migration, /alter table public\.soul_trace_owners add column if not exists display_name text;/);
  assert.match(migration, /char_length\(btrim\(display_name\)\) between 1 and 30 and display_name !~ '\[\[:cntrl:\]\]'/);
  const set = migration.slice(migration.indexOf("create or replace function public.set_account_display_name"), migration.indexOf("create or replace function public.pet_people"));
  assert.match(set, /v_uid uuid := auth\.uid\(\);/);
  assert.match(set, /values \(v_uid, v_name\)\s+on conflict \(user_id\) do update set display_name = excluded\.display_name;/);
  assert.doesNotMatch(set, /p_user_id/, "never another account's row");
  assert.match(migration, /where owners\.user_id = auth\.uid\(\);/);
  for (const fn of ["account_display_name()", "set_account_display_name(text)"]) {
    assert.ok(migration.includes(`revoke all on function public.${fn} from public, anon;`), fn);
    assert.ok(migration.includes(`grant execute on function public.${fn} to authenticated;`), fn);
  }
  // No direct table writes are granted.
  assert.doesNotMatch(migration, /grant (insert|update|all)[^;]*soul_trace_owners/);
});

test("migration: family sees only the owner's name, still only for pets they can access", () => {
  const people = migration.slice(migration.indexOf("create or replace function public.pet_people"), migration.indexOf("create or replace function public.pet_family"));
  assert.match(people, /select pets\.owner_user_id, owners\.display_name, 'owner'::text, true/);
  assert.equal((people.match(/public\.can_access_pet\(p_pet_id\)/g) ?? []).length, 2);
  const family = migration.slice(migration.indexOf("create or replace function public.pet_family"));
  assert.match(family, /'owner_name', v_owner_name,/);
  assert.match(family, /if v_role is null then\s+raise exception 'pet_not_found'/);
  const code = `${people}${family}`.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /email|raw_user_meta_data|phone/);
  // Everything else in pet_family is unchanged from the family migration.
  const original = familyMigration.slice(familyMigration.indexOf("create or replace function public.pet_family"));
  for (const line of ["'member_id', case when v_role = 'owner' then members.user_id else null end,", "and invitations.expires_at > now();", "'invitation_limit', 5"]) {
    assert.ok(original.includes(line) && family.includes(line), line);
  }
});

test("rollback restores the family migration's functions and removes the name", () => {
  const originalPeople = familyMigration.slice(familyMigration.indexOf("create or replace function public.pet_people"), familyMigration.indexOf("$$;", familyMigration.indexOf("create or replace function public.pet_people")));
  assert.ok(rollback.includes(originalPeople), "pet_people restored verbatim");
  assert.match(rollback, /^do \$rollback\$$/m);
  assert.match(rollback, /^\$rollback\$;$/m);
  assert.match(rollback, /drop function if exists public\.set_account_display_name\(text\);/);
  assert.match(rollback, /alter table public\.soul_trace_owners drop column if exists display_name;/);
  assert.doesNotMatch(rollback, /owner_name/);
});

test("Settings shows the Name row once available; Family Sharing and joining reuse the name", () => {
  const page = read("app/settings/page.tsx");
  assert.match(page, /loadAccountDisplayName\(supabase\)/);
  assert.match(page, /accountName=\{accountName\}/);
  const ui = read("components/account-settings.tsx");
  assert.match(ui, /\{accountName\.available \? <AccountNameRow initialName=\{accountName\.name\} \/> : null\}/);
  assert.match(ui, /fetch\("\/api\/account\/display-name", \{\s+method: "PATCH"/);
  const route = read("app/api/account/display-name/route.ts");
  assert.match(route, /requirePetFirstUser\(\)/);
  assert.match(route, /rpc\("set_account_display_name", \{ p_display_name: input\.name \}\)/);
  assert.doesNotMatch(route, /user_id|userId/);
  const family = read("components/family-sharing.tsx");
  assert.match(family, /\{ownerLabel\(state\.ownerName, t\.owner\)\}/);
  assert.match(family, /useState\(defaultName \?\? ""\)/);
  assert.match(read("app/family/join/page.tsx"), /defaultName=\{accountName\.available \? accountName\.name : null\}/);
  assert.match(read("components/pet-walks.tsx"), /person\.kind === "owner"\) return person\.name \? `\$\{person\.name\} · \$\{t\.owner\}` : t\.owner;/);
});
