import assert from "node:assert/strict";
import test from "node:test";
import { nextAdoptionAnniversary } from "./living-anniversary.ts";

test("counts down to the next adoption anniversary", () => {
  assert.deepEqual(nextAdoptionAnniversary("2020-06-15", "2026-06-12"), {
    date: "2026-06-15",
    daysUntil: 3,
    yearsTogether: 6,
  });
});

test("reports an anniversary happening today", () => {
  assert.deepEqual(nextAdoptionAnniversary("2020-06-15", "2026-06-15"), {
    date: "2026-06-15",
    daysUntil: 0,
    yearsTogether: 6,
  });
});

test("returns no anniversary for missing, invalid, or future adoption dates", () => {
  assert.equal(nextAdoptionAnniversary(null, "2026-06-15"), null);
  assert.equal(nextAdoptionAnniversary("2026-02-30", "2026-06-15"), null);
  assert.equal(nextAdoptionAnniversary("2026-06-16", "2026-06-15"), null);
});

test("handles February 29 adoption dates in non-leap years", () => {
  assert.deepEqual(nextAdoptionAnniversary("2020-02-29", "2025-02-27"), {
    date: "2025-02-28",
    daysUntil: 1,
    yearsTogether: 5,
  });
});
