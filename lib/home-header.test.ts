import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { fakeRequest, loadApp, openPage, renderHtml } from "./test-support/app-harness.mjs";

const ID = { living: "11111111-1111-4111-8111-111111111111", memorial: "22222222-2222-4222-8222-222222222222" };
const pet = (status: "living" | "memorial", access = "owner") => ({
  petId: ID[status], petName: status, lifeStatus: status, species: null, birthday: null, adoptedOn: null, createdAt: "2026-01-01", entryDays: [], letterCount: 0, avatarUrl: null, access,
});
const home = (status: "living" | "memorial", props: object = {}): string => {
  const { LivingHome, MemorialHome } = { ...loadApp("components/living-home.tsx"), ...loadApp("components/memorial-home.tsx") };
  return renderHtml(status === "living" ? LivingHome : MemorialHome, { signedIn: true, pets: [pet("living"), pet("memorial")], recent: [], selectedPetId: ID[status], ...props });
};
const part = (html: string, tag: string) => html.slice(html.indexOf(`<${tag}`), html.indexOf(`</${tag}>`));

test("both Homes share one header: title, pet switcher and Settings for the selected pet", () => {
  fakeRequest({ lang: "en" });
  const shape = (["living", "memorial"] as const).map((status) => {
    const header = part(home(status), "header");
    assert.match(header, new RegExp(`href="/dashboard/${status}\\?pet=${ID[status]}"[^>]*>SoulTrace`));
    assert.match(header, new RegExp(`aria-haspopup="dialog" aria-label="Current pet: ${status}"`));
    assert.match(header, new RegExp(`href="/settings\\?pet=${ID[status]}[^"]*back=[^"]*"[^>]*aria-label="Account &amp; Settings"|aria-label="Account &amp; Settings"[^>]*href="/settings\\?pet=${ID[status]}[^"]*back=`));
    return header.replaceAll(ID[status], "ID").replaceAll(status, "STATUS");
  });
  assert.equal(shape[0], shape[1], "nothing but the pet differs");
  assert.match(part(home("living", { pets: [pet("living", "family")] }), "header"), /href="\/settings\?pet=/, "a shared pet keeps Settings");
  assert.doesNotMatch(part(home("living", { signedIn: false, pets: [], selectedPetId: null }), "header"), /\/settings/, "guests have no account");
});

test("each theme shows its four tabs, with one Journey icon for both", () => {
  fakeRequest({ lang: "en" });
  const tabs = (status: "living" | "memorial") => [...part(home(status), "nav").matchAll(/<a [\s\S]*?<svg[^>]*>([\s\S]*?)<\/svg><span>([^<]*)<\/span>/g)].map((m) => ({ icon: m[1], label: m[2] }));
  const living = tabs("living");
  const memorial = tabs("memorial");
  assert.deepEqual(living.map((tab) => tab.label), ["Home", "Journey", "Create", "My Pet"]);
  assert.deepEqual(memorial.map((tab) => tab.label), ["Home", "Journey", "Memories", "My Pet"]);
  for (const index of [0, 1, 3]) assert.equal(living[index].icon, memorial[index].icon);
  assert.notEqual(memorial[1].icon, memorial[2].icon);
});

test("sticky headers and tab bars can stick: only body sets the page's overflow", () => {
  const css = readFileSync("app/globals.css", "utf8");
  assert.doesNotMatch(css.match(/^html \{[^}]*\}/m)?.[0] ?? "missing overflow", /overflow/);
  assert.match(css.match(/^body \{[^}]*\}/m)?.[0] ?? "", /overflow-x: hidden/);
});

test("Subscription and Usage show the selected pet's tabs, shared pets included, only with access", async () => {
  process.env.NEXT_PUBLIC_PET_FIRST_ARCHIVE = "1";
  const row = (status: "living" | "memorial", owner: string) => ({ pet_id: ID[status], owner_user_id: owner, pet_name: status, life_status: status });
  const open = async (screen: string, status: "living" | "memorial", request: object) => {
    fakeRequest({ lang: "en", ...request });
    const page = await openPage(`app/${screen}/page.tsx`, { pet: ID[status] });
    assert.equal(page.props.screen, screen);
    return page.props.lifeStatus;
  };
  for (const screen of ["subscription", "usage"]) {
    for (const status of ["living", "memorial"] as const) {
      const mine = { tables: { soul_trace_pets: [row(status, "user-1")] } };
      const theirs = { tables: { soul_trace_pets: [row(status, "user-2")] } };
      assert.equal(await open(screen, status, mine), status, "owned");
      assert.equal(await open(screen, status, { ...theirs, rpcs: { pet_access_role: "family" } }), status, "shared");
      assert.equal(await open(screen, status, theirs), null, "no access: nothing about the pet is given away");
      assert.equal(await open(screen, status, { ...mine, signedIn: false }), null, "signed out");
    }
  }
});

test("Family Sharing sits under My Pet, like the Settings page it opens from", () => {
  for (const lang of ["ko", "en"] as const) for (const status of ["living", "memorial"] as const) {
    fakeRequest({ lang });
    const { FamilySharingScreen } = loadApp("components/family-sharing.tsx");
    const shown = part(renderHtml(FamilySharingScreen, { pet: pet(status, "family"), overview: null, status: "ready" }), "nav");
    const active = shown.match(/<a [^>]*aria-current="page"[\s\S]*?<\/a>/g) ?? [];
    assert.equal(active.length, 1);
    assert.match(active[0], lang === "ko" ? /내 아이/ : /My Pet/);
  }
});
