import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { authEntryPath, continueAfterAuth, newAccountProfilePath, safeAuthReturnPath } from "./auth-redirect.ts";
import {
  FAMILY_COPY,
  FAMILY_PERMISSIONS,
  familyErrorFromDatabase,
  familyPagePath,
  invitationPath,
  isInvitationToken,
  mapFamilyOverview,
  parseDisplayName,
  petCan,
  sharedPetHomePath,
  walkPersonFor,
  type PetPerson,
} from "./pet-family.ts";
import { nameWalk, nameWalks, type PetWalk } from "./pet-walks.ts";
import { fakeRequest, loadApp } from "./test-support/app-harness.mjs";

const read = (path: string) => readFileSync(path, "utf8");
const migration = read("supabase/migration_family_sharing.sql");
const rollback = read("supabase/rollback_family_sharing.sql");
const walksMigration = read("supabase/migration_pet_walks.sql");
const walksRollback = read("supabase/rollback_pet_walks.sql");

const PET = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const MOM = "33333333-3333-4333-8333-333333333333";
const GONE = "44444444-4444-4444-8444-444444444444";
const TOKEN = "a".repeat(64);

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

test("family members may view the pet and record walks, nothing else", () => {
  for (const permission of ["viewProfile", "viewMemories", "viewWalks", "recordWalks"] as const) {
    assert.equal(petCan("family", permission), true, permission);
  }
  for (const permission of [
    "editPet", "uploadMemories", "editMemories", "deleteMemories", "letters", "polaroids",
    "beamScenes", "memorialSpace", "moodJournal", "collar", "purchases", "manageFamily",
  ] as const) {
    assert.equal(petCan("family", permission), false, permission);
  }
  for (const permission of Object.keys(FAMILY_PERMISSIONS) as (keyof typeof FAMILY_PERMISSIONS)[]) {
    assert.equal(petCan("owner", permission), true);
    assert.equal(petCan(undefined, permission), true, "owner-only loaders return own pets");
    assert.equal(petCan(null, permission), false, "no access means nothing");
  }
});

test("display names: 1 to 30 characters, trimmed, no control characters", () => {
  assert.equal(parseDisplayName("  엄마  "), "엄마");
  assert.equal(parseDisplayName("Big sister"), "Big sister");
  assert.equal(parseDisplayName(""), null);
  assert.equal(parseDisplayName("   "), null);
  assert.equal(parseDisplayName("a".repeat(31)), null);
  assert.equal(parseDisplayName("가".repeat(30)), "가".repeat(30));
  assert.equal(parseDisplayName("mom\u0000"), null);
  assert.equal(parseDisplayName(42), null);
});

test("invitation tokens are 64 lowercase hex characters", () => {
  assert.equal(isInvitationToken(TOKEN), true);
  assert.equal(isInvitationToken("A".repeat(64)), false);
  assert.equal(isInvitationToken("a".repeat(63)), false);
  assert.equal(isInvitationToken(`${"a".repeat(63)}'`), false);
  assert.equal(isInvitationToken(undefined), false);
  assert.equal(invitationPath(TOKEN), `/family/join?token=${TOKEN}`);
  assert.equal(familyPagePath(PET), `/family?pet=${PET}`);
  assert.equal(familyPagePath(PET, "invite"), `/family/invite?pet=${PET}`);
});

test("after joining, the member lands in the shared pet's own space, never the Living/Memorial choice", () => {
  assert.equal(sharedPetHomePath(PET, "living"), `/dashboard/living?pet=${PET}`);
  assert.equal(sharedPetHomePath(PET, "memorial"), `/dashboard/memorial?pet=${PET}`);
  assert.equal(sharedPetHomePath(PET, "unspecified"), `/my/pets/${PET}`);
  assert.doesNotMatch(sharedPetHomePath(PET, null), /choose|\/new/);
});

test("database errors map to safe API errors that reveal nothing about other pets", () => {
  assert.deepEqual(familyErrorFromDatabase("invitation_invalid", "P0002"), { status: 410, error: "invitation_invalid" });
  assert.deepEqual(familyErrorFromDatabase("member_limit", "23514"), { status: 409, error: "member_limit" });
  assert.deepEqual(familyErrorFromDatabase("invitation_limit", "23514"), { status: 409, error: "invitation_limit" });
  assert.deepEqual(familyErrorFromDatabase("pet_not_found", "P0002"), { status: 404, error: "not_found" });
  assert.deepEqual(familyErrorFromDatabase("invalid_display_name", "22023"), { status: 400, error: "invalid_display_name" });
  assert.deepEqual(familyErrorFromDatabase(null, "PGRST202"), { status: 503, error: "family_unavailable" });
  assert.deepEqual(familyErrorFromDatabase("boom", "XX000"), { status: 500, error: "family_failed" });
});

test("a family member never receives invitations or other members' account ids", () => {
  const forMember = mapFamilyOverview({
    role: "family",
    members: [{ member_id: null, display_name: "엄마", joined_at: "2026-12-01T00:00:00Z", is_me: true }],
    invitations: [{ invitation_id: "x", created_at: "2026-12-01T00:00:00Z", expires_at: "2026-12-08T00:00:00Z" }],
  });
  assert.equal(forMember?.role, "family");
  assert.deepEqual(forMember?.invitations, [], "invitations are the owner's");
  assert.equal(forMember?.members[0]?.memberId, null);
  const forOwner = mapFamilyOverview({
    role: "owner",
    members: [{ member_id: MOM, display_name: "엄마", joined_at: "2026-12-01T00:00:00Z", is_me: false }],
    invitations: [{ invitation_id: "inv-1", created_at: "2026-12-01T00:00:00Z", expires_at: "2026-12-08T00:00:00Z" }],
  });
  assert.equal(forOwner?.members[0]?.memberId, MOM);
  assert.equal(forOwner?.invitations.length, 1);
  assert.equal(mapFamilyOverview({ role: "admin" }), null);
});

test("Korean and English family copy have the same keys", () => {
  assert.deepEqual(Object.keys(FAMILY_COPY.en).sort(), Object.keys(FAMILY_COPY.ko).sort());
});

// ---------------------------------------------------------------------------
// Shared walking history
// ---------------------------------------------------------------------------

const people: PetPerson[] = [
  { userId: OWNER, displayName: null, role: "owner", active: true },
  { userId: MOM, displayName: "엄마", role: "family", active: true },
];
const walk = (startedBy: string | null): PetWalk => ({
  walkId: "w", petId: PET, startedAt: "2026-12-08T01:00:00Z", endedAt: null, durationSeconds: null,
  startedByUserId: startedBy, endedByUserId: null, source: "manual", activitySyncStatus: "pending",
});

test("walks show who recorded them: you, the owner, a member's chosen name, or a former member", () => {
  assert.deepEqual(walkPersonFor(MOM, MOM, people), { kind: "you" });
  assert.deepEqual(walkPersonFor(OWNER, MOM, people), { kind: "owner" });
  assert.deepEqual(walkPersonFor(MOM, OWNER, people), { kind: "family", name: "엄마" });
  assert.deepEqual(walkPersonFor(GONE, OWNER, people), { kind: "former" });
  assert.deepEqual(walkPersonFor(null, OWNER, people), { kind: "former" });
  // A removed member keeps their name on the walks they recorded.
  assert.deepEqual(walkPersonFor(GONE, OWNER, [...people, { userId: GONE, displayName: "삼촌", role: "family", active: false }]), { kind: "family", name: "삼촌" });
});

test("walks leave the server without account ids", () => {
  const named = nameWalk({ ...walk(MOM), endedByUserId: OWNER }, OWNER, people);
  assert.deepEqual(named.startedBy, { kind: "family", name: "엄마" });
  assert.equal(named.startedByUserId, null);
  assert.equal(named.endedByUserId, null);
  const state = nameWalks({ active: walk(OWNER), history: [walk(MOM)], serverNow: "2026-12-08T01:00:00Z" }, MOM, people);
  assert.deepEqual(state.active?.startedBy, { kind: "owner" });
  assert.deepEqual(state.history[0]?.startedBy, { kind: "you" });
  assert.equal(JSON.stringify(state).includes(OWNER), false);
  assert.equal(JSON.stringify(state).includes(MOM), false);
});

// ---------------------------------------------------------------------------
// Invitation kept through sign-in, registration and OTP verification
// ---------------------------------------------------------------------------

test("the invitation survives sign-in, sign-up and email OTP without creating a pet", () => {
  const join = invitationPath(TOKEN);
  // Sign-in and registration start from the auth screen with the link as returnTo.
  const auth = new URL(authEntryPath(join), "https://x.invalid");
  assert.equal(auth.pathname, "/auth");
  assert.equal(safeAuthReturnPath(auth.searchParams.get("returnTo")), join);
  // A brand-new account (password sign-up, OTP code and email link all use this)
  // goes back to the invitation, not to "add a pet" or the Living/Memorial choice.
  assert.equal(newAccountProfilePath(join), join);
  assert.doesNotMatch(newAccountProfilePath(join), /\/my\/pets\/new|\/choose/);
  // An existing account signing in keeps the invitation too.
  assert.equal(continueAfterAuth(join), join);
  // Other new accounts still create their first pet as before.
  assert.equal(newAccountProfilePath("/dashboard/living"), "/my/pets/new?status=living");
});

test("every sign-up and OTP path in the auth screen goes through the preserved destination", () => {
  const authEntry = read("components/auth-entry.tsx");
  assert.match(authEntry, /const newProfilePath = newAccountProfilePath\(returnTo\);/);
  assert.match(authEntry, /createPasswordAccount\(client, \{ email, password, redirectTo: confirmationRedirectTo\(newProfilePath\)/);
  assert.match(authEntry, /beginEmailConfirmation\(newProfilePath\)/);
  assert.match(authEntry, /window\.location\.assign\(continueAfterAuth\(confirmationDestination \?\? newProfilePath\)\)/);
});

// ---------------------------------------------------------------------------
// Database: invitations, limits, concurrency, revocation, read-only access
// ---------------------------------------------------------------------------

test("migration: no direct access to members or invitations; only hashed tokens are stored", () => {
  assert.match(migration, /revoke all on table public\.pet_members from public, anon, authenticated;/);
  assert.match(migration, /revoke all on table public\.pet_invitations from public, anon, authenticated;/);
  assert.doesNotMatch(migration, /grant [^;]*on table public\.pet_(members|invitations)/);
  assert.match(migration, /token_hash bytea not null unique check \(octet_length\(token_hash\) = 32\)/);
  assert.match(migration, /sha256\(convert_to\(v_token, 'UTF8'\)\)/);
  assert.doesNotMatch(migration, /\btoken text\b/, "the plain token is never a column");
  assert.match(migration, /expires_at timestamptz not null default \(now\(\) \+ interval '7 days'\)/);
});

test("migration: acceptance is single use, checks expiry and revocation, and locks against races", () => {
  const accept = migration.slice(migration.indexOf("create or replace function public.accept_pet_invitation"));
  assert.match(accept, /where invitations\.token_hash = sha256\(convert_to\(p_token, 'UTF8'\)\)\s+for update;/);
  assert.match(accept, /where pets\.pet_id = v_invitation\.pet_id\s+for update;/);
  assert.ok(accept.indexOf("for update") < accept.indexOf("pets.pet_id = v_invitation.pet_id"), "invitation first, then pet");
  assert.match(accept, /v_invitation\.accepted_at is not null or v_invitation\.revoked_at is not null or v_invitation\.expires_at <= now\(\)/);
  assert.match(accept, />= 10 then\s+raise exception 'member_limit'/);
  assert.match(accept, /set accepted_by = v_uid, accepted_at = now\(\)/);
  // The owner, or someone already sharing, is never added twice.
  assert.match(accept, /if v_owner = v_uid or exists \(/);
  assert.match(migration, /primary key \(pet_id, user_id\)/);
  const create = migration.slice(migration.indexOf("create or replace function public.create_pet_invitation"), migration.indexOf("create or replace function public.preview_pet_invitation"));
  assert.match(create, /for update;/);
  assert.match(create, /if v_owner is null or v_owner <> auth\.uid\(\) then/);
  assert.match(create, />= 5 then\s+raise exception 'invitation_limit'/);
});

test("migration: revocation and removal end access at once; only the owner manages family", () => {
  assert.match(migration, /members\.removed_at is null/);
  const revoke = migration.slice(migration.indexOf("create or replace function public.revoke_pet_invitation"), migration.indexOf("create or replace function public.remove_pet_member"));
  assert.match(revoke, /public\.pet_access_role\(p_pet_id\) is distinct from 'owner'/);
  assert.match(revoke, /set revoked_at = now\(\), revoked_by = auth\.uid\(\)/);
  const remove = migration.slice(migration.indexOf("create or replace function public.remove_pet_member"));
  assert.match(remove, /v_owner <> auth\.uid\(\) and p_user_id <> auth\.uid\(\)/);
  assert.match(remove, /set removed_at = now\(\), removed_by = auth\.uid\(\)/);
});

test("migration: family gets read-only access to the pet, its pet-first memories and media", () => {
  const familyPolicies = migration.match(/create policy "Family[^"]*"\s+on [^\n]+ for (\w+)/g) ?? [];
  assert.equal(familyPolicies.length, 4);
  for (const policy of familyPolicies) assert.match(policy, /for select$/, policy);
  assert.match(migration, /on public\.soul_trace_pets for select to authenticated\s+using \(public\.is_pet_member\(pet_id\)\)/);
  assert.match(migration, /on public\.pet_timeline_entries for select to authenticated\s+using \(public\.is_pet_member\(pet_id\)\)/);
  assert.match(migration, /on public\.pet_timeline_assets for select to authenticated\s+using \(public\.is_pet_member\(pet_id\)\)/);
  // Storage: only <owner>/<pet>/pet-first/... of a shared pet, and only if the first folder is that pet's owner.
  assert.match(migration, /v_parts\[3\] <> 'pet-first'/);
  assert.match(migration, /pets\.owner_user_id::text = v_parts\[1\]/);
  assert.match(migration, /bucket_id in \('life-archive-photos', 'life-archive-videos'\)\s+and public\.can_read_pet_media\(name\)/);
  // Owner-only records are not opened.
  for (const table of ["soul_trace_submissions", "seasonal_polaroid_results", "life_archive_", "pet_mood_journal", "beam_scene_previews"]) {
    assert.doesNotMatch(migration, new RegExp(`on public\\.${table}`), table);
  }
});

test("migration: one access rule for walks and later features; people lists carry no account details", () => {
  assert.match(migration, /create or replace function public\.can_access_pet\(p_pet_id uuid\)[\s\S]*?or public\.is_pet_member\(p_pet_id\)/);
  const people = migration.slice(migration.indexOf("create or replace function public.pet_people"), migration.indexOf("create or replace function public.can_read_pet_media"));
  assert.doesNotMatch(people, /email|raw_user_meta_data|phone/);
  assert.match(people, /public\.can_access_pet\(p_pet_id\)/);
  assert.match(migration, /'member_id', case when v_role = 'owner' then members\.user_id else null end/);
  for (const fn of ["is_pet_member", "can_access_pet", "pet_access_role", "pet_family", "create_pet_invitation", "accept_pet_invitation", "revoke_pet_invitation", "remove_pet_member"]) {
    assert.match(migration, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon;`), fn);
  }
  assert.doesNotMatch(migration, /security definer\s*\n(?!set search_path = '')/);
});

test("the walk and family migrations work in either order, and each rollback keeps the other working", () => {
  assert.match(walksMigration, /if to_regprocedure\('public\.can_access_pet\(uuid\)'\) is null then/);
  assert.doesNotMatch(walksMigration, /create or replace function public\.can_access_pet/);
  assert.match(walksRollback, /if to_regclass\('public\.pet_members'\) is null then/);
  assert.match(rollback, /if to_regclass\('public\.pet_walk_sessions'\) is not null then/);
  assert.match(rollback, /drop table if exists public\.pet_members;/);
  assert.match(rollback, /drop policy if exists "Family can read shared pet media" on storage\.objects;/);
});

// ---------------------------------------------------------------------------
// Server: owner-only stays owner-only; family reads only what is allowed
// ---------------------------------------------------------------------------

test("every write and owner-only API keeps requiring the owner", () => {
  const ownerOnly: Record<string, RegExp[]> = {
    "app/api/my/pets/[petId]/route.ts": [/export async function PATCH[\s\S]*?requireOwnedPet\(petId\)/, /export async function GET[\s\S]*?requireOwnedPet\(petId\)/],
    "app/api/my/pets/[petId]/photos/route.ts": [/requireOwnedPet\(petId\)/],
    "app/api/my/pets/[petId]/videos/route.ts": [/requireOwnedPet\(petId\)/],
    "app/api/my/pets/[petId]/beam-scenes/route.ts": [/requireOwnedPet\(petId\)/],
    "app/api/my/pets/[petId]/free-polaroid/route.ts": [/requireOwnedPet\(petId\)/],
    "app/api/my/pets/[petId]/memories/[entryId]/assets/[assetId]/route.ts": [/requireOwnedPet\(petId\)/],
    "app/api/my/pets/[petId]/mood-journal/route.ts": [/requireMemorialPet\(petId\)/],
    "app/api/seasonal-polaroid/route.ts": [/requireOwnedPet\(requestedPetId\)/],
    "app/api/my-polaroids/route.ts": [/requireOwnedPet\(requestedPetId\)/],
  };
  for (const [file, patterns] of Object.entries(ownerOnly)) {
    const source = read(file);
    for (const pattern of patterns) assert.match(source, pattern, file);
    assert.doesNotMatch(source, /requirePetAccess/, `${file} must not open to family`);
  }
  const memories = read("app/api/my/pets/[petId]/memories/route.ts");
  for (const method of ["POST", "PATCH", "DELETE"]) {
    assert.match(memories, new RegExp(`export async function ${method}\\([\\s\\S]*?requireOwnedPet\\(petId\\)`), method);
  }
  const family = read("app/api/my/pets/[petId]/family/route.ts");
  assert.match(family, /export async function POST[\s\S]*?requireOwnedPet\(petId\)/, "only the owner creates invitations");
  assert.match(read("app/api/my/pets/[petId]/family/invitations/[invitationId]/route.ts"), /requireOwnedPet\(petId\)/);
});

test("memories read for family: the pet's timeline only, without letters, Polaroids, legacy archive or edit rights", () => {
  const memories = read("app/api/my/pets/[petId]/memories/route.ts");
  assert.match(memories, /export async function GET[\s\S]*?requirePetAccess\(petId\)/);
  assert.match(memories, /\.eq\("owner_user_id", ownerId\)/);
  assert.match(memories, /!readTimeline \|\| !isOwner \? Promise\.resolve\(noRows\) : access\.supabase\s+\.from\("life_archive_photo_moments"\)/);
  assert.match(memories, /ownerOnly\(\(\) => readOptionalMemoryRows\(\(\) => access\.supabase\s+\.from\("soul_trace_submissions"\)/);
  assert.match(memories, /ownerOnly\(\(\) => readOptionalMemoryRows\(\(\) => access\.supabase\s+\.from\("seasonal_polaroid_results"\)/);
  assert.match(memories, /deletable: isOwner,/);
  assert.match(memories, /if \(isOwner && \(missingThumbnails\.length \|\| missingDisplays\.length\)\)/);
});

test("the access guard checks the role explicitly before reading a shared pet", () => {
  const server = read("lib/pet-family-server.ts");
  assert.match(server, /const role = await resolvePetRole\(access\.supabase, access\.user\.id, petId\);[\s\S]*?if \(!role\) return \{ ok: false as const, response: privateJson\(\{ error: "not_found" \}, 404\) \};/);
  assert.match(server, /rpc\("pet_access_role", \{ p_pet_id: petId \}\)/);
  const data = read("lib/pet-first-archive-data.ts");
  assert.match(data, /export async function loadPetProfile\(supabase: AuthClient, userId: string, petId: string\) \{[\s\S]*?\.eq\("owner_user_id", userId\)/);
  // A family member never writes thumbnails into the owner's folder.
  assert.match(data, /ref\.path\.startsWith\(`\$\{userId\}\/`\)/);
});

test("shared pets are read only when a screen opts in", async () => {
  const row = (pet_id: string, owner_user_id: string) => ({ pet_id, owner_user_id, pet_name: "Bori", life_status: "living", created_at: "2026-01-01T00:00:00Z" });
  const [mine, theirs] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
  const request = { tables: { soul_trace_pets: [row(mine, "user-1"), row(theirs, "user-2")] }, rpcs: { list_shared_pets: [{ pet_id: theirs }] } };
  const { loadPetHome } = loadApp("lib/pet-first-archive-data.ts");
  const list = async (options?: { includeShared: boolean }) => {
    const { calls, client } = fakeRequest(request);
    const home = await loadPetHome(client, "user-1", options);
    return { asked: calls.includes("list_shared_pets"), pets: home.pets.map((pet: { petId: string; access: string }) => [pet.petId, pet.access]) };
  };
  assert.deepEqual(await list(), { asked: false, pets: [[mine, "owner"]] });
  assert.deepEqual(await list({ includeShared: true }), { asked: true, pets: [[mine, "owner"], [theirs, "family"]] });
});

test("only the permitted screens list shared pets", () => {
  const optedIn = ["lib/load-entry-home.ts", "app/my/pets/page.tsx", "app/memories/page.tsx", "app/my/pets/[petId]/page.tsx", "lib/pet-walks-page.ts", "lib/family-page.ts", "app/settings/page.tsx"];
  for (const file of optedIn) assert.match(read(file), /includeShared: true|loadAccessiblePetProfile/, file);
  const ownerScreens = ["app/my/device/page.tsx", "app/beam-scene/page.tsx", "app/memorial-space/page.tsx", "app/mood-journal/page.tsx", "app/my/pets/[petId]/edit/page.tsx", "app/my/pets/[petId]/memories/record/page.tsx", "app/my/pets/review/page.tsx"];
  for (const file of ownerScreens) assert.doesNotMatch(read(file), /includeShared|loadAccessiblePetProfile|requirePetAccess/, file);
});

test("the join flow keeps the token out of logs and referrers and creates no pet", () => {
  const page = read("app/family/join/page.tsx");
  assert.match(page, /referrer: "no-referrer"/);
  assert.match(page, /redirect\(authEntryPath\(invitationPath\(token\)\)\)/);
  assert.doesNotMatch(page, /console\.[a-z]+\([^)]*token\b/);
  const route = read("app/api/family/join/route.ts");
  assert.match(route, /export async function POST/);
  assert.doesNotMatch(route, /export async function GET/);
  assert.match(route, /rpc\("accept_pet_invitation"/);
  assert.doesNotMatch(route, /soul_trace_pets|insert\(/);
  const screen = read("components/family-sharing.tsx");
  assert.match(screen, /body: JSON\.stringify\(\{ token, displayName \}\)/);
  assert.match(screen, /window\.location\.replace\(body\.next\)/);
});

// ---------------------------------------------------------------------------
// Screens: owner-only controls hidden for shared pets
// ---------------------------------------------------------------------------

test("shared pets keep their own Home, Memories and My Pets with owner-only controls hidden", () => {
  const living = read("components/living-home.tsx");
  assert.match(living, /const shared = selected\?\.access === "family";/);
  assert.match(living, /\{signedIn && petId && !shared \? <div className="mt-4"><FreePolaroidNotice/);
  assert.match(living, /\{shared \? null : <Link href=\{createHref\}/);
  assert.match(living, /\{shared && petId \? \(\s+<Link href=\{withBack\(walkPagePath\(petId, "start"\)\)\}/);
  const memorial = read("components/memorial-home.tsx");
  assert.match(memorial, /\{shared \? null : <ActionRow href=\{hallHref\}/);
  assert.match(memorial, /\{shared \? null : <ActionRow href=\{createHref\}/);
  assert.match(memorial, /\{shared \? null : <Link href=\{importHref\}/);
  const archive = read("components/memories-archive.tsx");
  assert.match(archive, /const canEdit = access === "owner" && pet\?\.access !== "family";/);
  assert.match(archive, /\{!folderView && canEdit && pet \? \(\s+<MediaImportForms/);
  assert.match(archive, /\{canEdit && selected\.item\.deletable \? <button/);
  const roster = read("components/pet-roster.tsx");
  assert.match(roster, /\{pet\.access === "family" \? <> <StatusPill tone="quiet">\{family\.shared\}<\/StatusPill><\/> : null\}/);
  assert.match(roster, /\{active && activeShared \? \(/);
  const profile = read("components/pet-first-profile.tsx");
  assert.match(profile, /const shared = profile\.access === "family";/);
  assert.match(profile, /\{shared \? null : <Stat label=\{copy\.statLetters\}/);
  assert.match(read("app/create/page.tsx"), /<SharedPetOwnerOnly pet=/);
  assert.match(read("app/my/pets/[petId]/memories/page.tsx"), /=== "family"\) redirect\(memoriesMonthHref\(petId\)\)/);
  assert.match(read("components/pet-walks.tsx"), /pet\.access === "family" \? \[\] :/);
});

test("the Together section opens Family Sharing", () => {
  // Memories → Together → "With family" opens Family Sharing for this pet.
  const memories = read("components/memories-archive.tsx");
  assert.match(memories, /<h2[^>]*>\{unified\.together\}<\/h2>\s*<MemoryRow href=\{withBack\(familyPagePath\(petId\)\)\} title=\{unified\.family\}/);
});

// ---------------------------------------------------------------------------
// Placement: Settings > Family invites, Activity for walks, Collar for the collar
// ---------------------------------------------------------------------------

test("Settings > Family invites opens the selected pet's family once sharing is available", () => {
  const page = read("app/settings/page.tsx");
  assert.match(page, /pets\.find\(\(item\) => item\.petId === requestedPetId\) \?\? pets\[0\]/);
  assert.match(page, /familyHref=\{familyAvailable && pet \? familyPagePath\(pet\.petId\) : null\}/);
  // Signed out: sign in and return to the same Settings address (pet and back kept).
  assert.match(page, /redirect\(authEntryForPage\("\/settings", params\)\)/);
  const ui = read("components/account-settings.tsx");
  // "Coming soon" only while the family migration is missing.
  assert.match(ui, /\{familyHref \? <SettingsRow label=\{copy\.settingsFamily\} href=\{withBack\(familyHref\)\} \/> : <SettingsRow label=\{copy\.settingsFamily\} soon=\{copy\.soon\} \/>\}/);
  assert.match(ui, /storyTabProps\(copy, petId, true, lifeStatus\)/);
  const server = read("lib/pet-family-server.ts");
  assert.match(server, /export async function isFamilySharingAvailable[\s\S]*?!isFamilyStoreMissing\(probe\.error\.code\)/);
});

test("screens that know the pet open Settings for that pet", () => {
  for (const file of ["components/living-home.tsx", "components/memorial-home.tsx", "components/memorial-space.tsx", "components/pet-first-memory.tsx", "components/pet-first-profile.tsx", "components/pet-roster.tsx", "components/collar-studio.tsx"]) {
    const source = read(file);
    assert.match(source, /settingsHref=\{settingsPagePath\(/, file);
    assert.doesNotMatch(source, /settingsHref="\/settings"/, file);
  }
});

test("no duplicate family or walk entry points on My Pets and the profile", () => {
  const roster = read("components/pet-roster.tsx");
  const profile = read("components/pet-first-profile.tsx");
  for (const source of [roster, profile]) {
    assert.doesNotMatch(source, /familyPagePath|walkPagePath/);
  }
  // Walks stay under Activity: the collar hub tile and the living Home's Activity card.
  assert.match(read("components/collar-studio.tsx"), /<HubTile href=\{withBack\(withPet\("\/walks", petId\)\)\} title=\{t\.activityTile\}/);
  const living = read("components/living-home.tsx");
  assert.match(living, /<Link href=\{withBack\(walkPagePath\(petId\)\)\}[^>]*>\{activityLabel\}<\/Link>/);
  assert.match(living, /\{shared && petId \? \(\s+<Link href=\{withBack\(walkPagePath\(petId, "start"\)\)\}[\s\S]*?\{copy\.activity\}/);
  // The Together section (now on the unified Memories page) keeps its family entry.
  assert.match(read("components/memories-archive.tsx"), /href=\{withBack\(familyPagePath\(petId\)\)\}/);
});

test("no outdated note says family sharing is not open", () => {
  const copy = read("lib/storybook-copy.ts");
  assert.doesNotMatch(copy, /가족 공유는 초대·권한이 준비되면 열어요|Family sharing will open only after/);
});
