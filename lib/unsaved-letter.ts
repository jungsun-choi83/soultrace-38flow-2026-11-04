import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A finished letter whose save failed.
 *
 * The letter has already been paid for, so it stays on its own generation job
 * and only the save is tried again: by the queue worker, or when the same
 * request is sent again. No new AI request is made and no allowance is used.
 */
export type UnsavedLetter = {
  letterId: string;
  letter: string;
  letterStructure: { title: string; paragraphs: string[]; endingPhrase: string };
  personalityType: string;
  personalitySummary: string;
  personalityTags: unknown;
  heroImageUrl: string | null;
  heroImageSkipped: boolean;
};

type JobKey = { idempotencyKey: string; requestHash: string };

/** Same retry budget as `requeue_ai_generation_job`. */
export const UNSAVED_LETTER_MAX_ATTEMPTS = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function readUnsavedLetter(result: unknown): UnsavedLetter | null {
  const value = (result as { unsavedLetter?: unknown } | null | undefined)?.unsavedLetter as Partial<UnsavedLetter> | undefined;
  const structure = value?.letterStructure;
  if (
    !value || typeof value.letterId !== "string" || !UUID.test(value.letterId) ||
    typeof value.letter !== "string" || !value.letter.trim() ||
    typeof value.personalityType !== "string" || typeof value.personalitySummary !== "string" ||
    !structure || typeof structure.title !== "string" || typeof structure.endingPhrase !== "string" ||
    !Array.isArray(structure.paragraphs) || !structure.paragraphs.every((item) => typeof item === "string")
  ) return null;
  return {
    letterId: value.letterId,
    letter: value.letter,
    letterStructure: structure,
    personalityType: value.personalityType,
    personalitySummary: value.personalitySummary,
    personalityTags: value.personalityTags,
    heroImageUrl: typeof value.heroImageUrl === "string" ? value.heroImageUrl : null,
    heroImageSkipped: value.heroImageSkipped === true,
  };
}

/**
 * Keeps the letter on its job.
 * - `queued`: the worker will try the save again.
 * - `kept`: no automatic retry is left (or no worker is set up); sending the same request again retries the save.
 * - `lost`: the job could not be updated either.
 */
export async function keepUnsavedLetter(
  supabase: SupabaseClient,
  job: JobKey,
  letter: UnsavedLetter,
  { workerAvailable, now = Date.now() }: { workerAvailable: boolean; now?: number },
): Promise<"queued" | "kept" | "lost"> {
  try {
    const current = await supabase
      .from("ai_generation_jobs")
      .select("attempt_count")
      .eq("idempotency_key", job.idempotencyKey)
      .eq("request_hash", job.requestHash)
      .maybeSingle();
    const attempts = current.data?.attempt_count;
    if (current.error || typeof attempts !== "number") return "lost";
    const retry = workerAvailable && attempts < UNSAVED_LETTER_MAX_ATTEMPTS;
    const at = new Date(now).toISOString();
    const { data, error } = await supabase
      .from("ai_generation_jobs")
      .update({
        status: retry ? "queued" : "failed",
        result: { unsavedLetter: letter },
        error_code: retry ? null : "persistence_failed",
        last_error: "persistence_failed",
        lease_expires_at: null,
        // The first retry is immediate; the next one gives an outage time to pass.
        next_attempt_at: retry ? new Date(now + (attempts > 1 ? 30_000 : 0)).toISOString() : null,
        updated_at: at,
        completed_at: retry ? null : at,
      })
      .eq("idempotency_key", job.idempotencyKey)
      .eq("request_hash", job.requestHash)
      .eq("generation_kind", "letter")
      .in("status", ["pending", "processing"])
      .select("idempotency_key");
    if (error || !data?.length) return "lost";
    return retry ? "queued" : "kept";
  } catch {
    return "lost";
  }
}

/**
 * Takes over a kept letter when its request is sent again. The status condition
 * lets only one request take it; everything else follows normal admission.
 */
export async function claimUnsavedLetter(
  supabase: SupabaseClient,
  job: JobKey,
  leaseSeconds: number,
  now = Date.now(),
): Promise<UnsavedLetter | null> {
  try {
    const { data, error } = await supabase
      .from("ai_generation_jobs")
      .update({
        status: "processing",
        lease_expires_at: new Date(now + leaseSeconds * 1000).toISOString(),
        next_attempt_at: null,
        updated_at: new Date(now).toISOString(),
        completed_at: null,
      })
      .eq("idempotency_key", job.idempotencyKey)
      .eq("request_hash", job.requestHash)
      .eq("generation_kind", "letter")
      .eq("status", "failed")
      // Not `error_code`: the worker overwrites it when its last retry fails.
      .not("result->unsavedLetter", "is", null)
      .select("result");
    return error ? null : readUnsavedLetter(data?.[0]?.result);
  } catch {
    return null;
  }
}
