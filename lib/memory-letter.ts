import type { Locale } from "./i18n";
import { isLetterMode, type LetterMode } from "./letter-mode.ts";
import type { MoodJournalMemorySource } from "./memory-library";
import { isUuid, PET_PHOTO_MAX_COUNT } from "./pet-first-archive.ts";
import type { LetterToneMood } from "./survey";

export const memoryLetterTones = {
  living: [
    { id: "calm", ko: "다정한 일상", en: "Everyday affection" },
    { id: "warm", ko: "따뜻한 위로", en: "Warm comfort" },
    { id: "bright", ko: "장난스러운", en: "Playful" },
  ],
  memorial: [
    { id: "warm", ko: "다정한 위로", en: "Gentle comfort" },
    { id: "bright", ko: "함께한 감사", en: "Gratitude for our time" },
    { id: "calm", ko: "계절의 안부", en: "Seasonal greetings" },
  ],
} as const;

export type LetterMemory = {
  source: MoodJournalMemorySource;
  entryId: string;
  /** No photo is sent unless explicitly selected. */
  photoIds?: string[];
};

export type MemoryLetterRequest = {
  version: 2;
  petId: string;
  locale: Locale;
  mode: LetterMode;
  privacyConsent: true;
  tone: LetterToneMood;
  memories?: LetterMemory[];
  personalMessage?: string;
  stream?: boolean;
  /** One per letter the owner asks for. Retries repeat it, so they never create a second letter. */
  attemptId?: string;
  /** How many letters this session already wrote for the pet. Moves a rewrite to another focus. */
  turn?: number;
};

function validId(value: unknown): value is string {
  return typeof value === "string" && isUuid(value);
}

// Rebuild in stable key order on both admission and JSONB queue replay.
// Never forward client-supplied profile fields, storage references or answers.
export function parseMemoryLetter(input: Record<string, unknown>): MemoryLetterRequest | null {
  const { version, petId, locale, mode, tone, privacyConsent, stream, personalMessage, attemptId, turn } = input;
  if (version !== 2 || !validId(petId) || !isLetterMode(mode) ||
      (locale !== "ko" && locale !== "en") || privacyConsent !== true ||
      (tone !== "bright" && tone !== "calm" && tone !== "warm") ||
      (stream !== undefined && typeof stream !== "boolean") ||
      (attemptId !== undefined && !validId(attemptId)) ||
      (turn !== undefined && !(Number.isInteger(turn) && (turn as number) >= 0 && (turn as number) < 1000)) ||
      (personalMessage !== undefined && (typeof personalMessage !== "string" || personalMessage.length > 2000))) return null;
  const entries = input.memories === undefined ? [] : input.memories;
  if (!Array.isArray(entries) || entries.length > 10) return null;
  const memories: LetterMemory[] = [];
  const photos = new Set<string>();
  for (const row of entries) {
    if (!row || typeof row !== "object" || !validId(row.entryId)) return null;
    const { source } = row;
    if (source !== "pet_first" && source !== "legacy_photo" &&
        source !== "legacy_video" && source !== "legacy_text") return null;
    const entryId = row.entryId.toLowerCase();
    if (memories.some(m => m.entryId === entryId && m.source === source)) return null;
    const ids = row.photoIds === undefined ? [] : row.photoIds;
    if (!Array.isArray(ids) || photos.size + ids.length > PET_PHOTO_MAX_COUNT ||
        (ids.length && source !== "pet_first" && source !== "legacy_photo")) return null;
    const photoIds: string[] = [];
    for (const id of ids) {
      if (!validId(id) || photos.has(id.toLowerCase())) return null;
      photos.add(id.toLowerCase());
      photoIds.push(id.toLowerCase());
    }
    memories.push({ source, entryId, photoIds });
  }
  return {
    version, petId: petId.toLowerCase(), locale, mode, privacyConsent, tone, memories,
    personalMessage: personalMessage?.trim() || undefined, stream: stream === true,
    attemptId: attemptId?.toLowerCase(), turn: turn as number | undefined,
  };
}
