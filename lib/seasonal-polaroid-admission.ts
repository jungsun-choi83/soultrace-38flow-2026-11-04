import "server-only";

import {
  acquireAiGeneration,
  attachAiGenerationInput,
  aiGenerationIdempotencyKey,
  failAiGeneration,
  handoffAiGenerationJob,
  readAiGenerationJob,
  type AiGuardDecision,
} from "./ai-generation-guard";
import { isPolaroidComposition, keepsOriginalPolaroidScene, type SeasonalPolaroidQuestionnaire } from "./seasonal-polaroid-contract.ts";
import {
  cleanupSeasonalPolaroidInputs,
  createSeasonalPolaroidInputAttempt,
  uploadSeasonalPolaroidInputs,
  type SeasonalPolaroidInputPaths,
  type SeasonalPolaroidStorage,
} from "./seasonal-polaroid-input-storage.ts";
import { aiGenerationIdentityHash, sha256Hex } from "./ai-generation-guard";
import { createSupabaseServerClient } from "./supabase-server";
import { scheduleAiGenerationWorker } from "./ai-generation-worker-trigger";
import { seasonalPolaroidResultPath } from "./seasonal-polaroid-result-storage.ts";
import { seasonalPolaroidDeveloperTestMode } from "./seasonal-polaroid-access";
import {
  attachSeasonalPolaroidJobOwner,
  detachSeasonalPolaroidJobOwner,
} from "./seasonal-polaroid-persistence";
export type SeasonalPolaroidQueuePayload = {
  version: 1;
  /** Canonical pet selected by an authenticated owner; null for general flow. */
  petId?: string | null;
  themeId: string;
  locale: string;
  answers: {
    themeId: string;
    occasionId?: string;
    generationMode?: "preserve-original-scene";
    locale: string;
    petName: string;
    species: string;
    status: string;
    costume?: string;
    scene?: string;
    vibe?: string;
    personalities?: string[];
    habit?: string;
    customHabit?: string;
    callName?: string;
    customCallName?: string;
    personalDetail?: string;
    occasionQuestion1?: string;
    occasionQuestion2?: string;
    questionnaireVersion?: "occasion-v1" | "occasion-v2";
    generationNonce: string;
  };
  inputPhotos: { primary: string; secondary: string | null };
  resultPath: string;
  guestTrialReservationId?: string;
  guestTrialReservationVersion?: number;
  photoMetadata?: {
    primary: { name: string; contentType: "image/jpeg" | "image/png" | "image/webp" };
    secondary: { name: string; contentType: "image/jpeg" | "image/png" | "image/webp" } | null;
  };
};

function normalizedAnswers(answers: SeasonalPolaroidQuestionnaire): SeasonalPolaroidQueuePayload["answers"] {
  if (isPolaroidComposition(answers)) {
    return {
      themeId: answers.themeId,
      occasionId: answers.occasionId,
      questionnaireVersion: answers.questionnaireVersion,
      locale: answers.locale,
      petName: answers.petName.trim(),
      species: answers.species,
      status: answers.status,
      generationNonce: answers.generationNonce?.trim() ?? "",
      ...(keepsOriginalPolaroidScene(answers) ? { generationMode: "preserve-original-scene" as const } : {}),
    };
  }
  const generationMode = String(answers.generationMode ?? "").trim();
  const base = {
    themeId: String(answers.themeId).trim(),
    occasionId: String(answers.occasionId ?? "").trim(),
    locale: String(answers.locale).trim(),
    petName: answers.petName.trim(),
    species: String(answers.species).trim(),
    status: String(answers.status).trim(),
    costume: String(answers.costume).trim(),
    scene: String(answers.scene).trim(),
    vibe: String(answers.vibe).trim(),
    personalities: answers.personalities.map((value) => String(value).trim()),
    habit: String(answers.habit).trim(),
    customHabit: String(answers.customHabit ?? "").trim(),
    callName: String(answers.callName).trim(),
    customCallName: String(answers.customCallName ?? "").trim(),
    ...(answers.questionnaireVersion !== "occasion-v2" ? { personalDetail: String(answers.personalDetail ?? "").trim() } : {}),
    generationNonce: String(answers.generationNonce ?? "").trim(),
    ...(answers.questionnaireVersion === "occasion-v1" || answers.questionnaireVersion === "occasion-v2"
      ? { questionnaireVersion: answers.questionnaireVersion }
      : {}),
  };
  const result: SeasonalPolaroidQueuePayload["answers"] = base;
  if (generationMode === "preserve-original-scene") {
    result.generationMode = "preserve-original-scene";
  }
  if (String(answers.occasionQuestion1 ?? "").trim()) {
    result.occasionQuestion1 = String(answers.occasionQuestion1).trim();
  }
  if (String(answers.occasionQuestion2 ?? "").trim()) {
    result.occasionQuestion2 = String(answers.occasionQuestion2).trim();
  }
  if (String(answers.generationMode ?? "").trim() === "preserve-original-scene") {
    result.generationMode = "preserve-original-scene";
  }
  return result;
}

export async function seasonalPolaroidRequestHash(args: {
  answers: SeasonalPolaroidQuestionnaire;
  primaryBytes: Uint8Array;
  petId?: string | null;
}): Promise<string> {
  const primaryPhotoHash = await sha256Hex(args.primaryBytes);
  // The hash shape keeps the retired `secondary: null` slot so one-photo
  // requests admitted before the second upload was removed still match.
  const request = {
    answers: normalizedAnswers(args.answers),
    photos: { primary: primaryPhotoHash, secondary: null },
  };
  // Keep the exact legacy hash shape for guest/general jobs. A selected pet
  // gets its own idempotency namespace so two pets can never reuse a result.
  return sha256Hex(JSON.stringify(args.petId ? { ...request, petId: args.petId.toLowerCase() } : request));
}

export function seasonalPolaroidQueuePayload(
  answers: SeasonalPolaroidQuestionnaire,
  inputPhotos: SeasonalPolaroidInputPaths,
  photoMetadata?: SeasonalPolaroidQueuePayload["photoMetadata"],
  guestTrialReservationId?: string,
  guestTrialReservationVersion?: number,
  petId?: string | null,
): SeasonalPolaroidQueuePayload {
  const normalized = normalizedAnswers(answers);
  return {
    version: 1,
    petId: petId ?? null,
    themeId: normalized.themeId,
    locale: normalized.locale,
    answers: normalized,
    inputPhotos: { primary: inputPhotos.primary, secondary: inputPhotos.secondary },
    resultPath: seasonalPolaroidResultPath(inputPhotos.primary.split("/")[1] ?? "", inputPhotos.attemptId),
    ...(guestTrialReservationId ? { guestTrialReservationId } : {}),
    ...(guestTrialReservationVersion ? { guestTrialReservationVersion } : {}),
    ...(photoMetadata ? { photoMetadata } : {}),
  };
}

function isPhotoPath(value: unknown, jobId: string, leaf: "primary" | "secondary"): value is string {
  if (typeof value !== "string" || value.includes("..") || value.includes("\\")) return false;
  const prefix = `seasonal-polaroid/${jobId.toLowerCase()}/inputs/`;
  if (!value.startsWith(prefix)) return false;
  const parts = value.slice(prefix.length).split("/");
  return parts.length === 2 && /^[a-zA-Z0-9_-]{16,64}$/.test(parts[0]!) && parts[1] === `${leaf}.input`;
}

function photoAttemptId(value: unknown, jobId: string): string | null {
  if (typeof value !== "string") return null;
  const prefix = "seasonal-polaroid/" + jobId.toLowerCase() + "/inputs/";
  if (!value.startsWith(prefix)) return null;
  const parts = value.slice(prefix.length).split("/");
  return parts.length === 2 && /^[a-zA-Z0-9_-]{16,64}$/.test(parts[0]!) ? parts[0]! : null;
}

function isPhotoMetadata(value: unknown): value is NonNullable<SeasonalPolaroidQueuePayload["photoMetadata"]> {
  if (!value || typeof value !== "object") return false;
  const metadata = value as Partial<NonNullable<SeasonalPolaroidQueuePayload["photoMetadata"]>>;
  const valid = (photo: unknown): photo is { name: string; contentType: "image/jpeg" | "image/png" | "image/webp" } => {
    if (!photo || typeof photo !== "object") return false;
    const item = photo as { name?: unknown; contentType?: unknown };
    return typeof item.name === "string" && item.name.length > 0 && item.name.length <= 160
      && ["image/jpeg", "image/png", "image/webp"].includes(String(item.contentType));
  };
  return valid(metadata.primary) && (metadata.secondary === null || valid(metadata.secondary));
}

/**
 * Queue payloads are database data, not trusted TypeScript values. This
 * parser verifies the job-scoped private paths before the worker downloads
 * anything, while the full questionnaire validator checks option rules after
 * the photos have been materialized as Files.
 */
export function parseSeasonalPolaroidQueuePayload(
  value: unknown,
  jobId: string,
): SeasonalPolaroidQueuePayload | null {
  if (!value || typeof value !== "object" || !/^[a-f0-9]{64}$/i.test(jobId)) return null;
  const payload = value as Partial<SeasonalPolaroidQueuePayload>;
  const photos = payload.inputPhotos;
  const answers = payload.answers;
  if (
    payload.version !== 1 ||
    typeof payload.themeId !== "string" || typeof payload.locale !== "string" ||
    typeof payload.resultPath !== "string" ||
    (payload.petId !== undefined && payload.petId !== null &&
      (typeof payload.petId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.petId))) ||
    !photos || typeof photos !== "object" ||
    !isPhotoPath(photos.primary, jobId, "primary") ||
    (photos.secondary !== null && !isPhotoPath(photos.secondary, jobId, "secondary")) ||
    !answers || typeof answers !== "object" ||
    typeof answers.petName !== "string" || typeof answers.species !== "string" ||
    typeof answers.status !== "string" || typeof answers.themeId !== "string" ||
    typeof answers.locale !== "string" || (!isPolaroidComposition(answers) && !Array.isArray(answers.personalities)) ||
    (payload.photoMetadata !== undefined && !isPhotoMetadata(payload.photoMetadata))
  ) return null;
  if (payload.guestTrialReservationId !== undefined &&
    (typeof payload.guestTrialReservationId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.guestTrialReservationId))) return null;
  if (payload.guestTrialReservationVersion !== undefined &&
    (typeof payload.guestTrialReservationVersion !== "number" ||
      !Number.isInteger(payload.guestTrialReservationVersion) || payload.guestTrialReservationVersion < 1)) return null;
  if ((payload.guestTrialReservationId === undefined) !== (payload.guestTrialReservationVersion === undefined)) return null;
  if (payload.themeId !== answers.themeId || payload.locale !== answers.locale) return null;
  const primaryAttempt = photoAttemptId(photos.primary, jobId);
  if (!primaryAttempt || (photos.secondary !== null && photoAttemptId(photos.secondary, jobId) !== primaryAttempt)) return null;
  if (payload.resultPath !== seasonalPolaroidResultPath(jobId, primaryAttempt)) return null;
  return payload as SeasonalPolaroidQueuePayload;
}

/**
 * Admission sequence shared by the gated public route and isolated tests.
 * The route's server-side feature flag remains the activation control;
 * keeping the complete sequence here prevents a future caller from
 * accidentally uploading before the durable idempotency claim.
 */
export async function admitSeasonalPolaroidInternally(args: {
  request: Request;
  answers: SeasonalPolaroidQuestionnaire;
  primary: { bytes: ArrayBuffer; contentType: "image/jpeg" | "image/png" | "image/webp"; name: string };
  requestHash: string;
  /** Server-verified Supabase auth.users ID; never accept this from FormData. */
  identity?: string | null;
  /** Server-verified canonical pet ID, or null for general/guest creation. */
  petId?: string | null;
  /** Stable HMAC of the verified Supabase user ID. */
  accountHash?: string;
  /** @deprecated Cookie identity retained for legacy isolated callers only. */
  guestHash?: string;
  developerTestMode?: boolean;
}): Promise<AiGuardDecision> {
  void aiGenerationIdempotencyKey;
  const developerTestMode = args.developerTestMode === true && seasonalPolaroidDeveloperTestMode();
  const accountHash = args.accountHash ?? args.guestHash;
  if (!developerTestMode && !accountHash) return { decision: "unavailable" };

  const ownerIdentityHash = args.identity ? aiGenerationIdentityHash(args.identity) : null;
  const attachOwner = async (jobId: string): Promise<boolean> => {
    if (!args.identity || !ownerIdentityHash) return !args.identity;
    return attachSeasonalPolaroidJobOwner({
      jobId,
      ownerUserId: args.identity,
      ownerIdentityHash,
    });
  };

  const decision = await acquireAiGeneration({
    request: args.request,
    kind: "seasonal_polaroid",
    requestHash: args.requestHash,
    identity: args.identity,
    ...(developerTestMode ? { rateLimitIsolationKey: args.requestHash } : {}),
  });
  if ((decision.decision !== "acquired" && decision.decision !== "queued") || !decision.jobId) {
    return decision;
  }

  // A duplicate queued request must not upload or overwrite the first
  // attempt's objects. The RPC's idempotency result is authoritative; callers
  // should only invoke this helper for a newly admitted job.
  const jobId = decision.jobId;
  if (decision.decision === "queued") {
    const existing = await readAiGenerationJob(jobId);
    if (existing?.input_ready) {
      if (!(await attachOwner(jobId))) return { decision: "unavailable" };
      // A duplicate request can safely wake a queued job whose earlier
      // after()-trigger was missed. The queue claim RPC still owns the lease.
      scheduleAiGenerationWorker(args.request, { queuedKnown: true });
      return decision;
    }
    // A duplicate request must not race the first request while its
    // private objects are being attached. The owner will wake the worker.
    return decision;
  }
  const attempt = createSeasonalPolaroidInputAttempt(jobId);
  const supabase = createSupabaseServerClient() as SeasonalPolaroidStorage | null;
  if (!supabase) {
    await failAiGeneration("seasonal_polaroid", args.requestHash, "storage_unavailable");
    return { decision: "unavailable" };
  }
  const uploaded = await uploadSeasonalPolaroidInputs({
    storage: supabase,
    jobId,
    attemptId: attempt.attemptId,
    primary: { bytes: args.primary.bytes, contentType: args.primary.contentType },
  });
  if (!uploaded.ok) {
    await failAiGeneration("seasonal_polaroid", args.requestHash, uploaded.code);
    return { decision: "unavailable" };
  }
  // Associate the verified owner before input_ready can become true. The
  // input attachment may wake a worker immediately, so exposing the queue row
  // first would create a completion race with the owner mapping.
  if (!(await attachOwner(jobId))) {
    await cleanupSeasonalPolaroidInputs(supabase, uploaded.paths);
    await failAiGeneration("seasonal_polaroid", args.requestHash, "seasonal_owner_attach_failed");
    return { decision: "unavailable" };
  }
  const payload = seasonalPolaroidQueuePayload(args.answers, uploaded.paths, {
    primary: { name: args.primary.name, contentType: args.primary.contentType },
    secondary: null,
  }, undefined, undefined, args.petId);
  const attached = await attachAiGenerationInput({
    kind: "seasonal_polaroid",
    requestHash: args.requestHash,
    payload: payload as unknown as Record<string, unknown>,
    storagePath: uploaded.paths.primary,
    ownerIdentity: args.identity,
  });
  if (!attached) {
    await cleanupSeasonalPolaroidInputs(supabase, uploaded.paths);
    await detachSeasonalPolaroidJobOwner(jobId);
    await failAiGeneration("seasonal_polaroid", args.requestHash, "queue_input_failed");
    return { decision: "unavailable" };
  }

  if (decision.decision === "acquired") {
    const handoff = await handoffAiGenerationJob({
      kind: "seasonal_polaroid",
      requestHash: args.requestHash,
    });
    if (handoff === "unavailable") {
      // Do not blindly requeue here: a lease may have expired and been
      // claimed by another worker between the conditional update and this
      // fallback. Leaving the original lease intact lets the existing stale
      // recovery path decide ownership safely. A missed wake is likewise
      // recovered by Cron.
      scheduleAiGenerationWorker(args.request);
      return decision;
    }
  }

  // Newly admitted Seasonal work is now queued, and duplicate triggers are
  // harmless because claim_ai_generation_jobs uses row locks and leases.
  scheduleAiGenerationWorker(args.request, { queuedKnown: true });
  return decision;
}
