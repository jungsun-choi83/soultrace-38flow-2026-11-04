import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { petCreationContinuePath } from "./auth-redirect.ts";
import { dashboardHomePath, letterRouteForPetStatus, pickPetForCreate } from "./entry-branch.ts";
import { lifeStatusFromPolaroidStatus, polaroidStatusFromLifeStatus } from "./seasonal-polaroid-pet.ts";
import { storyTabHrefs } from "./story-tabs.ts";
import { letterModePath } from "./letter-mode.ts";
import {
  isServiceChannelCompatible,
  parseServiceChannel,
  serviceChannelConflictsWithPet,
  serviceChannelMode,
  type ServiceChannel,
} from "./service-channel.ts";

const LIVING = { petId: "11111111-1111-4111-8111-111111111111", lifeStatus: "living" as const };
const MEMORIAL = { petId: "22222222-2222-4222-8222-222222222222", lifeStatus: "memorial" as const };
const UNSPECIFIED = { petId: "33333333-3333-4333-8333-333333333333", lifeStatus: "unspecified" as const };

const polaroidEntry = readFileSync("components/polaroid-entry.tsx", "utf8");
const createPage = readFileSync("app/create/page.tsx", "utf8");
const livingPage = readFileSync("app/living/page.tsx", "utf8");
const memorialPage = readFileSync("app/memorial/page.tsx", "utf8");
const guard = readFileSync("lib/letter-route-guard.ts", "utf8");
const profileForm = readFileSync("components/pet-profile-form.tsx", "utf8");
const letterFlow = readFileSync("components/soul-trace-flow.tsx", "utf8");

test("living pet only: Create opens that pet, on any requested branch only if it matches", () => {
  assert.equal(pickPetForCreate([LIVING], null), LIVING);
  assert.equal(pickPetForCreate([LIVING], "living"), LIVING);
  assert.equal(pickPetForCreate([LIVING], "memorial"), null);
  assert.equal(dashboardHomePath([LIVING]), `/dashboard/living?pet=${LIVING.petId}`);
});

test("memorial pet only: Create opens that pet and never on the living branch", () => {
  assert.equal(pickPetForCreate([MEMORIAL], null), MEMORIAL);
  assert.equal(pickPetForCreate([MEMORIAL], "memorial"), MEMORIAL);
  assert.equal(pickPetForCreate([MEMORIAL], "living"), null);
  assert.equal(dashboardHomePath([MEMORIAL]), `/dashboard/memorial?pet=${MEMORIAL.petId}`);
});

test("mixed pets: a newer memorial pet is never opened for the living branch", () => {
  // Newest first, as the owner list is ordered.
  const pets = [MEMORIAL, LIVING];
  assert.equal(pickPetForCreate(pets, "living"), LIVING);
  assert.equal(pickPetForCreate(pets, "memorial"), MEMORIAL);
  // With no branch, mixed statuses open no pet rather than the newest one.
  assert.equal(pickPetForCreate(pets, null), null);
  assert.equal(pickPetForCreate([UNSPECIFIED, LIVING], null), UNSPECIFIED);
  assert.equal(pickPetForCreate([], "living"), null);
});

test("/create picks a pet with the branch instead of the newest pet of any status", () => {
  assert.match(createPage, /pickPetForCreate\(pets, branch\)/);
  assert.doesNotMatch(createPage, /pickOwnedPet\(supabase, user\.id\)/);
});

test("newly registered pet: the saved status, not the starting link, picks the flow", () => {
  assert.equal(petCreationContinuePath("/memorial", LIVING.petId, "living"), `/living?petId=${LIVING.petId}`);
  assert.equal(petCreationContinuePath("/living", MEMORIAL.petId, "memorial"), `/memorial?petId=${MEMORIAL.petId}`);
  assert.equal(petCreationContinuePath("/living", LIVING.petId, "living"), `/living?petId=${LIVING.petId}`);
  assert.equal(
    petCreationContinuePath("/polaroid?branch=memorial", LIVING.petId, "living"),
    `/polaroid?branch=living&petId=${LIVING.petId}`,
  );
  assert.equal(petCreationContinuePath("/polaroid", LIVING.petId, "living"), `/polaroid?petId=${LIVING.petId}`);
  // An old pet id in the link is replaced by the new one; other values are kept.
  assert.equal(
    petCreationContinuePath(`/memorial?pet=${MEMORIAL.petId}&lang=en`, LIVING.petId, "living"),
    `/living?lang=en&petId=${LIVING.petId}`,
  );
  // A partner channel that agrees with the saved status is kept; one naming the
  // other flow is dropped (pet status wins), keeping the partner code.
  assert.equal(petCreationContinuePath("/living?ch=pension&p=PART-1", LIVING.petId, "living"), `/living?ch=pension&p=PART-1&petId=${LIVING.petId}`);
  assert.equal(petCreationContinuePath("/living?ch=hospital&p=PART-1", MEMORIAL.petId, "memorial"), `/memorial?p=PART-1&petId=${MEMORIAL.petId}`);
  assert.equal(petCreationContinuePath("/memorial?ch=funeral&p=PART-2", LIVING.petId, "living"), `/living?p=PART-2&petId=${LIVING.petId}`);
  // Without a confirmed status the previous behaviour is unchanged.
  assert.equal(petCreationContinuePath("/memorial", LIVING.petId), `/memorial?petId=${LIVING.petId}`);
  assert.equal(petCreationContinuePath("/memorial", LIVING.petId, "unspecified"), `/memorial?petId=${LIVING.petId}`);
  assert.equal(petCreationContinuePath("/dashboard", LIVING.petId, "living"), null);
  assert.equal(petCreationContinuePath("/my-polaroids?claimed=1", LIVING.petId, "living"), `/my-polaroids?claimed=1&petId=${LIVING.petId}`);
  assert.match(profileForm, /petCreationContinuePath\(continueTo, saved\.petId, savedStatus\)/);
});

test("Home, Create, and Polaroid: Polaroid tabs keep the selected pet and its status", () => {
  assert.equal(lifeStatusFromPolaroidStatus("living"), "living");
  assert.equal(lifeStatusFromPolaroidStatus("passed"), "memorial");
  assert.equal(lifeStatusFromPolaroidStatus(""), null);
  for (const pet of [LIVING, MEMORIAL]) {
    assert.equal(lifeStatusFromPolaroidStatus(polaroidStatusFromLifeStatus(pet.lifeStatus)), pet.lifeStatus);
  }
  const living = storyTabHrefs(LIVING.petId, true, lifeStatusFromPolaroidStatus("living"));
  assert.equal(living.home, `/dashboard/living?pet=${LIVING.petId}`);
  assert.equal(living.create, `/create?pet=${LIVING.petId}&branch=living`);
  const memorial = storyTabHrefs(MEMORIAL.petId, true, lifeStatusFromPolaroidStatus("passed"));
  assert.equal(memorial.home, `/dashboard/memorial?pet=${MEMORIAL.petId}`);
  assert.equal(memorial.create, `/create?pet=${MEMORIAL.petId}&branch=memorial`);

  assert.doesNotMatch(polaroidEntry, /storyTabProps\(petFirstCopy\(lang\), null\)/);
  assert.match(polaroidEntry, /storyTabProps\(petFirstCopy\(lang\), selectedPet\?\.petId \?\? null, true, lifeStatusFromPolaroidStatus\(status\)\)/);
  assert.match(polaroidEntry, /storyTabProps\(petFirstCopy\(lang\), petId, true, lifeStatusFromPolaroidStatus\(status\)\)/);
});

test("direct access to the wrong letter route moves to the pet's own route with its query", () => {
  assert.equal(letterRouteForPetStatus("memorial", "living", { petId: LIVING.petId }), `/living?petId=${LIVING.petId}`);
  assert.equal(letterRouteForPetStatus("living", "memorial", { petId: MEMORIAL.petId, lang: "en" }), `/memorial?petId=${MEMORIAL.petId}&lang=en`);
  assert.equal(letterRouteForPetStatus("living", "living", { petId: LIVING.petId }), null);
  assert.equal(letterRouteForPetStatus("memorial", "memorial", { petId: MEMORIAL.petId }), null);
  assert.equal(letterRouteForPetStatus("memorial", "unspecified", { petId: UNSPECIFIED.petId }), null);
  assert.equal(letterRouteForPetStatus("memorial", null, { petId: LIVING.petId }), null);

  assert.match(livingPage, /redirectLetterToPetStatus\("living", params\)/);
  assert.match(memorialPage, /redirectLetterToPetStatus\("memorial", params\)/);
  assert.ok(livingPage.indexOf("redirectLetterToPetStatus(") < livingPage.indexOf("<SoulTraceFlow"));
  assert.ok(memorialPage.indexOf("redirectLetterToPetStatus(") < memorialPage.indexOf("<SoulTraceFlow"));
  // Only the signed-in owner's pet is read, and partner-channel links are checked too.
  assert.match(guard, /import "server-only"/);
  assert.match(guard, /selectOwnedPet\(supabase, user\.id, petId\)/);
  assert.doesNotMatch(guard, /params\.ch !== undefined/);
  assert.doesNotMatch(guard, /createSupabaseServerClient/);
});

test("partner channel versus pet status: the pet wins and only ch is dropped", () => {
  assert.equal(serviceChannelConflictsWithPet("hospital", "memorial"), true);
  assert.equal(serviceChannelConflictsWithPet("funeral", "living"), true);
  assert.equal(serviceChannelConflictsWithPet("pension", "living"), false);
  assert.equal(serviceChannelConflictsWithPet("funeral", "memorial"), false);
  for (const ignored of [undefined, null, "", "unknown", ["pension", "funeral"]]) {
    assert.equal(serviceChannelConflictsWithPet(ignored, "living"), false);
    assert.equal(serviceChannelConflictsWithPet(ignored, "memorial"), false);
  }

  // Wrong route and conflicting channel.
  assert.equal(
    letterRouteForPetStatus("living", "memorial", { ch: "hospital", p: "PART-1", petId: MEMORIAL.petId }),
    `/memorial?p=PART-1&petId=${MEMORIAL.petId}`,
  );
  // Right route but conflicting channel: still drop ch, or the channel redirect leaves.
  assert.equal(
    letterRouteForPetStatus("memorial", "memorial", { ch: "pension", p: "PART-1", petId: MEMORIAL.petId }),
    `/memorial?p=PART-1&petId=${MEMORIAL.petId}`,
  );
  // An agreeing channel is untouched.
  assert.equal(letterRouteForPetStatus("living", "living", { ch: "grooming", p: "PART-1", petId: LIVING.petId }), null);
  assert.equal(
    letterRouteForPetStatus("memorial", "living", { ch: "grooming", petId: LIVING.petId }),
    `/living?ch=grooming&petId=${LIVING.petId}`,
  );
  // An unconfirmed status leaves the partner flow alone.
  assert.equal(letterRouteForPetStatus("living", "unspecified", { ch: "hospital", petId: UNSPECIFIED.petId }), null);
});

/** Both browser redirects, exactly as the letter flow applies them on each page load. */
function nextLetterUrl(url: URL, petStatus: "living" | "memorial" | null): URL | null {
  const mode = url.pathname === "/memorial" ? "memorial" : "living";
  const channel = parseServiceChannel(url.searchParams.get("ch"));
  if (channel && !isServiceChannelCompatible(channel, mode)) {
    const next = new URL(url);
    next.pathname = letterModePath(serviceChannelMode(channel));
    return next;
  }
  if (!petStatus) return null;
  const conflict = serviceChannelConflictsWithPet(channel, petStatus);
  if (petStatus === mode && !conflict) return null;
  const next = new URL(url);
  next.pathname = letterModePath(petStatus);
  if (conflict) next.searchParams.delete("ch");
  return next;
}

test("no partner-channel and pet-status combination loops, and partner codes survive", () => {
  for (const route of ["/living", "/memorial"]) {
    for (const ch of ["pension", "grooming", "hospital", "funeral", null]) {
      for (const petStatus of ["living", "memorial", null] as const) {
        let url = new URL(`https://example.test${route}?p=PART-1&petId=${LIVING.petId}${ch ? `&ch=${ch}` : ""}`);
        let hops = 0;
        for (let next = nextLetterUrl(url, petStatus); next; next = nextLetterUrl(url, petStatus)) {
          url = next;
          hops += 1;
          assert.ok(hops <= 2, `${route} ch=${ch} pet=${petStatus} keeps redirecting`);
        }
        assert.equal(url.searchParams.get("p"), "PART-1");
        if (petStatus) {
          assert.equal(url.pathname, `/${petStatus}`, `${route} ch=${ch} pet=${petStatus}`);
          const channel = parseServiceChannel(ch);
          const agrees = channel !== null && serviceChannelMode(channel) === petStatus;
          assert.equal(url.searchParams.get("ch"), agrees ? ch : null);
        } else if (ch) {
          // Without a pet status, the partner channel decides as before.
          assert.equal(url.pathname, letterModePath(serviceChannelMode(ch as ServiceChannel)));
          assert.equal(url.searchParams.get("ch"), ch);
        }
      }
    }
  }
});

test("the letter flow's own redirect drops only a conflicting ch, keeping the channel rule", () => {
  assert.match(letterFlow, /serviceChannelConflictsWithPet\(serviceChannel, savedMode\)/);
  assert.match(letterFlow, /if \(channelConflict\) destination\.searchParams\.delete\("ch"\)/);
  assert.match(letterFlow, /destination\.pathname = letterModePath\(serviceChannelMode\(serviceChannel\)\)/);
});

test("letter flow tabs keep the selected pet and the letter's branch", () => {
  assert.doesNotMatch(letterFlow, /storyTabProps\(tabs, null\)/);
  assert.match(letterFlow, /storyTabProps\(tabs, tabPetId, authSession\.status === "authenticated", mode\)/);
  assert.match(letterFlow, /\[result\?\.petId, initialPetId\]/);
  assert.equal((letterFlow.match(/<StoryTabbar current="create" \{\.\.\.letterTabs\} \/>/g) ?? []).length, 2);
  // An owner of both pets stays on the living pet from a living letter, and vice versa.
  const fromLiving = storyTabHrefs(LIVING.petId, true, "living");
  assert.equal(fromLiving.home, `/dashboard/living?pet=${LIVING.petId}`);
  assert.equal(fromLiving.create, `/create?pet=${LIVING.petId}&branch=living`);
  const fromMemorial = storyTabHrefs(MEMORIAL.petId, true, "memorial");
  assert.equal(fromMemorial.home, `/dashboard/memorial?pet=${MEMORIAL.petId}`);
  assert.equal(fromMemorial.create, `/create?pet=${MEMORIAL.petId}&branch=memorial`);
  // A guest letter without a pet keeps its branch instead of always opening the living home.
  assert.equal(storyTabHrefs(null, false, "memorial").home, "/dashboard/memorial");
});
