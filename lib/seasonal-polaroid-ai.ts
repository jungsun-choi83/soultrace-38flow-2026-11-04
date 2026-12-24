import OpenAI from "openai";

import {
  OPENAI_CHAT_OPTIONS,
} from "./ai-generation-guard.ts";
import {
  generatePetReferenceImage,
  petIdentityPreservationPrompt,
  type PetImageReference,
  type VisualMemoryImageGenerationResult,
} from "./visual-memory-ai.ts";
import {
  buildSeasonalPolaroidImagePrompt,
  buildPreserveOriginalSceneImagePrompt,
  buildSeasonalPolaroidMemoMessages,
  buildSeasonalPolaroidMemoVisionMessages,
  fallbackSeasonalPolaroidMemo,
  resolvedCallName,
  validateSeasonalPolaroidMemo,
  type SeasonalPolaroidMemoImage,
  type SeasonalPolaroidPromptAnswers,
} from "./seasonal-polaroid-prompts.ts";
import type { SeasonalPolaroidMemo } from "./seasonal-polaroid-contract.ts";
import { isMemberPolaroidArtStyle, memberPolaroidUsesTrialPlate } from "./polaroid-member-flow.ts";
import { buildTrialPolaroidPrompt, type TrialThemeId } from "./trial-polaroid-ai.ts";
import { isFreeStyle, type FreeStyle } from "./pet-free-trial.ts";

export type SeasonalPolaroidImageInput = {
  openai: OpenAI;
  answers: SeasonalPolaroidPromptAnswers;
  primary: PetImageReference;
  /** Free-trial scene plate, when the occasion matches a home free-trial theme. */
  plate?: PetImageReference | null;
  /** True when this is a preserve-original-scene mode generation. */
  preserveOriginalScene?: boolean;
};

export type SeasonalPolaroidImageGenerationResult = VisualMemoryImageGenerationResult & {
  referenceCount: 1 | 2;
  /** True when the image followed the home free-trial plate + art-style path. */
  trialStructure: boolean;
};

/** The Polaroid is generated from the primary photo, and a free-trial plate when available. */
export async function generateSeasonalPolaroidImage({
  openai,
  answers,
  primary,
  plate = null,
  preserveOriginalScene = false,
}: SeasonalPolaroidImageInput): Promise<SeasonalPolaroidImageGenerationResult> {
  const style = String(answers.themeId ?? "");
  const occasionId = String(answers.occasionId ?? "").trim();

  if (preserveOriginalScene) {
    const result = await generatePetReferenceImage({
      openai,
      references: [primary],
      prompt: buildPreserveOriginalSceneImagePrompt(answers),
      size: "1024x1024",
      logLabel: "seasonal-polaroid-preserve-original",
    });
    return { ...result, referenceCount: 1, trialStructure: false };
  }

  const useTrialStructure = Boolean(
    plate
    && isMemberPolaroidArtStyle(style)
    && isFreeStyle(style)
    && memberPolaroidUsesTrialPlate(occasionId),
  );

  if (useTrialStructure && plate) {
    const result = await generatePetReferenceImage({
      openai,
      references: [primary, plate],
      prompt: buildTrialPolaroidPrompt(style as FreeStyle, occasionId as TrialThemeId),
      size: "1536x1024",
      quality: "high",
      logLabel: "seasonal-polaroid-trial",
    });
    return { ...result, referenceCount: 2, trialStructure: true };
  }

  const result = await generatePetReferenceImage({
    openai,
    references: [primary],
    prompt: buildSeasonalPolaroidImagePrompt(answers, petIdentityPreservationPrompt()),
    size: "1024x1024",
    logLabel: "seasonal-polaroid",
  });
  return { ...result, referenceCount: 1, trialStructure: false };
}

export type SeasonalPolaroidMemoInput = {
  openai: OpenAI;
  answers: SeasonalPolaroidPromptAnswers;
  /**
   * The finished Polaroid photo. When present the caption request is
   * multimodal so the words can match what is actually pictured. Omitted
   * only when no image exists (tests, or a text-only recovery path).
   */
  image?: SeasonalPolaroidMemoImage;
};

export type SeasonalPolaroidMemoGenerationResult = {
  memo: SeasonalPolaroidMemo;
  modelUsed: "gpt-6-luna" | null;
  retried: boolean;
  fallback: boolean;
  /** True when the accepted caption was written with the generated image attached. */
  vision: boolean;
  /** Model calls made (1 or 2). Fallback results still report the calls that preceded them. */
  attempts: number;
  /** True only when the very first model reply passed validation. */
  firstAttemptValid: boolean;
  /** Allow-listed failure codes per failed attempt, in order. Never contains model or user text. */
  failureCodes: string[];
  /** Safe repairs applied to an otherwise valid caption, if any. */
  repairCodes: string[];
  /** Allow-listed stage and provider diagnostics per failed attempt. */
  failureDetails: SeasonalMemoFailureDetail[];
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    cachedPromptTokens: number;
  } | null;
};

export type SeasonalMemoExecutionStage =
  | "preparing_request"
  | "api_call"
  | "response_received"
  | "response_parsing"
  | "validation";

const SAFE_MEMO_VALIDATION_REASONS = new Set([
  "memo_shape_or_locale",
  "memo_line_length",
  "memo_occasion_relevance",
  "memo_korean_speech_level",
  "memo_line_coherence",
  "memo_missing_call_name",
  "memo_wrong_owner_call_name",
  "memo_missing_pet_name",
  "memo_wrong_locale",
  "memo_third_person",
  "memo_not_first_person",
  "memo_disconnected_lines",
  "memo_letter_style",
  "memo_owner_instruction",
  "memo_incomplete",
  "memo_memorial_language",
  "memo_memorial_physical_presence",
  "memo_korean_caption_quality",
]);

class SeasonalMemoValidationError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    // Keep the exception message generic. The allowlisted reason is emitted
    // separately as a diagnostic and never includes model text.
    super("seasonal_memo_validation_failed");
    this.name = "Error";
    this.reason = reason;
  }
}

function safeMemoValidationReason(error: unknown): string | null {
  if (!(error instanceof SeasonalMemoValidationError)) return null;
  return SAFE_MEMO_VALIDATION_REASONS.has(error.reason) ? error.reason : null;
}

function retryReasonForFailure(code: string): "memo_line_length" | undefined {
  return code === "memo_line_length" || code === "memo_occasion_relevance" || code === "memo_korean_speech_level" || code === "memo_line_coherence"
    ? "memo_line_length"
    : undefined;
}

function parseMemo(
  content: string,
  answers: SeasonalPolaroidPromptAnswers,
  markStage?: (stage: SeasonalMemoExecutionStage) => void,
): { memo: SeasonalPolaroidMemo; repairCodes: string[] } {
  markStage?.("response_parsing");
  const parsed: unknown = JSON.parse(content);
  markStage?.("validation");
  const validation = validateSeasonalPolaroidMemo(parsed, answers);
  if (validation.valid) return { memo: validation.memo, repairCodes: [] };

  // Korean captions may render a Latin-script pet name phonetically in Hangul.
  // Repair only the greeting, preserve the supplied spelling, then rerun every
  // validation rule on the complete caption.
  if (
    answers.locale === "ko" &&
    (validation.reason === "memo_missing_pet_name" || validation.reason === "memo_missing_call_name") &&
    parsed && typeof parsed === "object" &&
    "lines" in parsed && Array.isArray(parsed.lines) && parsed.lines.length === 4 &&
    parsed.lines.every((line) => typeof line === "string")
  ) {
    const petName = answers.petName.trim();
    const lastCodePoint = petName.codePointAt(petName.length - 1) ?? 0;
    const hasBatchim = lastCodePoint >= 0xac00 && lastCodePoint <= 0xd7a3 && (lastCodePoint - 0xac00) % 28 !== 0;
    const greeting = `${resolvedCallName(answers, "ko")}, \uB098 ${petName}${hasBatchim ? "\uC544" : "\uC57C"}!`;
    const repaired = { locale: answers.locale, lines: [greeting, ...parsed.lines.slice(1)] };
    const repairedValidation = validateSeasonalPolaroidMemo(repaired, answers);
    if (repairedValidation.valid) return { memo: repairedValidation.memo, repairCodes: ["memo_korean_greeting"] };
  }

  throw new SeasonalMemoValidationError(validation.reason);
}

export type SeasonalMemoErrorCategory =
  | "schema_rejection"
  | "authentication"
  | "rate_limit"
  | "network"
  | "server"
  | "unknown";

export type SeasonalMemoErrorDiagnostics = {
  category: SeasonalMemoErrorCategory;
  status: number | null;
  code: string | null;
  param: string | null;
  errorClass: string;
};

export type SeasonalMemoFailureDetail = SeasonalMemoErrorDiagnostics & {
  stage: SeasonalMemoExecutionStage;
  validationReason: string | null;
};

const SAFE_ERROR_CLASSES = new Set([
  "APIError",
  "APIConnectionError",
  "APIConnectionTimeoutError",
  "APIUserAbortError",
  "AuthenticationError",
  "PermissionDeniedError",
  "RateLimitError",
  "InternalServerError",
  "BadRequestError",
  "Error",
]);
const SAFE_ERROR_PARAMS = new Set(["response_format", "model", "messages", "temperature"]);

function errorRecord(error: unknown): Record<string, unknown> | null {
  return typeof error === "object" && error !== null ? error as Record<string, unknown> : null;
}

function safeErrorClass(error: unknown): string {
  const name = errorRecord(error)?.name;
  return typeof name === "string" && SAFE_ERROR_CLASSES.has(name) ? name : "UnknownError";
}

function safeErrorToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const sanitized = value.trim().replace(/[^a-zA-Z0-9_.:-]/g, "_").slice(0, 64);
  return sanitized || null;
}

/**
 * Classify an OpenAI failure without returning its message, request details,
 * headers, prompt, or any other potentially sensitive content.
 */
export function classifySeasonalMemoError(error: unknown): SeasonalMemoErrorDiagnostics {
  const record = errorRecord(error);
  const status = typeof record?.status === "number" && Number.isInteger(record.status)
    ? record.status
    : null;
  const code = safeErrorToken(record?.code);
  const param = typeof record?.param === "string" && SAFE_ERROR_PARAMS.has(record.param)
    ? record.param
    : null;
  const errorClass = safeErrorClass(error);
  const message = typeof record?.message === "string" ? record.message.toLowerCase() : "";
  const normalizedCode = code?.toLowerCase() ?? "";

  let category: SeasonalMemoErrorCategory = "unknown";
  if (
    (status === 400 && (param === "response_format" || /schema|json/.test(message) || /schema|json/.test(normalizedCode)))
    || /schema/.test(normalizedCode)
  ) {
    category = "schema_rejection";
  } else if (status === 401 || status === 403 || ["AuthenticationError", "PermissionDeniedError"].includes(errorClass)) {
    category = "authentication";
  } else if (status === 429 || errorClass === "RateLimitError" || /rate.?limit/.test(normalizedCode)) {
    category = "rate_limit";
  } else if (status !== null && status >= 500 || errorClass === "InternalServerError") {
    category = "server";
  } else if (
    ["APIConnectionError", "APIConnectionTimeoutError", "APIUserAbortError"].includes(errorClass)
    || /ECONN|ETIMEDOUT|network|timeout/.test(normalizedCode)
  ) {
    category = "network";
  }

  return { category, status, code, param, errorClass };
}

function memoFailureCode(error: unknown): string {
  const validationReason = safeMemoValidationReason(error);
  if (validationReason) return validationReason;
  const reason = error instanceof Error ? error.message : "";
  if (reason.startsWith("memo_") || reason.startsWith("seasonal_memo_")) return reason.slice(0, 64);
  if (error instanceof SyntaxError) return "memo_json_parse_error";
  if (/timeout|timed out|deadline/i.test(reason)) return "memo_timeout";
  if (/rate.?limit|429/i.test(reason)) return "memo_rate_limited";
  return "memo_model_error";
}

function diagnosticFailureCode(diagnostics: SeasonalMemoErrorDiagnostics): string {
  switch (diagnostics.category) {
    case "schema_rejection": return "memo_schema_rejected";
    case "authentication": return "memo_authentication_error";
    case "rate_limit": return "memo_rate_limited";
    case "network": return "memo_network_error";
    case "server": return "memo_provider_error";
    default: return "memo_model_error";
  }
}

function seasonalMemoResponseFormat(locale: "en" | "ko") {
  return {
    type: "json_schema" as const,
    json_schema: {
      name: "seasonal_polaroid_memo",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        properties: {
          locale: { type: "string", enum: [locale] },
          lines: {
            type: "array",
            minItems: 4,
            maxItems: 4,
            items: { type: "string" },
          },
        },
        required: ["locale", "lines"],
      },
    },
  };
}

export async function generateSeasonalPolaroidMemo({
  openai,
  answers,
  image,
}: SeasonalPolaroidMemoInput): Promise<SeasonalPolaroidMemoGenerationResult> {
  let lastUsage: SeasonalPolaroidMemoGenerationResult["usage"] = null;
  let lastFailureCode = "seasonal_memo_model_or_parse_error";
  const failureCodes: string[] = [];
  const repairCodes: string[] = [];
  const failureDetails: SeasonalMemoFailureDetail[] = [];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let executionStage: SeasonalMemoExecutionStage = "preparing_request";
    const markStage = (stage: SeasonalMemoExecutionStage) => {
      executionStage = stage;
    };
    try {
      markStage("preparing_request");
      const retryReason = attempt > 0 ? retryReasonForFailure(lastFailureCode) : undefined;
      const request = {
        model: "gpt-6-luna",
        // Reasoning stays off so it cannot use up the small token limit below.
        reasoning_effort: "none" as const,
        temperature: 0.35,
        // Four short lines never need more than this; the cap bounds cost if
        // the model ignores the length rules.
        max_completion_tokens: 220,
        response_format: seasonalMemoResponseFormat(answers.locale as "en" | "ko"),
        messages: image
          ? buildSeasonalPolaroidMemoVisionMessages(
              answers,
              image,
              retryReason,
            )
          : buildSeasonalPolaroidMemoMessages(
              answers,
              retryReason,
            ),
      };
      markStage("api_call");
      const completion = await openai.chat.completions.create(request, OPENAI_CHAT_OPTIONS);
      markStage("response_received");
      lastUsage = completion.usage
        ? {
            promptTokens: completion.usage.prompt_tokens,
            completionTokens: completion.usage.completion_tokens,
            totalTokens: completion.usage.total_tokens,
            cachedPromptTokens: completion.usage.prompt_tokens_details?.cached_tokens ?? 0,
          }
        : null;
      const content = completion.choices[0]?.message.content;
      if (!content) throw new Error("seasonal_memo_empty");
      const parsedMemo = parseMemo(content, answers, markStage);
      repairCodes.push(...parsedMemo.repairCodes);
      const firstAttemptValid = attempt === 0 && parsedMemo.repairCodes.length === 0;
      console.info("[seasonal-polaroid] memo path", {
        path: "ai",
        outcome: attempt > 0 ? "ai_retry" : parsedMemo.repairCodes.length > 0 ? "ai_repaired" : "ai_first_try",
        vision: Boolean(image),
        retried: attempt > 0,
        attempts: attempt + 1,
        failureCodes,
        repairCodes,
        ...(attempt > 0 ? { recoveredAfter: lastFailureCode } : {}),
      });
      return {
        memo: parsedMemo.memo,
        modelUsed: "gpt-6-luna",
        retried: attempt > 0,
        fallback: false,
        vision: Boolean(image),
        attempts: attempt + 1,
        firstAttemptValid,
        failureCodes: [...failureCodes],
        repairCodes: [...repairCodes],
        failureDetails: [...failureDetails],
        usage: lastUsage,
      };
    } catch (error) {
      // A malformed model response is retried once. The eventual fallback is
      // deterministic and never exposes malformed text to the client.
      const diagnostics = classifySeasonalMemoError(error);
      const validationReason = safeMemoValidationReason(error);
      const parsedFailureCode = memoFailureCode(error);
      lastFailureCode = parsedFailureCode === "memo_model_error"
        ? diagnosticFailureCode(diagnostics)
        : parsedFailureCode;
      failureCodes.push(lastFailureCode);
      failureDetails.push({ stage: executionStage, ...diagnostics, validationReason });
      console.warn("[seasonal-polaroid] memo request failed", {
        stage: executionStage,
        vision: Boolean(image),
        ...diagnostics,
        validationReason,
        // TypeScript cannot infer mutation through markStage's closure, so
        // preserve the runtime stage explicitly for this diagnostic check.
        validationException: (executionStage as SeasonalMemoExecutionStage) === "validation" && validationReason === null,
      });
    }
  }

  console.warn("[seasonal-polaroid] memo path", {
    path: "fallback",
    outcome: "fallback",
    vision: Boolean(image),
    retried: true,
    attempts: 2,
    failureCodes,
    repairCodes,
    validationFailureReason: lastFailureCode,
  });

  return {
    memo: fallbackSeasonalPolaroidMemo(answers),
    modelUsed: null,
    retried: true,
    fallback: true,
    vision: false,
    attempts: 2,
    firstAttemptValid: false,
    failureCodes: [...failureCodes],
    repairCodes: [...repairCodes],
    failureDetails: [...failureDetails],
    usage: lastUsage,
  };
}
