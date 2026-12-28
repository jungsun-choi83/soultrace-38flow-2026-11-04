import assert from "node:assert/strict";
import test from "node:test";

import { fakeRequest, loadApp, openPage, renderHtml } from "./test-support/app-harness.mjs";

process.env.NEXT_PUBLIC_PET_FIRST_ARCHIVE = "1";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const owned = (pet_id: string, life_status: string, pet_name = "Bori") =>
  ({ pet_id, pet_name, life_status, owner_user_id: "user-1", created_at: "2026-01-01T00:00:00Z" });
const sharedPet = { ...owned(C, "living", "Coco"), owner_user_id: "user-2" };
const ENTRY_PAGES = ["app/dashboard/page.tsx", "app/choose/page.tsx"];
const HOME_PAGES = [...ENTRY_PAGES, "app/dashboard/living/page.tsx", "app/dashboard/memorial/page.tsx"];

test("account entry: none registers, one opens its Home, several choose", async () => {
  for (const page of ENTRY_PAGES) {
    fakeRequest();
    assert.deepEqual(await openPage(page), { redirect: "/my/pets/new" }, page);
    for (const status of ["living", "memorial"]) {
      fakeRequest({ tables: { soul_trace_pets: [owned(A, status)] } });
      assert.deepEqual(await openPage(page), { redirect: `/dashboard/${status}?pet=${A}` }, page);
    }
    fakeRequest({ tables: { soul_trace_pets: [owned(A, "living"), owned(B, "memorial")] }, rpcs: { account_display_name: "Mina" } });
    const several = await openPage(page);
    assert.equal(several.shows, "WelcomeBack", page);
    assert.equal(several.props.displayName, "Mina");
    assert.deepEqual(several.props.pets.map((pet: { petId: string }) => pet.petId), [A, B]);
  }
});

test("a pet named in the address skips the choice; guests still get theirs", async () => {
  const tables = { soul_trace_pets: [owned(A, "living"), owned(B, "memorial")] };
  for (const page of ENTRY_PAGES) {
    fakeRequest({ tables });
    assert.deepEqual(await openPage(page, { pet: B }), { redirect: `/dashboard/memorial?pet=${B}` }, page);
    fakeRequest({ tables });
    assert.deepEqual(await openPage(page, { pet: C }), { redirect: "/my/pets" }, page);
  }
  fakeRequest({ tables: { soul_trace_pets: [owned(A, "unspecified")] } });
  assert.equal((await openPage("app/choose/page.tsx", { pet: A })).shows, "EntryChoice", "an unset pet does not loop");
  fakeRequest({ signedIn: false });
  assert.equal((await openPage("app/choose/page.tsx")).shows, "EntryChoice");
  fakeRequest({ signedIn: false });
  assert.deepEqual(await openPage("app/dashboard/page.tsx"), { redirect: "/choose" });
});

test("missing family schema means no shared pets, not a failure", async () => {
  for (const code of ["PGRST202", "42883"]) {
    fakeRequest({ tables: { soul_trace_pets: [owned(A, "living")] }, rpcs: { list_shared_pets: { error: { code } } } });
    assert.deepEqual(await openPage("app/dashboard/page.tsx"), { redirect: `/dashboard/living?pet=${A}` }, code);
  }
});

test("failed or incomplete pet reads show the unavailable screen on every Home route", async (t) => {
  t.mock.method(console, "error", () => {});
  const pets = [owned(A, "living")];
  const failures = {
    "shared list": { tables: { soul_trace_pets: pets }, rpcs: { list_shared_pets: { error: { code: "57014" } } } },
    "network, no code": { tables: { soul_trace_pets: pets }, rpcs: { list_shared_pets: { error: { code: "" } } } },
    "shared pet row missing": { tables: { soul_trace_pets: pets }, rpcs: { list_shared_pets: [{ pet_id: C }] } },
    "owned pets": { tables: { soul_trace_pets: { error: { code: "57014" } } } },
    "account row": { rpcs: { ensure_soul_trace_owner: { error: { code: "57014" } } } },
  };
  for (const [name, request] of Object.entries(failures)) {
    for (const page of HOME_PAGES) {
      fakeRequest(request);
      assert.equal((await openPage(page)).shows, "PetFirstUnavailable", `${name}: ${page}`);
    }
  }
});

test("shared pets count towards the choice", async () => {
  fakeRequest({ tables: { soul_trace_pets: [owned(A, "living"), sharedPet] }, rpcs: { list_shared_pets: [{ pet_id: C }] } });
  const page = await openPage("app/dashboard/page.tsx");
  assert.deepEqual(page.props.pets.map((pet: { petId: string; access: string }) => [pet.petId, pet.access]), [[A, "owner"], [C, "family"]]);
});

const cards = [
  { petId: A, petName: "Bori", lifeStatus: "living", avatarUrl: "/a.thumb.webp", avatarFullUrl: "/a.jpg" },
  { petId: B, petName: "Luna", lifeStatus: "memorial", avatarUrl: null, avatarFullUrl: null },
];

test("Welcome Back greets by name in both languages and never needs one", () => {
  const { WelcomeBack } = loadApp("components/welcome-back.tsx");
  const show = (lang: "ko" | "en", displayName: string | null) => {
    fakeRequest({ lang });
    return renderHtml(WelcomeBack, { pets: cards, displayName });
  };
  const en = show("en", "Mina");
  for (const text of ["Welcome back, Mina", "Who would you like to visit today?", "Together", "In memory", "Add another pet"]) assert.ok(en.includes(text), text);
  const ko = show("ko", "미나");
  for (const text of ["미나님, 다시 만나 반가워요", "함께하는 중", "마음속에 함께", "다른 아이 등록하기"]) assert.ok(ko.includes(text), text);
  assert.match(show("en", null), />Welcome back<\/h1>/);
  assert.match(show("en", "  "), />Welcome back<\/h1>/);
  for (const href of [`/dashboard/living?pet=${A}`, `/dashboard/memorial?pet=${B}`, "/my/pets/new"]) assert.ok(en.includes(`href="${href}"`), href);
});

test("portraits use the small copy, then the original, then an illustration", () => {
  const { WelcomeBack, portraitSources } = loadApp("components/welcome-back.tsx");
  assert.deepEqual(portraitSources(cards[0]), ["/a.thumb.webp", "/a.jpg"]);
  assert.deepEqual(portraitSources({ avatarUrl: "/a.jpg", avatarFullUrl: "/a.jpg" }), ["/a.jpg"], "the same file is not retried");
  assert.deepEqual(portraitSources(cards[1]), []);
  fakeRequest();
  const html = renderHtml(WelcomeBack, { pets: cards });
  assert.match(html, /<img src="\/a\.thumb\.webp"/);
  assert.doesNotMatch(html, /src="\/a\.jpg"/);
  assert.match(html, /soultrace-night-window/, "a memorial pet without a photo gets the memorial illustration");
});

test("the temporary preview page exists only in development", async (t) => {
  const page = "app/dev-preview/welcome-phase02/page.tsx";
  const env = process.env as Record<string, string | undefined>;
  const before = env.NODE_ENV;
  t.after(() => { if (before === undefined) delete env.NODE_ENV; else env.NODE_ENV = before; });
  env.NODE_ENV = "production";
  assert.deepEqual(await openPage(page), { notFound: true });
  env.NODE_ENV = "development";
  assert.equal((await openPage(page)).shows, "WelcomeBack");
});
