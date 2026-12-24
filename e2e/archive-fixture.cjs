// Local-only Supabase double for the child process launched by artwork-archive.mjs.
if (process.env.ARCHIVE_FIXTURE !== "local-playwright" || !process.argv.includes("127.0.0.1")) {
  throw Error("Run via e2e/artwork-archive.mjs");
}
const fs = require("node:fs");
const nativeFetch = global.fetch;
const uuid = n => String(n).repeat(8) + "-1111-4111-8111-111111111111";
const owner = uuid(9);
const pets = [1, 2, 3].map(n => ({
  pet_id: uuid(n), pet_name: "Maple", life_status: n === 2 ? "memorial" : "living",
  species: "dog", owner_user_id: n === 3 ? uuid(8) : owner,
}));
const job = "a".repeat(64);
const images = [4, 5, 6].map(n => ({
  result_id: uuid(n), pet_id: uuid(n === 6 ? 2 : 1), pet_name: "Maple", species: "dog",
  job_id: job, image_object_key: "seasonal-polaroid/" + job + "/result/" + "b".repeat(32) + ".jpg",
  status: "living", theme_id: n === 5 ? "halloween" : "gouache-story", costume_id: "",
  generation_metadata: n === 5 ? {} : { presentation: "composition-v1", occasionId: "sunny-window" },
  memo_line_1: "Original caption", memo_line_2: "Second", memo_line_3: "Third", memo_line_4: "Fourth",
  memo_locale: "en", created_at: "2026-12-0" + n + "T00:00:00Z",
}));
const trial = {
  pet_id: uuid(8), registered_pet_id: uuid(1), result_id: uuid(7),
  object_key: "free-trial/" + uuid(7) + ".jpg", theme: "spring-picnic", style: "felt",
  aspect_ratio: "3:4", created_at: "2026-12-07T00:00:00Z",
};
global.fetch = async (input, init) => {
  const url = new URL(input.url || input);
  const path = url.pathname;
  const q = url.searchParams;
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return nativeFetch(input, init);
  const json = value => Response.json(value);
  if (path === "/auth/v1/user") return json({ id: owner, email: "fixture@example.org" });
  if (path.endsWith("/rpc/list_shared_pets")) return json([{ pet_id: uuid(3) }]);
  if (path.endsWith("/rpc/authorize_free_trial_result")) return json(trial.object_key);
  if (path.startsWith("/storage/v1/")) return new Response(fs.readFileSync("public/images/polaroid/themes/sunny-window-felt.jpg"), { headers: { "Content-Type": "image/jpeg" } });
  const matches = row => !q.has("pet_id") || q.get("pet_id").includes(row.pet_id);
  if (path.endsWith("/soul_trace_pets")) return json(pets.filter(p => matches(p) && (!q.has("owner_user_id") || p.owner_user_id === owner)));
  if (path.endsWith("/seasonal_polaroid_results")) return json(images.filter(row => matches(row) && (!q.has("result_id") || q.get("result_id").includes(row.result_id))));
  if (path.endsWith("/soul_trace_submissions")) return json(matches(images[0]) ? [{
    submission_id: uuid(8), letter_title: "Dear Maple", generated_letter: "A full letter for Maple.",
    created_at: "2026-12-08T00:00:00Z", generation_locale: "en",
  }] : []);
  if (path.endsWith("/free_trial_pets") || path.endsWith("/free_trial_results")) {
    if (q.get("owner_user_id") !== "eq." + owner || q.get("guest_session_hash") !== "is.null") return json([]);
    if (path.endsWith("/free_trial_pets")) return json(!q.has("registered_pet_id") || q.get("registered_pet_id").includes(uuid(1))
      ? [{ ...trial, pet_name: "Maple", life_status: "living" }] : []);
    return json([trial, { ...trial, registered_pet_id: uuid(2), result_id: uuid(2), object_key: "free-trial/" + uuid(2) + ".jpg" },
      { ...trial, result_id: uuid(1), object_key: null }]);
  }
  return json([]);
};
