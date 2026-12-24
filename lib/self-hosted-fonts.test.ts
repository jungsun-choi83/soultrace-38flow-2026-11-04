import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const root = "fonts/google";
const families = readdirSync(root);
const cssOf = (family: string) => readFileSync(`${root}/${family}/${family}.module.css`, "utf8");

test("fonts are served from the project, never fetched from Google", () => {
  for (const file of ["app/layout.tsx", "components/generated-letter-fonts.ts"]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /next\/font\/google/);
  }
  for (const family of families) assert.doesNotMatch(cssOf(family), /https?:/);
});

test("every font file is present, used and licensed", () => {
  for (const family of families) {
    const used = [...cssOf(family).matchAll(/url\("\.\/([^"]+)"\)/g)].map((match) => match[1]).sort();
    const present = readdirSync(`${root}/${family}`).filter((name) => name.endsWith(".woff2")).sort();
    assert.deepEqual(used, present, family);
    assert.ok(existsSync(`${root}/${family}/OFL.txt`), family);
  }
  const preload = readFileSync("fonts/preload.ts", "utf8");
  for (const [, file] of preload.matchAll(/new URL\("\.\/([^"]+)"/g)) assert.ok(existsSync(`fonts/${file}`), file);
});

test("each Korean font declares every Hangul syllable at every weight", () => {
  for (const family of ["Noto_Serif_KR", "Noto_Sans_KR", "Nanum_Myeongjo", "Nanum_Pen_Script", "Gowun_Dodum"]) {
    const byWeight = new Map<string, Set<number>>();
    for (const [, face] of cssOf(family).matchAll(/@font-face \{([^}]*)\}/g)) {
      const range = /unicode-range: ([^;]+);/.exec(face)?.[1];
      if (!range) continue;
      const weight = /font-weight: ([^;]+);/.exec(face)?.[1] ?? "";
      const covered = byWeight.get(weight) ?? new Set<number>();
      byWeight.set(weight, covered);
      for (const part of range.split(",")) {
        const [start, end = start] = part.trim().slice(2).split("-").map((hex) => Number.parseInt(hex, 16));
        for (let code = start; code <= end; code += 1) covered.add(code);
      }
    }
    assert.ok(byWeight.size > 0, family);
    for (const [weight, covered] of byWeight) {
      for (let code = 0xac00; code <= 0xd7a3; code += 1) assert.ok(covered.has(code), `${family} ${weight} U+${code.toString(16)}`);
    }
  }
});
