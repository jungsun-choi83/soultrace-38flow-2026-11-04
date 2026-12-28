import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { storyHomeHref, storyTabHrefs } from "./story-tabs.ts";
import { fakeRequest, openPage } from "./test-support/app-harness.mjs";

const PET = "11111111-1111-4111-8111-111111111111";

test("Home tab: the selected pet's own Home, respecting its status", () => {
  assert.equal(storyTabHrefs(PET, true, "living").home, `/dashboard/living?pet=${PET}`);
  assert.equal(storyTabHrefs(PET, true, "memorial").home, `/dashboard/memorial?pet=${PET}`);
  assert.equal(storyTabHrefs(PET, true, "unspecified").home, `/choose?pet=${PET}`, "an unset pet is kept and goes to its status choice");
  assert.equal(storyTabHrefs(PET, true, null).home, `/choose?pet=${PET}`);
});

test("Home tab without a pet: the screen's own Home, else /dashboard when signed in", () => {
  assert.equal(storyTabHrefs(null, true, "living").home, "/dashboard/living");
  assert.equal(storyTabHrefs(null, true, "memorial").home, "/dashboard/memorial");
  assert.equal(storyTabHrefs(null, true, "unspecified").home, "/dashboard");
  assert.equal(storyTabHrefs(null, true, null).home, "/dashboard");
  assert.equal(storyTabHrefs(null, false, null).home, "/dashboard/living", "guests keep the guest Home");
  assert.equal(storyTabHrefs(null, false, "memorial").home, "/dashboard/memorial");
});

test("the logo and the Home tab are the same link", () => {
  for (const [petId, signedIn, status] of [
    [PET, true, "living"], [PET, true, "memorial"], [PET, true, "unspecified"],
    [null, true, null], [null, false, null], [null, true, "memorial"],
  ] as const) {
    assert.equal(storyHomeHref(petId, signedIn, status), storyTabHrefs(petId, signedIn, status).home);
  }
});

test("every app header passes its logo link; none relies on the bare /dashboard default", () => {
  const files = readdirSync("components").filter((name) => name.endsWith(".tsx"));
  const missing: string[] = [];
  for (const name of files) {
    if (name === "customer-dashboard.tsx") continue; // dev preview only
    const source = readFileSync(`components/${name}`, "utf8");
    for (const match of source.matchAll(/<StoryBrandHeader\b[\s\S]*?\/>/g)) {
      if (!/homeHref=/.test(match[0])) missing.push(name);
    }
  }
  assert.deepEqual(missing, []);
  const shell = readFileSync("components/storybook/paper-shell.tsx", "utf8");
  assert.match(shell, /homeHref="\/"/, "the sign-in shell keeps its landing-page logo");
});

test("the remembered pet is written only in the browser after a page is shown", () => {
  const layout = readFileSync("app/layout.tsx", "utf8");
  assert.match(layout, /<Suspense fallback=\{null\}>\s*<RememberPet \/>\s*<\/Suspense>/);
  const writer = readFileSync("components/remember-pet.tsx", "utf8");
  assert.match(writer, /useEffect\(/);
  assert.match(writer, /usePathname\(\)/);
  // Never written by the proxy, which cannot tell a prefetch from a visit.
  assert.doesNotMatch(readFileSync("proxy.ts", "utf8"), /soultrace_pet|remembered-pet/);
  for (const route of ["app/dashboard/page.tsx", "app/dashboard/living/page.tsx", "app/dashboard/memorial/page.tsx"]) {
    const source = readFileSync(route, "utf8");
    assert.doesNotMatch(source, /cookies\(\)\.set|document\.cookie/, route);
  }
});

test("only the living and memorial Homes use the remembered pet; /dashboard always asks", async () => {
  process.env.NEXT_PUBLIC_PET_FIRST_ARCHIVE = "1";
  const OTHER = "22222222-2222-4222-8222-222222222222";
  const pet = (pet_id: string, life_status: string) => ({ pet_id, pet_name: "Bori", life_status, owner_user_id: "user-1", created_at: "2026-01-01T00:00:00Z" });
  for (const status of ["living", "memorial"]) {
    const request = { tables: { soul_trace_pets: [pet(OTHER, status), pet(PET, status)] } };
    fakeRequest({ ...request, remembered: PET });
    assert.equal((await openPage("app/dashboard/page.tsx")).shows, "WelcomeBack");
    fakeRequest({ ...request, remembered: PET });
    assert.equal((await openPage(`app/dashboard/${status}/page.tsx`)).props.selectedPetId, PET);
    fakeRequest({ ...request, remembered: "33333333-3333-4333-8333-333333333333" });
    assert.equal((await openPage(`app/dashboard/${status}/page.tsx`)).props.selectedPetId, null, "a pet this account cannot open is ignored");
  }
  assert.match(readFileSync("app/dashboard/living/page.tsx", "utf8"), /branchHomePetId\(home\.pets, "living", requested, remembered\)/);
  assert.match(readFileSync("app/dashboard/memorial/page.tsx", "utf8"), /branchHomePetId\(home\.pets, "memorial", requested, remembered\)/);
  // Signed-out visitors never use it.
  assert.match(readFileSync("app/dashboard/living/page.tsx", "utf8"), /home\.signedIn \? await readRememberedPet\(\) : null/);
});

test("signing out clears the remembered pet before leaving", () => {
  const settings = readFileSync("components/account-settings.tsx", "utf8");
  const signOut = settings.slice(settings.indexOf("async function signOut()"), settings.indexOf('window.location.assign("/")'));
  assert.match(signOut, /document\.cookie = clearRememberedPetCookie\(\)/);
});
