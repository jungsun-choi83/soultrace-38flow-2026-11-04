import assert from "node:assert/strict";
import test from "node:test";

import { HOME_PET_COOKIE, HOME_PET_MAX_AGE_SECONDS, homePetCookieOptions, savedHomePetId } from "./home-preference.ts";
import { fakeRequest, loadApp, openPage, renderHtml } from "./test-support/app-harness.mjs";

process.env.NEXT_PUBLIC_PET_FIRST_ARCHIVE = "1";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const pet = (pet_id: string, life_status = "living", owner_user_id = "user-1") => ({ pet_id, pet_name: "Bori", life_status, owner_user_id, created_at: "2026-01-01T00:00:00Z" });
const TWO = [pet(A), pet(B, "memorial")];
const saved = (petId: string, account = "user-1") => ({ [HOME_PET_COOKIE]: `${account}.${petId}` });
const ENTRY = ["app/dashboard/page.tsx", "app/choose/page.tsx"];
type Options = NonNullable<Parameters<typeof fakeRequest>[0]>;

const route = () => loadApp("app/api/account/remembered-pet/route.ts");
const put = (petId: unknown): Promise<Response> => route().PUT(new Request("https://app.test/api", { method: "PUT", body: JSON.stringify({ petId }) }));
const setCookie = (response: Response) => response.headers.get("set-cookie");

/** Opens an address and follows every redirect; fails on a loop. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function visit(address: string, options: Options): Promise<{ address: string; shows?: string; props?: any }> {
  const files: Record<string, string> = { "/dashboard": ENTRY[0], "/choose": ENTRY[1], "/dashboard/living": "app/dashboard/living/page.tsx", "/dashboard/memorial": "app/dashboard/memorial/page.tsx", "/my/pets": "app/my/pets/page.tsx" };
  for (let hop = 0; hop < 5; hop++) {
    const url = new URL(address, "https://app.test");
    if (!files[url.pathname]) return { address };
    fakeRequest(options);
    const result = await openPage(files[url.pathname], Object.fromEntries(url.searchParams));
    if (!("redirect" in result) || !result.redirect) return { address, ...result };
    address = result.redirect;
  }
  throw new Error(`redirect loop at ${address}`);
}

test("a remembered pet opens its own Home from both entry pages", async () => {
  for (const start of ["/dashboard", "/choose"]) {
    const living = await visit(start, { tables: { soul_trace_pets: TWO }, cookies: saved(A) });
    assert.deepEqual([living.address, living.shows, living.props.selectedPetId], [`/dashboard/living?pet=${A}`, "LivingHome", A]);
    const memorial = await visit(start, { tables: { soul_trace_pets: TWO }, cookies: saved(B) });
    assert.deepEqual([memorial.address, memorial.shows, memorial.props.selectedPetId], [`/dashboard/memorial?pet=${B}`, "MemorialHome", B]);
  }
});

test("the pet's current status decides the Home, not the one it was saved with", async () => {
  const cookies = saved(A);
  assert.equal((await visit("/dashboard", { tables: { soul_trace_pets: [pet(A, "living"), pet(B)] }, cookies })).shows, "LivingHome");
  assert.equal((await visit("/dashboard", { tables: { soul_trace_pets: [pet(A, "memorial"), pet(B)] }, cookies })).shows, "MemorialHome");
  assert.equal((await visit("/dashboard", { tables: { soul_trace_pets: [pet(A, "unspecified"), pet(B)] }, cookies })).shows, "WelcomeBack");
});

test("another account's, deleted, unshared and malformed choices are ignored without a loop", async () => {
  const cases = [saved(A, "user-2"), saved(C), { [HOME_PET_COOKIE]: A }, { [HOME_PET_COOKIE]: `user-1.${A}.x` }, { [HOME_PET_COOKIE]: "user-1./my/pets" }, { [HOME_PET_COOKIE]: "" }];
  for (const cookies of cases) {
    for (const start of ["/dashboard", "/choose"]) {
      const page = await visit(start, { tables: { soul_trace_pets: TWO }, cookies });
      assert.equal(page.shows, "WelcomeBack", JSON.stringify(cookies));
      assert.ok(!page.props.remembered, "the box starts unticked");
    }
  }
});

test("a shared pet is remembered only while it is shared", async () => {
  const tables = { soul_trace_pets: [...TWO, pet(C, "living", "user-2")] };
  const cookies = saved(C);
  const shared = await visit("/dashboard", { tables, cookies, rpcs: { list_shared_pets: [{ pet_id: C }] } });
  assert.equal(shared.address, `/dashboard/living?pet=${C}`);
  assert.equal((await visit("/dashboard", { tables, cookies })).shows, "WelcomeBack");
});

test("signing out keeps the choice for this account only", async () => {
  const tables = { soul_trace_pets: [...TWO, pet(C, "living", "user-2"), pet("44444444-4444-4444-8444-444444444444", "living", "user-2")] };
  const cookies = saved(A);
  assert.equal((await visit("/dashboard", { signedIn: false, tables, cookies })).shows, "EntryChoice", "signed out: nothing is opened");
  assert.equal((await visit("/dashboard", { userId: "user-2", tables, cookies })).shows, "WelcomeBack", "someone else signs in");
  assert.equal((await visit("/dashboard", { tables, cookies })).address, `/dashboard/living?pet=${A}`, "the same account returns");
  const { clearRememberedPetCookie } = loadApp("lib/remembered-pet.ts");
  assert.ok(!clearRememberedPetCookie().includes(HOME_PET_COOKIE), "sign-out clears only the last-viewed pet");
});

test("explicit links and ?switch=1 win over the choice", async () => {
  const options = { tables: { soul_trace_pets: TWO }, cookies: saved(A) };
  for (const address of [`/dashboard?pet=${B}`, `/choose?pet=${B}`, `/dashboard/memorial?pet=${B}`]) assert.equal((await visit(address, options)).address, `/dashboard/memorial?pet=${B}`, address);
  assert.equal((await visit(`/dashboard?pet=${C}`, options)).address, "/my/pets");
  const forced = await visit("/dashboard?switch=1", options);
  assert.deepEqual([forced.shows, forced.props.remembered], ["WelcomeBack", true]);
});

test("zero and one pet keep their routing, with or without a choice", async () => {
  for (const cookies of [{}, saved(B)]) {
    for (const start of ["/dashboard", "/choose", "/dashboard?switch=1"]) {
      assert.equal((await visit(start, { cookies })).address, "/my/pets/new");
      assert.equal((await visit(start, { tables: { soul_trace_pets: [pet(A)] }, cookies })).address, `/dashboard/living?pet=${A}`);
    }
  }
});

test("a failed pet read shows the unavailable screen and leaves the choice alone", async (t) => {
  t.mock.method(console, "error", () => {});
  const page = await visit("/dashboard", { tables: { soul_trace_pets: { error: { code: "57014" } } }, cookies: saved(A) });
  assert.equal(page.shows, "PetFirstUnavailable");
});

test("the last-viewed pet never becomes the choice", async () => {
  assert.equal((await visit("/dashboard", { tables: { soul_trace_pets: TWO }, remembered: B })).shows, "WelcomeBack");
  assert.equal((await visit("/dashboard", { tables: { soul_trace_pets: TWO }, remembered: B, cookies: saved(A) })).address, `/dashboard/living?pet=${A}`);
});

test("saving checks the account and the pet, then sets a protected cookie", async (t) => {
  fakeRequest({ tables: { soul_trace_pets: TWO } });
  const ok = await put(A);
  assert.equal(ok.status, 200);
  const cookie = setCookie(ok) ?? "";
  assert.ok(cookie.startsWith(`${HOME_PET_COOKIE}=user-1.${A};`), cookie);
  for (const part of ["HttpOnly", "SameSite=lax", "Path=/", `Max-Age=${HOME_PET_MAX_AGE_SECONDS}`]) assert.ok(cookie.toLowerCase().includes(part.toLowerCase()), part);

  fakeRequest({ tables: { soul_trace_pets: [pet(C, "living", "user-2")] }, rpcs: { pet_access_role: "family" } });
  assert.equal((await put(C)).status, 200, "a shared pet");

  t.mock.method(console, "error", () => {});
  const refused: [string, Options, unknown, number][] = [
    ["signed out", { signedIn: false }, A, 401],
    ["another account's pet", { tables: { soul_trace_pets: [pet(C, "living", "user-2")] } }, C, 404],
    ["not a pet id", { tables: { soul_trace_pets: TWO } }, "../x", 404],
    ["no body", {}, undefined, 404],
    ["access check failed", { tables: { soul_trace_pets: { error: { code: "57014" } } } }, A, 503],
  ];
  for (const [name, options, petId, status] of refused) {
    fakeRequest(options);
    const response = await put(petId);
    assert.deepEqual([response.status, setCookie(response)], [status, null], name);
  }
});

test("the cookie is sent only over HTTPS in production", () => {
  const env = process.env as Record<string, string | undefined>;
  const before = env.NODE_ENV;
  try {
    env.NODE_ENV = "production";
    assert.equal(homePetCookieOptions().secure, true);
  } finally {
    if (before === undefined) delete env.NODE_ENV; else env.NODE_ENV = before;
  }
});

test("clearing removes this account's choice and no one else's", async () => {
  fakeRequest({ cookies: saved(A) });
  assert.match(setCookie(await route().DELETE()) ?? "", new RegExp(`^${HOME_PET_COOKIE}=;.*Max-Age=0`, "i"));
  fakeRequest({ cookies: saved(A, "user-2") });
  assert.equal(setCookie(await route().DELETE()), null);
  fakeRequest({ signedIn: false, cookies: saved(A) });
  assert.equal((await route().DELETE()).status, 401);
});

test("deleting the account clears its choice, and only when deletion succeeded", async (t) => {
  t.mock.method(console, "error", () => {});
  const admin = (deleteError: object | null) => {
    const query = { select: () => query, delete: () => query, eq: () => query, ilike: () => query, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve) };
    return { from: () => query, storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ error: null }) }), listBuckets: async () => ({ data: [], error: null }) }, auth: { admin: { deleteUser: async () => ({ error: deleteError }) } } };
  };
  const remove = async (cookies: Record<string, string>, deleteError: object | null = null): Promise<Response> => {
    fakeRequest({ cookies, admin: admin(deleteError) });
    return loadApp("app/api/account/delete/route.ts").POST(new Request("https://app.test/api", { method: "POST", body: JSON.stringify({ confirmEmail: "owner@example.test", confirmation: "DELETE" }) }));
  };
  const done = await remove(saved(A));
  assert.equal(done.status, 200);
  assert.match(setCookie(done) ?? "", /Max-Age=0/i);
  assert.equal(setCookie(await remove(saved(A, "user-2"))), null);
  const failed = await remove(saved(A), { message: "x" });
  assert.deepEqual([failed.status, setCookie(failed)], [503, null]);
});

test("saved ids need the right account", () => {
  assert.equal(savedHomePetId(`user-1.${A}`, "user-1"), A);
  assert.equal(savedHomePetId(`user-1.${A}`, null), null);
  assert.equal(savedHomePetId(`.${A}`, ""), null);
});

test("the checkbox sits between the subtitle and the pets, unticked unless remembered", () => {
  const { WelcomeBack } = loadApp("components/welcome-back.tsx");
  const pets = [{ petId: A, petName: "Bori", lifeStatus: "living", avatarUrl: null }, { petId: B, petName: "Luna", lifeStatus: "memorial", avatarUrl: null }];
  for (const [lang, subtitle, label] of [["en", "Who would you like to visit today?", "Remember my choice"], ["ko", "오늘은 어떤 아이를 만나러 갈까요?", "선택한 아이 기억하기"]] as const) {
    fakeRequest({ lang });
    const html = renderHtml(WelcomeBack, { pets });
    assert.ok(html.indexOf(subtitle) < html.indexOf(label) && html.indexOf(label) < html.indexOf("<ul"), lang);
    assert.doesNotMatch(html, /checked=""/);
    assert.match(renderHtml(WelcomeBack, { pets, remembered: true }), /type="checkbox"[^>]*checked=""/);
  }
});

test("My Pets offers another choice only when there is one", () => {
  const { PetRoster } = loadApp("components/pet-roster.tsx");
  const pets = [A, B].map((petId) => ({ petId, petName: "Bori", lifeStatus: "living", access: "owner", species: null, birthday: null, createdAt: "2026-01-01", entryDays: [], letterCount: 0, avatarUrl: null }));
  fakeRequest({ lang: "en" });
  assert.match(renderHtml(PetRoster, { pets }), /href="\/dashboard\?switch=1"[^>]*>.*?Choose another pet/);
  assert.doesNotMatch(renderHtml(PetRoster, { pets: pets.slice(0, 1) }), /switch=1/);
});
