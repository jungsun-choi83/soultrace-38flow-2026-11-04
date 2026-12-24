import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";
import test from "node:test";
import sharp from "sharp";

const testLoader = `
  export async function resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: "data:text/javascript,export default {}", shortCircuit: true };
    }
    if (specifier === "@/lib/supabase-server") {
      return {
        url: "data:text/javascript,export function createSupabaseServerClient() { throw new Error('not used') }",
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  }
`;
register(`data:text/javascript,${encodeURIComponent(testLoader)}`, import.meta.url);
const { buildTrialPolaroidPrompt, generateTrialPolaroidImage, TRIAL_THEME_IDS } = await import("./trial-polaroid-ai.ts");
const { POLAROID_ASPECT_RATIOS, POLAROID_OUTPUT_SIZES } = await import("./polaroid-composition.ts");

async function tinyJpeg() {
  return sharp({ create: { width: 64, height: 64, channels: 3, background: "#d8cbb8" } }).jpeg().toBuffer();
}

test("trial prompt restyles the pet into the plate and forbids a pasted photo", () => {
  for (const theme of TRIAL_THEME_IDS) {
    const prompt = buildTrialPolaroidPrompt("gouache-story", theme);
    assert.match(prompt, /pasted|cutout photograph/i);
    assert.match(prompt, /first image is the real pet/i);
    assert.match(prompt, /second image is the finished background/i);
    assert.match(prompt, /choose one species-appropriate pose/i);
    assert.match(prompt, /do not copy the reference photo's pose/i);
    assert.match(prompt, /do not force the pet to face the camera/i);
    assert.match(prompt, /AUTOMATIC COMPOSITION: Use this scene's preset placement/i);
    assert.match(prompt, /preserve this individual pet: breed and build, coat colors and markings/i);
    assert.doesNotMatch(prompt, /must look like a new real photograph/i);
    assert.doesNotMatch(prompt, /Do not beautify/i);
  }
  assert.match(buildTrialPolaroidPrompt("gouache-story", "christmas-village"), /gouache/i);
  assert.match(buildTrialPolaroidPrompt("felt-doll", "spring-picnic"), /needle-felted wool/i);
  assert.match(buildTrialPolaroidPrompt("crayon-diary", "summer-beach"), /pastel vintage/i);
  assert.match(buildTrialPolaroidPrompt("crayon-diary", "first-snow-street"), /snow contact/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "birthday-room"), /Do not add snow/);
});

test("trial composition cues follow the selected background scene", () => {
  assert.match(buildTrialPolaroidPrompt("gouache-story", "christmas-village"), /glance toward a warmly lit shop or decorated tree/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "spring-picnic"), /look toward the blossoms or picnic basket/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "summer-beach"), /look toward the waves or distant lighthouse/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "autumn-walk"), /turned down the path or toward the lake and falling leaves/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "birthday-room"), /looking toward the birthday cake or decorations/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "first-snow-street"), /turn toward a warm window or lantern/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "summer-park"), /broad clear lawn/i);
  assert.match(buildTrialPolaroidPrompt("gouache-story", "sunny-window"), /warm patch of window light/i);
});

test("new guest scene plates and prompts cover every style combination", async () => {
  const scenes = {
    "summer-park": {
      pastel: "/images/polaroid/themes/summer-park-pastel.jpg",
      gouache: "/images/polaroid/themes/summer-park-gouache.jpg",
      felt: "/images/polaroid/themes/summer-park-felt.jpg",
    },
    "sunny-window": {
      pastel: "/images/polaroid/themes/sunny-window-pastel.jpg",
      gouache: "/images/polaroid/themes/sunny-window-gouache.jpg",
      felt: "/images/polaroid/themes/sunny-window-felt.jpg",
    },
  } as const;
  const styles = [
    { id: "crayon-diary", slug: "pastel", marker: /pastel vintage/i },
    { id: "gouache-story", slug: "gouache", marker: /hand-painted gouache/i },
    { id: "felt-doll", slug: "felt", marker: /needle-felted wool/i },
  ] as const;
  const themeSceneSource = readFileSync("components/trial-theme-scene.tsx", "utf8");
  const seen: Array<{ image: unknown; prompt: string }> = [];
  const fixture = await tinyJpeg();
  const openai = {
    images: {
      edit: async (body: { image: unknown; prompt: string }) => {
        seen.push(body);
        return { data: [{ b64_json: fixture.toString("base64") }], usage: undefined };
      },
    },
  };
  const pet = { bytes: Uint8Array.from([1]).buffer, name: "pet.jpg", type: "image/jpeg" };

  for (const [theme, platePaths] of Object.entries(scenes)) {
    for (const style of styles) {
      const platePath = platePaths[style.slug];
      assert.ok(existsSync(`public${platePath}`), `${platePath} must exist`);
      assert.ok(themeSceneSource.includes(`"${style.id}": "${platePath}"`), `${theme}/${style.slug} must map to its matching plate`);
      const prompt = buildTrialPolaroidPrompt(style.id, theme as typeof TRIAL_THEME_IDS[number]);
      assert.match(prompt, style.marker);
      assert.match(prompt, theme === "summer-park" ? /open green grass in the foreground/i : /open sunlit rug and floor/i);

      const composition = { mode: "manual" as const, aspectRatio: "3:4" as const, x: 0.61, y: 0.7, scale: 1.2 };
      const generated = await generateTrialPolaroidImage({
        openai: openai as never,
        pet,
        plate: { bytes: Uint8Array.from([2]).buffer, name: `${theme}-${style.slug}.jpg`, type: "image/jpeg" },
        style: style.id,
        theme: theme as typeof TRIAL_THEME_IDS[number],
        composition,
      });
      const metadata = await sharp(Buffer.from(generated.imageBase64!, "base64")).metadata();
      assert.deepEqual({ width: metadata.width, height: metadata.height }, POLAROID_OUTPUT_SIZES[composition.aspectRatio]);
    }
  }

  assert.equal(seen.length, 6);
  for (const call of seen) {
    assert.ok(Array.isArray(call.image));
    assert.equal((call.image as unknown[]).length, 2);
    assert.match(call.prompt, /preserve this individual pet/i);
  }
});

test("trial generation sends both references and normalizes to selected output size", async () => {
  const seen: { image: unknown; prompt: string; size: string; quality: string }[] = [];
  const openai = {
    images: {
      edit: async (body: { image: unknown; prompt: string; size: string; quality: string }) => {
        seen.push(body);
        return { data: [{ b64_json: fixture.toString("base64") }], usage: undefined };
      },
    },
  };
  const pet = { bytes: Uint8Array.from([1, 2, 3]).buffer, name: "pet.jpg", type: "image/jpeg" };
  const plate = { bytes: Uint8Array.from([4, 5, 6]).buffer, name: "plate.jpg", type: "image/jpeg" };
  const fixture = await tinyJpeg();
  const result = await generateTrialPolaroidImage({
    openai: openai as never,
    pet,
    plate,
    style: "felt-doll",
    theme: "christmas-village",
  });
  assert.ok(result.imageBase64);
  assert.equal(seen.length, 1);
  assert.ok(Array.isArray(seen[0]?.image));
  assert.equal((seen[0]?.image as unknown[]).length, 2);
  assert.equal(seen[0]?.size, "1152x1536");
  assert.equal(seen[0]?.quality, "high");
  assert.match(seen[0]?.prompt ?? "", /needle-felted wool/i);
  const metadata = await sharp(Buffer.from(result.imageBase64!, "base64")).metadata();
  assert.deepEqual({ width: metadata.width, height: metadata.height }, POLAROID_OUTPUT_SIZES["3:4"]);
});

test("automatic and manual composition generate the selected dimensions for all three ratios", async () => {
  const fixture = await tinyJpeg();
  const calls: Array<{ size: string; prompt: string }> = [];
  const openai = {
    images: {
      edit: async (body: { size: string; prompt: string }) => {
        calls.push(body);
        return { data: [{ b64_json: fixture.toString("base64") }], usage: undefined };
      },
    },
  };
  const pet = { bytes: fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength), name: "pet.jpg", type: "image/jpeg" };
  const plate = { ...pet, name: "plate.jpg" };
  for (const aspectRatio of POLAROID_ASPECT_RATIOS) {
    for (const mode of ["automatic", "manual"] as const) {
      const generated = await generateTrialPolaroidImage({
        openai: openai as never, pet, plate, style: "crayon-diary", theme: "spring-picnic",
        composition: { mode, aspectRatio, x: 0.65, y: 0.68, scale: 1.2 },
      });
      assert.equal(calls.at(-1)?.size, `${POLAROID_OUTPUT_SIZES[aspectRatio].width}x${POLAROID_OUTPUT_SIZES[aspectRatio].height}`);
      assert.match(calls.at(-1)?.prompt ?? "", mode === "automatic" ? /AUTOMATIC COMPOSITION/i : /MANUAL COMPOSITION/i);
      const metadata = await sharp(Buffer.from(generated.imageBase64!, "base64")).metadata();
      assert.deepEqual({ width: metadata.width, height: metadata.height }, POLAROID_OUTPUT_SIZES[aspectRatio]);
    }
  }
  assert.equal(calls.length, 6);
});

test("seasonal polaroid generation still uses only the pet photo", () => {
  const generator = readFileSync("lib/seasonal-polaroid-ai.ts", "utf8");
  assert.match(generator, /const references = \[primary\];/);
  assert.doesNotMatch(generator, /secondary/);
});
