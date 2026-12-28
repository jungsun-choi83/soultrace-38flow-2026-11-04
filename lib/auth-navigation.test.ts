import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  authCallbackUrl,
  authEntryForPage,
  authEntryPath,
  authenticatedAuthDestination,
  continueAfterAuth,
  initialAuthMode,
  newAccountProfilePath,
  passwordRecoveryCallbackUrl,
  resolveAuthReturnPath,
  safeAuthConfirmationPath,
  safeAuthReturnPath,
  safeRecoveryDestination,
} from "./auth-redirect.ts";
import { backHrefFrom } from "./back-link.ts";
import { PET_FIRST_ARCHIVE_FLAG } from "./pet-first-archive.ts";
import { dashboardPetId } from "./remembered-pet.ts";

const read = (path: string) => readFileSync(path, "utf8");
const PET = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const TOKEN = "a".repeat(43);
const ORIGIN = "https://soultrace.example";

function withArchive<T>(run: () => T): T {
  const previous = process.env[PET_FIRST_ARCHIVE_FLAG];
  process.env[PET_FIRST_ARCHIVE_FLAG] = "1";
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env[PET_FIRST_ARCHIVE_FLAG];
    else process.env[PET_FIRST_ARCHIVE_FLAG] = previous;
  }
}

/** The returnTo a sign-in address carries, as the auth page reads it. */
function returnToOf(authPath: string): string {
  const url = new URL(authPath, ORIGIN);
  assert.equal(url.pathname, "/auth");
  return resolveAuthReturnPath(Object.fromEntries(url.searchParams));
}

/** The auth page's back arrow, computed as app/auth/page.tsx does. */
function authBack(returnTo: string): string {
  return backHrefFrom(new URL(returnTo, "https://soul-trace.invalid").search, "/", returnTo);
}

// ---------------------------------------------------------------------------
// Sign-in is the default screen
// ---------------------------------------------------------------------------

test("sign-in opens by default; only a link that asks for it opens registration", () => {
  assert.equal(initialAuthMode(undefined), "signin");
  assert.equal(initialAuthMode("signin"), "signin");
  assert.equal(initialAuthMode("anything"), "signin");
  assert.equal(initialAuthMode("signup"), "signup");
  assert.equal(initialAuthMode(["signup", "signin"]), "signup");

  const page = read("app/auth/page.tsx");
  assert.match(page, /const initialMode = initialAuthMode\(params\.mode\)/);
  const entry = read("components/auth-entry.tsx");
  assert.match(entry, /useState<AuthMode>\(initialMode === "signup" && !passwordUpdated \? "signup" : "signin"\)/);
  // The sign-in screen keeps its clear "Create account" option.
  assert.match(entry, /\{mode === "signin" \? <button type="button" onClick=\{switchMode\}[^>]*>\{t\("auth\.createAccount"\)\}<\/button> : null\}/);
  // The guest Free Trial save still opens registration.
  assert.match(read("lib/free-trial-onboarding.ts"), /\/auth\?mode=signup&returnTo=%2Ftry%2Fsave/);
});

// ---------------------------------------------------------------------------
// Protected pages: back to the same address, context kept
// ---------------------------------------------------------------------------

test("a protected page returns to its full address after sign-in: pet, back and onboarding kept", () => {
  const back = `/dashboard/living?pet=${PET}`;
  const settings = authEntryForPage("/settings", { pet: PET, back });
  assert.equal(returnToOf(settings), `/settings?pet=${PET}&back=${encodeURIComponent(back)}`);

  const newPet = authEntryForPage("/my/pets/new", { status: "living", continueTo: "/polaroid?branch=living" });
  assert.equal(returnToOf(newPet), "/my/pets/new?status=living&continueTo=%2Fpolaroid%3Fbranch%3Dliving");

  const walks = authEntryForPage("/walks/new", { pet: PET });
  assert.equal(returnToOf(walks), `/walks/new?pet=${PET}`);

  // An explicit pet that cannot be read is kept as given, so the page itself
  // refuses it after sign-in: it never silently becomes another pet.
  assert.equal(returnToOf(authEntryForPage("/family", { pet: "not-a-pet" })), "/family?pet=not-a-pet");
  // No mode: protected pages open sign-in.
  assert.equal(new URL(settings, ORIGIN).searchParams.get("mode"), null);
});

test("every page that requires an account sends the whole address to sign-in", () => {
  const pages: Array<[string, RegExp]> = [
    ["app/settings/page.tsx", /redirect\(authEntryForPage\("\/settings", params\)\)/],
    ["app/my/pets/page.tsx", /redirect\(authEntryForPage\("\/my\/pets", params\)\)/],
    ["app/my/pets/new/page.tsx", /redirect\(authEntryForPage\("\/my\/pets\/new", params\)\)/],
    ["app/my/pets/review/page.tsx", /redirect\(authEntryForPage\("\/my\/pets\/review", await searchParams\)\)/],
    ["app/my/pets/[petId]/edit/page.tsx", /redirect\(authEntryForPage\(`\/my\/pets\/\$\{petId\}\/edit`, query\)\)/],
    // The old Album now opens the pet's Memories; signed out, sign-in returns there.
    ["app/my/pets/[petId]/memories/page.tsx", /redirect\(authEntryPath\(target\)\)/],
    ["app/my/pets/[petId]/memories/record/page.tsx", /redirect\(authEntryForPage\(`\/my\/pets\/\$\{petId\}\/memories\/record`, await searchParams\)\)/],
    ["lib/family-page.ts", /redirect\(authEntryForPage\(familyPagePath\(null, page\), params\)\)/],
    ["lib/pet-walks-page.ts", /redirect\(authEntryForPage\(walkPagePath\(null, page\), params\)\)/],
    ["app/polaroid/page.tsx", /redirect\(authEntryPath\(returnTo\)\)/],
  ];
  for (const [path, pattern] of pages) assert.match(read(path), pattern, path);
  // The page's own query is read before the redirect, so it is never lost.
  for (const path of ["app/my/pets/page.tsx", "app/my/pets/new/page.tsx"]) {
    const source = read(path);
    assert.ok(source.indexOf("const params = await searchParams") < source.indexOf("authEntryForPage("), path);
  }
});

test("the sign-in back arrow returns to the screen before the protected page, never into a loop", () => {
  const home = `/dashboard/living?pet=${PET}`;
  const returnTo = `/settings?pet=${PET}&back=${encodeURIComponent(home)}`;
  assert.equal(authBack(returnTo), home);
  // Without a way back, the landing page (as before).
  assert.equal(authBack(`/settings?pet=${PET}`), "/");
  // A back value naming sign-in, the protected page itself, or another site is ignored.
  assert.equal(authBack(`/settings?back=${encodeURIComponent("/auth?returnTo=/settings")}`), "/");
  assert.equal(authBack(`/settings?pet=${PET}&back=${encodeURIComponent(`/settings?pet=${PET}`)}`), "/");
  assert.equal(authBack(`/settings?back=${encodeURIComponent("//evil.example/x")}`), "/");

  const page = read("app/auth/page.tsx");
  assert.match(page, /backHref=\{backHref\}/);
  assert.match(read("components/auth-entry.tsx"), /<PaperShell brand backHref=\{backHref\}/);
});

// ---------------------------------------------------------------------------
// Returning users, new accounts and new pets
// ---------------------------------------------------------------------------

test("without a destination, sign-in reopens the last-used pet this account can open", () => {
  withArchive(() => {
    assert.equal(continueAfterAuth("/choose"), "/dashboard");
    assert.equal(continueAfterAuth("/"), "/dashboard");
    assert.equal(authenticatedAuthDestination(true, "/choose"), "/dashboard");
    // An explicit destination is kept.
    assert.equal(continueAfterAuth(`/memories?pet=${PET}`), `/memories?pet=${PET}`);
  });
  const pets = [
    { petId: PET, lifeStatus: "living" },
    { petId: OTHER, lifeStatus: "memorial" },
  ];
  assert.equal(dashboardPetId(pets, null, OTHER), OTHER, "remembered pet reopens");
  assert.equal(dashboardPetId(pets, null, "33333333-3333-4333-8333-333333333333"), null, "a pet this account cannot open is ignored");
  assert.equal(dashboardPetId([], null, PET), null, "an account without pets");
});

test("a new account starts the pet onboarding, keeping where it was going", () => {
  assert.equal(newAccountProfilePath("/dashboard"), "/my/pets/new");
  assert.equal(newAccountProfilePath("/choose"), "/my/pets/new");
  assert.equal(newAccountProfilePath("/dashboard/memorial"), "/my/pets/new?status=memorial");
  assert.equal(
    newAccountProfilePath("/polaroid?branch=living"),
    "/my/pets/new?status=living&continueTo=%2Fpolaroid%3Fbranch%3Dliving",
  );
  const entry = read("components/auth-entry.tsx");
  // Registration, its OTP and an unconfirmed account's OTP all continue to onboarding.
  assert.match(entry, /createPasswordAccount\(client, \{ email, password, redirectTo: confirmationRedirectTo\(newProfilePath\)/);
  assert.match(entry, /redirectTo: confirmationRedirectTo\(newProfilePath\),\r?\n\s*\}\);\r?\n\s*if \(resent === "sent"\) \{[\s\S]*?beginEmailConfirmation\(newProfilePath\);/);
  assert.doesNotMatch(entry, /beginEmailConfirmation\(returnTo\)/);
  assert.match(entry, /window\.location\.assign\(continueAfterAuth\(confirmationDestination \?\? newProfilePath\)\)/);
  // A newly added pet becomes the active pet and opens its own Home.
  assert.match(read("components/pet-profile-form.tsx"), /finishingCreate \? `\/dashboard\?pet=\$\{encodeURIComponent\(saved\.petId\)\}`/);
});

// ---------------------------------------------------------------------------
// Family invitations
// ---------------------------------------------------------------------------

test("an invitation link opens sign-in and keeps its token through sign-in, registration and OTP", () => {
  const invitation = `/family/join?token=${TOKEN}`;
  const auth = authEntryPath(invitation);
  assert.equal(new URL(auth, ORIGIN).searchParams.get("mode"), null, "sign-in by default");
  assert.equal(returnToOf(auth), invitation);
  assert.match(read("app/family/join/page.tsx"), /redirect\(authEntryPath\(invitationPath\(token\)\)\)/);

  withArchive(() => {
    // Sign-in, registration, OTP and the emailed link all come back to the invitation.
    assert.equal(continueAfterAuth(invitation), invitation);
    assert.equal(newAccountProfilePath(invitation), invitation);
    const callback = new URL(authCallbackUrl(ORIGIN, invitation, "ko"));
    assert.equal(callback.searchParams.get("next"), invitation);
    assert.equal(safeAuthConfirmationPath(callback.searchParams.get("next"), "/"), invitation);
    const errorTo = new URL(callback.searchParams.get("errorTo") ?? "", ORIGIN);
    assert.equal(errorTo.searchParams.get("returnTo"), invitation);
  });
  // The auth screen carrying the token never passes it on as a referrer.
  assert.match(read("app/auth/page.tsx"), /referrer: "no-referrer"/);
});

test("password recovery from an invitation comes back to the invitation", () => {
  const invitation = `/family/join?token=${TOKEN}`;
  const callback = new URL(passwordRecoveryCallbackUrl(ORIGIN, invitation, "en"));
  const next = callback.searchParams.get("next");
  assert.equal(safeRecoveryDestination(next), `/auth/update-password?returnTo=${encodeURIComponent(invitation)}`);
  assert.equal(new URL(callback.searchParams.get("errorTo") ?? "", ORIGIN).searchParams.get("returnTo"), invitation);
  // After the new password, the signed-in user is sent on to the invitation.
  assert.match(read("components/password-update-form.tsx"), /destination\.searchParams\.set\("returnTo", safeAuthReturnPath\(returnTo\)\)/);
});

test("accepting an invitation opens the shared pet, never 'add a pet'", () => {
  const join = read("components/family-sharing.tsx");
  assert.match(join, /fetch\("\/api\/family\/join"/);
  assert.match(join, /window\.location\.replace\(body\.next\)/);
  const pets = read("lib/pet-family.ts");
  assert.match(pets, /return `\/dashboard\/\$\{lifeStatus\}\?pet=\$\{encodeURIComponent\(petId\)\}`/);
});

// ---------------------------------------------------------------------------
// Safe redirects
// ---------------------------------------------------------------------------

test("authentication redirects stay inside the app and never loop back to sign-in", () => {
  for (const unsafe of ["https://evil.example/x", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "dashboard", ""]) {
    const result = safeAuthReturnPath(unsafe);
    assert.ok(result.startsWith("/") && !result.startsWith("//"), unsafe);
    assert.ok(new URL(result, ORIGIN).origin === ORIGIN, unsafe);
  }
  assert.equal(safeAuthReturnPath("/auth?returnTo=/auth"), "/choose");
  assert.equal(safeAuthReturnPath("/auth/update-password"), "/choose");
  assert.equal(returnToOf(authEntryPath("/auth?returnTo=%2Fsettings")), "/choose");
  // Only the password page itself is accepted as a recovery destination.
  assert.equal(safeRecoveryDestination("/settings"), null);
});

// ---------------------------------------------------------------------------
// Expired sessions and sign-out
// ---------------------------------------------------------------------------

test("a session that ends on the Memories screen offers sign-in back to the same screen", () => {
  const archive = read("components/memories-archive.tsx");
  assert.match(archive, /loadError === "login" \? \([\s\S]{0,200}<Link href=\{authEntryPath\(here\)\}/);
});

test("sign-out forgets this account's pet and Collar session, then opens the landing page", () => {
  const settings = read("components/account-settings.tsx");
  assert.match(settings, /auth\.signOut\(\{ scope: "local" \}\)/);
  assert.match(settings, /document\.cookie = clearRememberedPetCookie\(\)/);
  assert.match(settings, /clearCollarSession\(browserSessionStorage\(\)\)/);
  assert.match(settings, /window\.location\.assign\("\/"\)/);
});

// ---------------------------------------------------------------------------
// Free Polaroid notice
// ---------------------------------------------------------------------------

test("the signed-in owner's Free Polaroid notice opens this pet's Polaroid, not the guest trial", () => {
  const notice = read("components/free-polaroid-notice.tsx");
  assert.doesNotMatch(notice, /href="\/try"/);
  assert.match(notice, /<Link href=\{withBack\(polaroidHrefFromArchive\(petId\)\)\}/);
  // Shown only to the signed-in owner of the pet.
  assert.match(read("components/living-home.tsx"), /\{signedIn && petId && !shared \? <div className="mt-4"><FreePolaroidNotice petId=\{petId\} \/>/);
  // The guest trial itself is unchanged.
  assert.match(read("components/free-trial-start.tsx"), /href="\/try"/);
});

test("authentication preserves choose deep links and partner return destinations", () => {
  for (const path of ["/choose?pet=123", "/choose?partner=clinic&ch=memorial", "/choose#details"]) {
    assert.equal(continueAfterAuth(path), path);
  }
});
