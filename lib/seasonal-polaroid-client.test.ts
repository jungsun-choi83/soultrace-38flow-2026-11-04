import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildSeasonalPolaroidFormData } from "./seasonal-polaroid-client.ts";

const clientSource = readFileSync("lib/seasonal-polaroid-client.ts", "utf8").replace(/\r\n/g, "\n");
const trialRoute = readFileSync("app/api/seasonal-polaroid/trial/route.ts", "utf8");
const componentSource = readFileSync("components/polaroid-entry.tsx", "utf8");

test("Seasonal client builds the backend multipart contract without photo data URLs", () => {
  const primary = new File([new Uint8Array([1, 2, 3])], "primary.webp", { type: "image/webp" });
  const form = buildSeasonalPolaroidFormData({
    themeId: "halloween",
    locale: "ko",
    petName: "Mandu",
    species: "dog",
    status: "living",
    costume: "pumpkin",
    scene: "pumpkinPatch",
    vibe: "cuteCozy",
    personalities: ["foodie", "cuddleBug"],
    habit: "toyCarrier",
    callName: "mom",
    customCallName: "",
    personalDetail: "Loves the autumn leaves",
  }, primary);

  assert.equal(form.get("themeId"), "halloween");
  assert.equal(form.has("occasionId"), false);
  assert.equal(form.get("locale"), "ko");
  assert.equal(form.get("petName"), "Mandu");
  assert.equal(form.get("personalities"), JSON.stringify(["foodie", "cuddleBug"]));
  assert.equal((form.get("primaryPhoto") as File).name, primary.name);
  assert.equal((form.get("primaryPhoto") as File).type, primary.type);
  // The optional second photo was removed: only one file field is sent.
  assert.equal(form.has("secondaryPhoto"), false);
  assert.equal(form.getAll("primaryPhoto").length, 1);
  assert.equal(form.has("photo"), false);
  assert.equal(form.has("personalDetail"), false);
});

test("the composition request sends only illustration settings even with stale questionnaire data", () => {
  const primary = new File([new Uint8Array([1, 2, 3])], "primary.webp", { type: "image/webp" });
  const form = buildSeasonalPolaroidFormData({
    themeId: "felt-doll",
    occasionId: "sunny-window",
    locale: "ko",
    petName: "Coco",
    species: "dog",
    status: "living",
    costume: "knit-scarf",
    scene: "tiny-armchair",
    vibe: "cute-cozy",
    personalities: [],
    habit: "",
    callName: "mom",
    customCallName: "",
    occasionQuestion1: "",
    occasionQuestion2: "함께한 시간이 따뜻하게 느껴져요.",
    questionnaireVersion: "occasion-v2",
  }, primary);

  assert.equal(form.get("occasionId"), "sunny-window");
  for (const key of ["habit", "personalities", "callName", "customCallName", "occasionQuestion1", "occasionQuestion2"]) {
    assert.equal(form.has(key), false, key);
  }
  assert.equal(form.get("questionnaireVersion"), "occasion-v2");
  assert.equal(form.has("personalDetail"), false);
});

test("Seasonal client forwards an optional special-day occasion", () => {
  const primary = new File([new Uint8Array([1, 2, 3])], "primary.webp", { type: "image/webp" });
  const form = buildSeasonalPolaroidFormData({
    themeId: "felt-doll",
    occasionId: "christmas-little-ghost",
    locale: "ko",
    petName: "Coco",
    species: "dog",
    status: "living",
    costume: "tiny-bell-collar",
    scene: "candle-window",
    vibe: "christmas-cozy",
    personalities: ["cuddle-bug"],
    habit: "toy-carrier",
    callName: "mom",
    customCallName: "",
    personalDetail: "",
  }, primary);
  assert.equal(form.get("themeId"), "felt-doll");
  assert.equal(form.get("occasionId"), "christmas-little-ghost");
});

test("canonical Pet ID is optional for guest requests and travels separately from prompt answers", () => {
  const primary = new File([new Uint8Array([1, 2, 3])], "primary.webp", { type: "image/webp" });
  const answers = {
    themeId: "halloween", locale: "en", petName: "Bubu", species: "dog", status: "living",
    costume: "pumpkin", scene: "pumpkinPatch", vibe: "cuteCozy", personalities: ["foodie"], habit: "", callName: "mom",
  };
  const guestForm = buildSeasonalPolaroidFormData(answers, primary);
  const petForm = buildSeasonalPolaroidFormData(answers, primary, "11111111-1111-4111-8111-111111111111");
  assert.equal(guestForm.has("petId"), false);
  assert.equal(petForm.get("petId"), "11111111-1111-4111-8111-111111111111");
  assert.doesNotMatch(JSON.stringify(answers), /petId/);
  assert.match(clientSource, /value\.petId !== undefined/);
});

test("Seasonal status capability is transported in a request header, not the query string", () => {
  assert.match(clientSource, /x-soul-trace-seasonal-capability/);
  assert.doesNotMatch(clientSource, /capability: session\.capability/);
});

test("private image retrieval uses the session signal and short-lived token headers", () => {
  assert.match(clientSource, /x-soul-trace-seasonal-image-token/);
  assert.match(clientSource, /signal,\n\s*cache: "no-store"/);
  assert.match(clientSource, /URL\.createObjectURL\(blob\)/);
});

test("developer trial status is explicitly unlimited and the UI does not show a counter", () => {
  assert.match(trialRoute, /limit: "unlimited"/);
  assert.match(trialRoute, /remaining: null/);
  assert.match(componentSource, /developerUnlimited/);
  assert.doesNotMatch(componentSource, /developer_budget_exhausted/);
});
