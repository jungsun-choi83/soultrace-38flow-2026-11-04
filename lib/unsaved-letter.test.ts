import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { claimUnsavedLetter, keepUnsavedLetter, readUnsavedLetter, type UnsavedLetter } from "./unsaved-letter.ts";

type Row = Record<string, unknown>;

/** Just enough of the Supabase query builder to apply filters and updates to rows. */
function fakeDb(rows: Row[], broken = false) {
  const from = () => {
    const filters: ((row: Row) => boolean)[] = [];
    let patch: Row | null = null;
    const run = () => {
      if (broken) return { data: null, error: { message: "down" } };
      const hit = rows.filter((row) => filters.every((filter) => filter(row)));
      if (patch) for (const row of hit) Object.assign(row, patch);
      return { data: hit.map((row) => ({ ...row })), error: null };
    };
    const query = {
      select: () => query,
      update: (values: Row) => { patch = values; return query; },
      eq: (key: string, value: unknown) => { filters.push((row) => row[key] === value); return query; },
      in: (key: string, values: unknown[]) => { filters.push((row) => values.includes(row[key])); return query; },
      not: (path: string) => {
        const [column, key] = path.split("->");
        filters.push((row) => (row[column] as Row | null)?.[key] != null);
        return query;
      },
      maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(run()).then(resolve),
    };
    return query;
  };
  return { from } as never;
}

const KEY = { idempotencyKey: "job", requestHash: "hash" };
const LETTER: UnsavedLetter = {
  letterId: "11111111-1111-4111-8111-111111111111",
  letter: "Hello.\n\nAlways here",
  letterStructure: { title: "A letter", paragraphs: ["Hello."], endingPhrase: "Always here" },
  personalityType: "Gentle friend",
  personalitySummary: "Kind.",
  personalityTags: ["kind", "calm", "warm"],
  heroImageUrl: null,
  heroImageSkipped: true,
};
const job = (attempts: number, extra: Row = {}): Row => ({
  idempotency_key: "job", request_hash: "hash", generation_kind: "letter",
  status: "processing", attempt_count: attempts, result: null, error_code: null, ...extra,
});

test("a letter that could not be saved is kept and queued for another save", async () => {
  const rows = [job(1)];
  assert.equal(await keepUnsavedLetter(fakeDb(rows), KEY, LETTER, { workerAvailable: true, now: 0 }), "queued");
  assert.equal(rows[0].status, "queued");
  assert.equal(rows[0].next_attempt_at, new Date(0).toISOString());
  assert.deepEqual(readUnsavedLetter(rows[0].result), LETTER);
});

test("after the last automatic retry, sending the same request again still finds the letter", async () => {
  for (const [attempts, workerAvailable] of [[3, true], [1, false]] as const) {
    const rows = [job(attempts)];
    assert.equal(await keepUnsavedLetter(fakeDb(rows), KEY, LETTER, { workerAvailable }), "kept");
    assert.equal(rows[0].status, "failed");
    // The worker's requeue RPC replaces the error code of a job out of retries.
    rows[0].error_code = "letter_worker_http_500";
    assert.deepEqual(await claimUnsavedLetter(fakeDb(rows), KEY, 60), LETTER);
    assert.equal(rows[0].status, "processing");
    assert.equal(await claimUnsavedLetter(fakeDb(rows), KEY, 60), null, "only one request takes it");
  }
});

test("ordinary failures, other requests and finished jobs are never treated as a kept letter", async () => {
  const kept = { unsavedLetter: LETTER };
  for (const row of [
    job(1, { status: "failed" }),
    job(1, { status: "failed", result: kept, request_hash: "other" }),
    job(1, { status: "succeeded", result: kept }),
    job(1, { status: "queued", result: kept }),
  ]) assert.equal(await claimUnsavedLetter(fakeDb([row]), KEY, 60), null);
  assert.equal(readUnsavedLetter({ unsavedLetter: { ...LETTER, letterId: "x" } }), null);
  assert.equal(readUnsavedLetter({ letter: "a normal result" }), null);
});

test("an unreachable job table reports the letter as lost instead of pretending it was kept", async () => {
  assert.equal(await keepUnsavedLetter(fakeDb([], true), KEY, LETTER, { workerAvailable: true }), "lost");
  assert.equal(await keepUnsavedLetter(fakeDb([]), KEY, LETTER, { workerAvailable: true }), "lost");
  assert.equal(await claimUnsavedLetter(fakeDb([], true), KEY, 60), null);
});

test("the letter route saves a kept letter before admission and before any AI request", () => {
  const route = readFileSync("app/api/generate-letter/route.ts", "utf8");
  const resume = route.indexOf("if (unsavedLetter) return saveFinishedLetter(unsavedLetter);");
  assert.ok(resume > 0);
  // Ownership is decided first; allowance and OpenAI come after.
  assert.ok(route.lastIndexOf("letterMatchesSelectedPet(linkedLetterPetId, requestedPetId)") < resume);
  assert.ok(resume < route.indexOf("await acquireAiGeneration({"));
  assert.ok(resume < route.indexOf("new OpenAI({ apiKey })", resume));
  assert.doesNotMatch(route, /saveFailureResponse\(locale, saveResult\.message\)/, "database messages stay on the server");
});
