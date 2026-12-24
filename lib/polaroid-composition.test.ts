import assert from "node:assert/strict";
import test from "node:test";

import {
  cropToAspect,
  parsePolaroidComposition,
  POLAROID_ASPECT_RATIOS,
  POLAROID_OUTPUT_SIZES,
} from "./polaroid-composition.ts";

test("automatic composition remains the safe default and ratios are validated", () => {
  const parsed = parsePolaroidComposition(new FormData());
  assert.deepEqual(parsed, { mode: "automatic", aspectRatio: "3:4", x: 0.5, y: 0.72, scale: 1 });
  for (const ratio of POLAROID_ASPECT_RATIOS) {
    const form = new FormData();
    form.set("aspectRatio", ratio);
    assert.equal(parsePolaroidComposition(form)?.aspectRatio, ratio);
  }
  const invalid = new FormData();
  invalid.set("aspectRatio", "16:9");
  assert.equal(parsePolaroidComposition(invalid), null);
});

test("manual composition validates bounds while accepting the supplied controls", () => {
  const form = new FormData();
  form.set("compositionMode", "manual");
  form.set("aspectRatio", "4:5");
  form.set("compositionX", "0.63");
  form.set("compositionY", "0.68");
  form.set("compositionScale", "1.25");
  assert.deepEqual(parsePolaroidComposition(form), {
    mode: "manual", aspectRatio: "4:5", x: 0.63, y: 0.68, scale: 1.25,
  });
  form.set("compositionScale", "2");
  assert.equal(parsePolaroidComposition(form), null);
});

test("API output dimensions are exact ratios and meet the image API size constraints", () => {
  assert.deepEqual(POLAROID_OUTPUT_SIZES, {
    "3:4": { width: 1152, height: 1536 },
    "1:1": { width: 1024, height: 1024 },
    "4:5": { width: 1024, height: 1280 },
  });
  for (const ratio of POLAROID_ASPECT_RATIOS) {
    const { width, height } = POLAROID_OUTPUT_SIZES[ratio];
    assert.equal(width % 16, 0);
    assert.equal(height % 16, 0);
    assert.ok(width * height >= 655_360);
  }
});

test("background plate center crop matches all selected output ratios", () => {
  const width = 1536;
  const height = 1024;
  for (const ratio of POLAROID_ASPECT_RATIOS) {
    const crop = cropToAspect(width, height, ratio);
    const expected = POLAROID_OUTPUT_SIZES[ratio];
    assert.ok(Math.abs(crop.width / crop.height - expected.width / expected.height) < 0.001);
    assert.equal(crop.left + crop.width <= width, true);
    assert.equal(crop.top + crop.height <= height, true);
  }
});
