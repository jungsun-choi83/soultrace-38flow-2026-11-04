import assert from "node:assert/strict";
import test from "node:test";

import { joinPetNotes, parsePetCreateInput, parsePetPatchInput, splitPetNotes } from "./pet-first-archive.ts";
import { registrationErrorMessage } from "./pet-registration-error.ts";
import { fakeRequest, loadApp } from "./test-support/app-harness.mjs";

process.env.NEXT_PUBLIC_PET_FIRST_ARCHIVE = "1";
const BASE = { petName: "Bori", lifeStatus: "living" };
type Row = Record<string, string | null>;

/** Posts to the real endpoint; `reject` makes the database refuse some rows. */
async function register(body: object, options: { reject?: (row: Row) => string | null; signedIn?: boolean } = {}) {
  const rows: Row[] = [];
  const admin = {
    from: () => ({ insert: (row: Row) => ({ select: () => ({ single: async () => {
      const code = options.reject?.(row);
      if (code) return { data: null, error: { code } };
      rows.push(row);
      return { data: { ...row, pet_id: "pet-1", created_at: "2026-01-01" }, error: null };
    } }) }) }),
  };
  fakeRequest({ admin, signedIn: options.signedIn ?? true });
  const response: Response = await loadApp("app/api/my/pets/route.ts").POST(new Request("https://app.test/api", { method: "POST", body: JSON.stringify({ ...BASE, ...body }) }));
  return { status: response.status, body: await response.json(), rows };
}

test("several lines of notes register and read back exactly as entered", async () => {
  const saved = await register({ traits: "shy\r\nbut sweet\n\nloves naps", favorites: "sweet potato\ntug of war", walkingHabits: "  Evening, riverside path  " });
  assert.equal(saved.status, 201);
  assert.deepEqual(splitPetNotes(saved.rows[0].traits), { personality: "shy\nbut sweet\n\nloves naps", favorites: "sweet potato\ntug of war" });
  assert.equal(saved.rows[0].walking_habits, "Evening, riverside path");
  assert.equal(saved.body.walkingHabits, "Evening, riverside path");
});

test("favorites without a personality stay favorites", async () => {
  const saved = await register({ favorites: "ball\nnaps" });
  assert.deepEqual(splitPetNotes(saved.rows[0].traits), { personality: null, favorites: "ball\nnaps" });
  assert.equal(joinPetNotes(null, "ball"), "◆ ball", "the stored form is unchanged");
});

test("registered notes can be saved again from the profile", () => {
  const patch = parsePetPatchInput({ traits: "a\nb", favorites: "c\nd", walkingHabits: "e\nf" });
  assert.ok(patch.ok);
  assert.deepEqual([splitPetNotes(patch.value.traits), patch.value.walkingHabits], [{ personality: "a\nb", favorites: "c\nd" }, "e\nf"]);
});

test("existing limits stay, and the field at fault is named", async () => {
  assert.ok(parsePetCreateInput({ ...BASE, traits: "x\n".repeat(199) + "xx", favorites: "y".repeat(200), walkingHabits: "z".repeat(240) }).ok);
  const wrong = { traits: "x".repeat(401), favorites: "y".repeat(201), walkingHabits: "z".repeat(241), species: "a\u0000b", adoptedOn: "2026-02-30", petName: " " };
  for (const [field, value] of Object.entries(wrong)) {
    const result = await register({ [field]: value });
    assert.deepEqual([result.status, result.body, result.rows], [400, { error: "invalid_pet", field }, []]);
  }
  assert.equal((await register({ traits: "a\u0007b" })).body.field, "traits", "other control characters are still refused");
});

test("details are never dropped behind a success", async (t) => {
  t.mock.method(console, "error", () => {});
  const noWalkingColumn = (row: Row) => ("walking_habits" in row ? "PGRST204" : null);
  const walking = await register({ walkingHabits: "evening" }, { reject: noWalkingColumn });
  assert.deepEqual([walking.status, walking.rows], [503, []]);
  assert.equal((await register({ traits: "shy" }, { reject: noWalkingColumn })).rows[0].traits, "shy");
  const onlyBasics = (row: Row) => ("traits" in row ? "PGRST204" : null);
  const details = await register({ traits: "shy" }, { reject: onlyBasics });
  assert.deepEqual([details.status, details.rows], [503, []]);
  assert.equal((await register({}, { reject: onlyBasics })).status, 201, "nothing to lose: the older schema still registers");
});

test("each failure gets its own message in both languages", () => {
  const labels = { traits: "TRAITS" };
  for (const lang of ["ko", "en"] as const) {
    const say = (failure: Parameters<typeof registrationErrorMessage>[1]) => registrationErrorMessage(lang, failure, labels, "GENERIC");
    const field = say({ status: 400, error: "invalid_pet", field: "traits" });
    assert.match(field, /TRAITS/);
    assert.equal(say({ status: 503, error: "save_failed" }), "GENERIC");
    const all = [field, say({ status: 400, field: "toString" }), say(null), say({ status: 401 }), say({ status: 503, error: "photo_save_failed" }), "GENERIC"];
    assert.equal(new Set(all).size, all.length, lang);
    for (const message of all.slice(0, 5)) assert.equal(/[가-힣]/.test(message), lang === "ko", message);
  }
});

test("a signed-out request saves nothing", async () => {
  const result = await register({}, { signedIn: false });
  assert.deepEqual([result.status, result.rows], [401, []]);
});

test("Get to Know Your Pet saves every note with its line breaks", async () => {
  const petId = "11111111-1111-4111-8111-111111111111";
  const { client } = fakeRequest({ tables: { soul_trace_pets: [{ pet_id: petId, owner_user_id: "user-1", pet_name: "Bori" }] } });
  const read = client.from;
  let saved: Row = {};
  client.from = (name: string) => {
    const chain = { eq: () => chain, select: () => chain, single: async () => ({ data: { pet_id: petId }, error: null }) };
    return { ...read(name), update: (row: Row) => { saved = row; return chain; } };
  };
  const patch = (body: object): Promise<Response> => loadApp("app/api/my/pets/[petId]/route.ts").PATCH(
    new Request("https://app.test/api", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ petId }) });
  assert.equal((await patch({ specialBehaviors: "spins\r\nthen naps", familyStories: "one\n\ntwo", walkingHabits: "dawn\ndusk" })).status, 200);
  assert.deepEqual([saved.special_behaviors, saved.family_stories, saved.walking_habits], ["spins\nthen naps", "one\n\ntwo", "dawn\ndusk"]);
  for (const body of [{ specialBehaviors: "x".repeat(401) }, { familyStories: "x".repeat(1201) }, { familyStories: "a\u0007" }]) assert.equal((await patch(body)).status, 400);
});
