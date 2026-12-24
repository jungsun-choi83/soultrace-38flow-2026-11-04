import { parseMemoryLetter } from "@/lib/memory-letter";
import { letterContent, memoryPersonalityRules, readLetterMemories } from "@/lib/memory-letter-server";
import { buildMemoryLetterPrompt, finishMemoryLetter } from "@/lib/memory-letter-prompt";
import { splitPetNotes } from "@/lib/pet-first-archive";
import en from "@/locales/en.json";
import ko from "@/locales/ko.json";
import type { Locale } from "@/lib/i18n";
import { normalizePersonalityTags } from "@/lib/normalize-personality-tags";
import OpenAI from "openai";
import { appendSoulTraceToGoogleSheets } from "@/lib/google-sheets-ingest";
import { isValidQuestionnaireEmail, normalizeQuestionnaireEmail } from "@/lib/questionnaire-email";
import { createHeroStorageFromEnv, persistHeroImage } from "@/lib/hero-image-store";
import {
  buildLetterAddressingBlock,
  buildPetProfilePromptBlock,
  letterPetName,
  resolveRecipientAddress,
  type LetterRecipient,
  type PetGender,
  type PetIntroProfile,
  type PetType,
} from "@/lib/pet-profile";
import {
  createGeneratedLetterStructure,
  ENDING_PHRASE_MARKER,
  isShortEndingPhrase,
  parseMarkedLetter,
  serializeGeneratedLetter,
  type GeneratedLetterStructure,
} from "@/lib/generated-letter";
import {
  extractExplicitlyPreservedPhrases,
  generationCacheKey,
  letterMatchesLocale,
} from "@/lib/generation-language";
import {
  buildTonePromptBlock,
  activeMemoryQuestions,
  isMemoryQuestionRequired,
  memoryQuestionCount,
  TONE_STEP_COUNT,
  type LetterTonePrefs,
} from "@/lib/survey";
import { DEFAULT_LETTER_MODE, isLetterMode, type LetterMode } from "@/lib/letter-mode";
import { createResultSaveProof, resultSaveSecret } from "@/lib/result-save-proof";
import { canonicalJson } from "@/lib/canonical-json";
import { claimUnsavedLetter, keepUnsavedLetter, readUnsavedLetter, type UnsavedLetter } from "@/lib/unsaved-letter";
import {
  isServiceChannelCompatible,
  parseServiceChannel,
} from "@/lib/service-channel";
import {
  conversationalLetterVoiceRules,
  letterPremiseBlock,
  withServiceChannelPrompt,
} from "@/lib/letter-voice";
import {
  createSupabaseServerClient,
  isRetryableSupabaseMessage,
  sleep,
} from "@/lib/supabase-server";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { decideLetterPetAccess, letterMatchesSelectedPet } from "@/lib/letter-pet-access";
import { buildPetLetterContextBlock, petTypeFromSpecies } from "@/lib/pet-letter-context";
import { resolvePartnerCode } from "@/lib/partner";
import {
  acquireAiGeneration,
  AI_JOB_LEASE_SECONDS,
  aiGenerationIdempotencyKey,
  attachAiGenerationInput,
  completeAiGeneration,
  failAiGeneration,
  guardHttpResponse,
  OPENAI_CHAT_OPTIONS,
  OPENAI_IMAGE_OPTIONS,
  readAiGenerationJob,
  sha256Hex,
} from "@/lib/ai-generation-guard";
import { aiUpstreamHttpResponse } from "@/lib/ai-generation-errors";
import { scheduleAiGenerationWorker } from "@/lib/ai-generation-worker-trigger";
import { after } from "next/server";
import { NextResponse } from "next/server";

type AnswerInput = {
  id?: string;
  question: string;
  answer: string;
};

type RequestBody = {
  email?: string;
  /** Server-attached identity carried only inside an already-admitted worker job. */
  authenticatedUserId?: string;
  letterId?: string;
  petId?: string;
  locale?: string;
  /** 편지 갈래. 없으면 추모 — 이 필드가 생기기 전 클라이언트와 같은 동작. */
  mode?: string;
  petName?: string;
  petNickname?: string;
  petGender?: string;
  petType?: string;
  petBreed?: string;
  petAge?: string;
  yearMet?: number;
  yearParted?: number;
  letterRecipient?: string;
  relationship?: string;
  letterRecipientDetail?: string;
  tonePrefs?: {
    mood?: string;
    options?: string[];
    length?: string;
  };
  privacyConsent?: boolean;
  answers?: AnswerInput[];
  /** 언어 전환 등 텍스트만 다시 생성할 때 — 배경 이미지 API 호출 생략 */
  skipImageGeneration?: boolean;
  existingHeroImageUrl?: string | null;
  /** 첫 생성: 편지를 SSE로 스트리밍 (이미지는 병렬로 진행) */
  stream?: boolean;
  /**
   * 파트너 QR 의 불투명 코드(`?p=`). **partner_id 가 아니다** —
   * 어느 파트너인지는 서버가 조회해서 정한다. 브라우저가 partner_id 를 보낼 수
   * 있으면 누구나 남의 병원에 귀속시킬 수 있고, 그것은 정산 조작이다.
   */
  partnerCode?: string;
  channel?: string;
};

// Deployment assumption: the Vercel project permits >=240s functions. OpenAI
// calls are capped at 45s (chat) / 90s (image), with no SDK retries.
export const maxDuration = 240;

// Reasoning stays off: temperature is only accepted then, and the whole token limit
// goes to the letter.
const LETTER_CHAT_MODEL = { model: "gpt-6-luna", reasoning_effort: "none" } as const;

const PET_TYPES: PetType[] = ["dog", "cat", "rabbit", "hamster", "bird", "other"];
const LETTER_RECIPIENTS: LetterRecipient[] = [
  "mom",
  "dad",
  "both",
  "sister",
  "brother",
  "byName",
  "sibling",
  "custom",
];

function parsePetProfileFromBody(body: RequestBody): PetIntroProfile | null {
  const petName = body.petName?.trim() ?? "";
  const petType = body.petType?.trim() ?? "";
  const petGender = body.petGender?.trim() ?? "";
  const letterRecipient = body.relationship?.trim() || body.letterRecipient?.trim() || "";
  const yearMet =
    typeof body.yearMet === "number" && Number.isFinite(body.yearMet)
      ? String(body.yearMet)
      : "";
  const yearParted =
    typeof body.yearParted === "number" && Number.isFinite(body.yearParted)
      ? String(body.yearParted)
      : "";

  if (
    !petName ||
    (petGender !== "male" && petGender !== "female") ||
    !PET_TYPES.includes(petType as PetType) ||
    !LETTER_RECIPIENTS.includes(letterRecipient as LetterRecipient) ||
    !yearMet ||
    !yearParted
  ) {
    return null;
  }

  return {
    petName,
    petNickname: body.petNickname?.trim() ?? "",
    petGender: petGender as PetGender,
    petType: petType as PetType,
    petBreed: body.petBreed?.trim() || "mixed-not-sure",
    petAge: body.petAge?.trim() ?? "",
    yearMet,
    yearParted,
    letterRecipient: letterRecipient as LetterRecipient,
    letterRecipientDetail: body.letterRecipientDetail?.trim() ?? "",
  };
}

function sceneryFallback(locale: Locale): string {
  return locale === "ko" ? "함께했던 추억의 장소" : "a place you shared together";
}

function parseTonePrefs(body: RequestBody): LetterTonePrefs | null {
  const raw = body.tonePrefs;
  if (!raw?.mood || !raw.length) return null;
  const mood = raw.mood;
  if (mood !== "bright" && mood !== "calm" && mood !== "warm") return null;
  const length = raw.length;
  if (length !== "short" && length !== "normal") return null;
  return { mood, length, options: [] };
}

type ParsedResponse = {
  personalityType: string;
  personalitySummary: string;
  personalityTags: string[];
  letter: string;
  endingPhrase: string;
};

function generatedLetterTitle(locale: Locale, profile: PetIntroProfile, mode: LetterMode): string {
  const template = (locale === "ko" ? ko : en).modes[mode].letterHeading;
  return template.replace("%RECIPIENT%", resolveRecipientAddress(profile, locale));
}

function sourceAnswerLanguageRule(locale: Locale): string {
  return locale === "ko"
    ? "Questionnaire answers are source facts, not output wording. Translate every English sentence into natural Korean before using its meaning. Never copy English prose verbatim; preserve only names and text explicitly placed in quotation marks by the user."
    : "Questionnaire answers are source facts, not output wording. Translate every Korean sentence into natural English before using its meaning. Never copy Hangul prose verbatim; preserve only names and text explicitly placed in quotation marks by the user.";
}

const ERR = { ko: ko.errors, en: en.errors };

function logOpenAIStageFailure(stage: string, error: unknown): void {
  const details =
    error && typeof error === "object"
      ? (error as {
          status?: unknown;
          code?: unknown;
          type?: unknown;
          request_id?: unknown;
        })
      : null;
  const safeValue = (value: unknown) =>
    typeof value === "string" || typeof value === "number" ? value : undefined;

  console.error("[generate-letter] OpenAI stage failed", {
    stage,
    status: safeValue(details?.status),
    code: safeValue(details?.code),
    type: safeValue(details?.type),
    requestId: safeValue(details?.request_id),
  });
}

// Identifiers only: no error messages, which can quote letter text, paths or email.
function logGenerationFailure(error: unknown): void {
  const details = (error && typeof error === "object" ? error : {}) as
    { message?: unknown; name?: unknown; code?: unknown; status?: unknown };
  const token = (value: unknown) =>
    typeof value === "number" || (typeof value === "string" && /^[A-Za-z0-9_]{1,64}$/.test(value))
      ? value
      : undefined;
  const reasons = ["memory_read_failed", "photo_read_failed", "photo_unavailable", "invalid_photo"];

  console.error("[generate-letter] request failed", {
    reason: reasons.find((reason) => reason === details.message),
    name: token(details.name),
    code: token(details.code),
    status: token(details.status),
  });
}

/** Vercel/로컬: `1`, `true`, `yes`, `on` 이면 배경 이미지 API를 호출하지 않음 — 비용·대기 시간 대폭 절감 */
function envSkipsHeroImage(): boolean {
  const v = process.env.SOUL_TRACE_SKIP_HERO_IMAGE?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

const PROMPT_Q_MAX = 140;
const PROMPT_A_MAX = 500;

function clampPromptField(s: string, max: number): string {
  const t = s.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…`;
}

function err(locale: Locale, key: keyof typeof ko.errors, status: number) {
  return NextResponse.json({ error: ERR[locale][key] }, { status });
}

function friendlyGenerateError(locale: Locale): string {
  return ERR[locale].generateFailed;
}

function parseLetterCompletion(
  completion: { choices: { message?: { content?: string | null } }[] },
  locale: Locale,
  finishMemory?: (letter: string, endings: unknown) => { letter: string; endingPhrase: string },
): ParsedResponse | NextResponse {
  const content = completion.choices[0]?.message?.content;
  if (!content) {
    return NextResponse.json(
      { error: locale === "ko" ? "AI 응답이 비어 있습니다." : "Empty AI response." },
      { status: 502 },
    );
  }
  const { endingOptions, ...parsed } = JSON.parse(content) as ParsedResponse & { personalityTags?: unknown; endingOptions?: unknown };
  if (finishMemory && typeof parsed.letter === "string") {
    Object.assign(parsed, finishMemory(parsed.letter, endingOptions));
  }
  if (
    !parsed.personalityType ||
    !parsed.personalitySummary ||
    !parsed.letter ||
    // A memory letter may end without a closing line when every candidate was rejected.
    (!(finishMemory && parsed.endingPhrase === "") && !isShortEndingPhrase(parsed.endingPhrase ?? "", locale))
  ) {
    return NextResponse.json(
      {
        error:
          locale === "ko" ? "AI 응답 형식이 올바르지 않습니다." : "Invalid AI response shape.",
      },
      { status: 502 },
    );
  }
  parsed.personalityTags = normalizePersonalityTags(parsed.personalityTags, locale);
  return parsed as ParsedResponse;
}

async function correctLetterLanguageOnce(
  openai: OpenAI,
  locale: Locale,
  letter: GeneratedLetterStructure,
  allowedText: readonly string[],
): Promise<GeneratedLetterStructure | null> {
  if (letterMatchesLocale(letter, locale, allowedText)) return letter;

  const target = locale === "ko" ? "natural Korean" : "natural English";
  const completion = await openai.chat.completions.create({
    ...LETTER_CHAT_MODEL,
    temperature: 0.2,
    max_completion_tokens: 2200,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: [
          `Rewrite the supplied letter completely in ${target}.`,
          "Translate the meaning of all source-language prose; do not copy it verbatim.",
          "Preserve only the exact names and explicitly quoted personal phrases listed below.",
          `Allowed exact text: ${JSON.stringify(allowedText)}`,
          "Return JSON only with keys letter and endingPhrase.",
          locale === "ko"
            ? "endingPhrase must be one short, natural Korean phrase with no newline."
            : "endingPhrase must be one natural English sentence of 3-8 words with no newline.",
          "Keep every body paragraph complete. Do not summarize, truncate, or add facts.",
        ].join("\n"),
      },
      {
        role: "user",
        content: JSON.stringify({
          letter: letter.paragraphs.join("\n\n"),
          endingPhrase: letter.endingPhrase,
        }),
      },
    ],
  }, OPENAI_CHAT_OPTIONS);

  const content = completion.choices[0]?.message?.content;
  if (!content) return null;
  const corrected = JSON.parse(content) as { letter?: unknown; endingPhrase?: unknown };
  if (typeof corrected.letter !== "string" || typeof corrected.endingPhrase !== "string") {
    return null;
  }
  if (!isShortEndingPhrase(corrected.endingPhrase, locale)) return null;
  const structure = createGeneratedLetterStructure(
    letter.title,
    corrected.letter,
    corrected.endingPhrase,
    locale,
  );
  return letterMatchesLocale(structure, locale, allowedText) ? structure : null;
}

function letterRoleAndStyle(
  locale: Locale,
  petProfile: PetIntroProfile,
  companionName: string,
  mode: LetterMode,
): string {
  const nameLiteral = JSON.stringify(companionName);
  const addressingBlock = buildLetterAddressingBlock(locale, petProfile, mode);
  if (locale === "ko") {
    return [
      addressingBlock,
      sourceAnswerLanguageRule(locale),
      "",
      letterPremiseBlock("ko", mode),
      `아이 이름(편지 속): ${nameLiteral}. h, hj, 'g' 같은 플레이스홀더·이니셜 금지.`,
      "기억 장면은 현재 설문 답변에서만 골라 문장 속에 자연스럽게 녹여.",
      "문체·인칭(엄격): **다정한 반말 하나로 끝까지 통일** (~했어, ~야, ~할게). 해요체만 쓸 거면 처음부터 끝까지 해요체만.",
      "절대 금지: '저희', '귀하', '본인', '너', '너희', '당신', 뉴스·공문체.",
      "어휘: 한자어 위주의 어색한 말·비문 금지(예: 지평 요청, 화져 지낼, 영원히 신뢰 같은 표현). 일상에서 쓰는 쉬운 말만.",
      "personalityType: MBTI 용어·코드 금지. 아이 특징을 살린 **감성 별명 한 줄**만 (예: 꼬리를 흔드는 사랑스러운 친구).",
      "personalitySummary: **편지와 완전히 다른 목소리**로 쓴다. **제3자 관찰자**가 보호자에게 아이의 기질을 설명하는 **분석형 문장**으로, 현재 설문 답변과 이름만 근거로 쓴다. 반말과 1인칭 아이 시점은 쓰지 않는다. 3~6문장.",
      "personalityTags: **정확히 3개**의 짧은 키워드만 담은 JSON 배열(문자열). 띄어쓰기 없이 2~6자 내외 한 단어 위주. 해시 기호는 있어도 되고 없어도 된다(서버에서 # 정리). 설문에서 읽히는 성향만.",
      "letter는 **오직 1인칭 아이**의 편지: 반말 하나로 통일. personalitySummary·personalityTags와 문체·시점을 섞지 마라.",
      "모든 필드에서 메타 언급 절대 금지: 프롬프트, 시스템, 모델, API, 요청, JSON, 키 이름, 템플릿 같은 단어를 문장에 섞으면 실패.",
      conversationalLetterVoiceRules("ko"),
      "letter 구조를 고정하지 마라. 설문의 한 장면에서 자연스럽게 시작하고, 기억과 감정의 중요도에 따라 순서를 바꾸며, 마지막은 실제 기억 하나와 이어지게 새롭게 쓴다. 정해진 인사·마무리 문구를 반복하지 마라.",
      "JSON의 letter에는 정상 본문만 쓴다. endingPhrase에는 줄바꿈 없는 짧고 자연스러운 한국어 끝맺음 한 문장만 쓴다. 본문 마지막 문단을 endingPhrase로 옮기거나 자르지 마라.",
      "letter는 비문·번역투 없이. 영문 한 글자 이름 토큰 금지.",
    ].join("\n");
  }
  return [
    addressingBlock,
    sourceAnswerLanguageRule(locale),
    "",
    letterPremiseBlock("en", mode),
    "Ground EVERYTHING in the pet’s real name and the current answered survey fields. Never invent facts or assume a deleted or unanswered memory.",
    `The pet’s name in prose must match this exact string (character-for-character): ${nameLiteral}. Never print placeholders, code fragments, or stray initials such as h or hj in quotes—only this name when you mean the pet.`,
    "Use only sensory details explicitly present in the current answers. Do not import reusable scenery, sounds, smells, touch, or weather from examples.",
    "Diction: avoid academic or formal English—no “embodying moments,” “manifested,” “commenced,” “dearest companion.” Prefer remembering, felt, stayed with you, always close, little things we did.",
    "Use contractions wherever a real voice would (I'm, you're, we've, it's, that's, wasn't). Short sentences beat long polished ones.",
    "Open naturally from a concrete supplied memory, feeling, sound, habit, or place. Make the recipient and pet identity clear early, but never reuse a greeting template or choose from a stock list of openings.",
      "personalityType: one sweet nickname only—plain and intuitive (e.g. “Your Happy Sunshine”). No MBTI codes.",
      "personalitySummary: MUST differ from the letter’s voice. Write as a **warm third-person observer** (like a gentle temperament note for parents)—not the pet speaking. Use clear, grounded sentences from the survey only (energy, habits, favorite place, how they showed love). No “I/me” as the pet here. Two to four sentences.",
      "personalityTags: a JSON array of **exactly three** short single-word or two-word tags (no spaces inside a tag). Reflect survey traits only. # optional; server normalizes.",
      "letter field ONLY: first-person pet voice with contractions—never reuse the analyst tone from personalitySummary.",
      "Never use meta language across any field: no mentions of prompt, system, model, API, JSON schema, keys, or output-instruction wording.",
      conversationalLetterVoiceRules("en"),
      "Do not force a three-part template. Let the strongest supplied memory determine the opening, order memories by emotional connection rather than questionnaire order, and create a fresh memory-led closing. Never repeat a stock opening or closing.",
      "In JSON, letter contains only complete normal body paragraphs. endingPhrase contains one original 3-8 word sentence with no newline. Never move, summarize, or truncate the final body paragraph into endingPhrase.",
      "Never output placeholder one-letter “names” or code-like tokens in any JSON field.",
  ].join("\n");
}

function buildHeroImagePrompt(
  promptFormattedAnswers: string,
  petName: string,
  preferredScenery: string,
  locale: Locale,
): string {
  const style =
    locale === "ko"
      ? "수채화 풍의 따뜻한 빛이 감도는 그림, 부드러운 붓터치와 파스텔 워시, 감성적이고 평온한 분위기."
      : "Warm watercolor illustration, soft brushy washes, pastel tones, gentle golden light, peaceful emotional mood.";
  const scene =
    locale === "ko"
      ? `반려와 보호자가 함께 걷던 추억의 풍경을 연상시키는 장면: ${preferredScenery}. (얼굴 초상 필수 아님, 실루엣·뒷모습·풍경 위주)`
      : `A scene evoking guardian and companion walking together in: ${preferredScenery}. Silhouettes or distant figures OK; focus on place and light.`;
  return [
    style,
    scene,
    "NO text, NO letters, NO watermark, NO logos, NO captions.",
    "Mood notes (do not paint as readable text):",
    promptFormattedAnswers.slice(0, 900),
    `Emotional anchor only — never render as text on canvas: ${petName}`,
  ].join("\n\n");
}

/** 스트리밍 모드: 편지만 평문으로 생성 (JSON 없음) */
function plainLetterSystemPrompt(
  locale: Locale,
  petProfile: PetIntroProfile,
  companionName: string,
  favoriteScenery: string,
  mode: LetterMode,
): string {
  const nameLiteral = JSON.stringify(companionName);
  const sceneryLiteral = JSON.stringify(favoriteScenery);
  const addressingBlock = buildLetterAddressingBlock(locale, petProfile, mode);
  if (locale === "ko") {
    return [
      addressingBlock,
      sourceAnswerLanguageRule(locale),
      "",
      letterPremiseBlock("ko", mode),
      `아이 이름(편지 속): ${nameLiteral}.`,
      `기억 장면 힌트: ${sceneryLiteral}`,
      conversationalLetterVoiceRules("ko"),
      "편지는 설문의 가장 살아 있는 장면에서 자연스럽게 말을 시작한다. 질문 순서를 그대로 따르지 말고 감정의 흐름에 맞게 기억을 엮는다. 마지막은 실제 기억과 이어지는 새로운 1~2줄로 닫고 고정 인사·마무리 문구를 쓰지 마라.",
      `본문을 모두 쓴 뒤 마지막 한 줄에만 '${ENDING_PHRASE_MARKER}' 다음으로 짧고 자연스러운 한국어 끝맺음 한 문장을 쓴다. 마커 앞 본문은 완전한 문단으로 유지하고, 본문 일부를 끝맺음으로 옮기거나 자르지 마라. 끝맺음은 줄바꿈 없이 한 줄만 쓴다.`,
      `출력: JSON·제목 없이 편지 본문 평문만. '${ENDING_PHRASE_MARKER}' 외에는 큰따옴표·중괄호·코드 블록·메타 지시문·중단 토큰 문자열 금지.`,
      "메타 언급 금지: 모델·프롬프트·시스템·요청 같은 말투 단서가 보이면 실패.",
    ].join("\n");
  }
  return [
    addressingBlock,
    sourceAnswerLanguageRule(locale),
    "",
    letterPremiseBlock("en", mode),
      `Pet name in letter: ${nameLiteral}. Scene hint: ${sceneryLiteral}.`,
      conversationalLetterVoiceRules("en"),
      "Speak the letter out loud. Start from the most vivid supplied detail, arrange memories by emotional flow rather than survey order, and end with one or two newly worded lines grounded in a real supplied memory. No stock opening or closing.",
      `After the complete body, output one final line in exactly this protocol: ${ENDING_PHRASE_MARKER} followed by one original 3-8 word sentence. Keep every body paragraph before the marker intact. Never move or truncate body text into the ending. No multiline ending.`,
      `OUTPUT: Plain text only—no JSON, headings, code fences, or meta markers other than the required ${ENDING_PHRASE_MARKER} line.`,
  ].join("\n");
}

function plainLetterLanguageInstruction(locale: Locale): string {
  if (locale === "ko") {
    return [
      "편지는 한국어 구어체 반말로만 작성한다. UTF-8 한글·기호만 사용.",
      "한 줄에 한 생각. 줄바꿈으로 호흡. 같은 말 반복·AI식 수식어 나열 금지.",
      "읽는 사람이 '우리 아이가 옆에서 말하는 것 같다'고 느끼게. 교과서·시·광고 같으면 실패.",
      "'너'·'너희'로 상대를 부르지 마.",
      "응답에 stop 시퀀스·메타 지시문을 섞지 마라.",
      "출력에 모델·AI·시스템·프롬프트 같은 메타 키워드를 넣지 마.",
    ].join("\n");
  }
  return [
    "The letter must be entirely in spoken English—as if talking out loud, not a translator or essay.",
    "One thought per line. Contractions welcome. Ban polished AI prose.",
    "If it reads like an AI essay, you failed.",
    "Address Mom/Dad/their name naturally—not distant 'you'. Create a fresh closing grounded in a supplied memory; never append a required or reusable phrase.",
    "Do not include meta-instructions in the output.",
    "No prompt/system/model/API or schema-key language in the letter body.",
  ].join("\n");
}

function personalityExtractionSystem(locale: Locale): string {
  if (locale === "ko") {
    return [
      "설문·이름·좋아했던 풍경·편지 본문을 읽고 personalityType, personalitySummary, personalityTags만 JSON으로 출력한다.",
      "Return JSON only with these exact keys: personalityType, personalitySummary, personalityTags.",
      "personalityType: MBTI 용어·코드 금지. 감성 별명 한 줄.",
      "personalitySummary: **제3자 관찰자** 분석 문체(해요체 또는 합니다체로 통일). 아이가 어떤 기질·성향이었는지 객관적이면서 다정하게. 편지와 **시점·문체를 섞지 마라**(편지는 1인칭 아이, 여기는 분석). 설문 사실만 근거. 3~6문장.",
      "personalityTags: 문자열 배열 **길이 정확히 3**. 짧은 키워드(띄어쓰기 없음). 설문 기반.",
      "없는 사실 지어내지 말 것.",
    ].join("\n");
  }
  return [
    "Read the survey, names, scenery, and the letter. Return JSON only with keys: personalityType, personalitySummary, personalityTags.",
    "personalityType: one sweet nickname—no MBTI codes.",
    "personalitySummary: warm **third-person observer** notes for parents—how they tended to feel, connect, and move through the world, grounded in the survey. Not the pet speaking; not first-person.",
    "personalityTags: JSON array of **exactly three** short tags (no spaces inside a tag), survey-grounded.",
    "Do not invent facts.",
  ].join("\n");
}

type PersonalityExtractResult =
  | { ok: true; personalityType: string; personalitySummary: string; personalityTags: string[] }
  | { ok: false; error: string };

async function extractPersonalityFields(
  openai: OpenAI,
  locale: Locale,
  letter: string,
  petName: string,
  promptFormattedAnswers: string,
  memoryBased = false,
): Promise<PersonalityExtractResult> {
  const completion = await openai.chat.completions.create({
    ...LETTER_CHAT_MODEL,
    temperature: 0.55,
    max_completion_tokens: 720,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: memoryBased ? [
          memoryPersonalityRules,
          locale === "ko" ? "모든 항목은 한국어로 작성한다." : "Write all fields in English.",
          "Return JSON only with personalityType (a short nickname, no MBTI), personalitySummary (a gentle third-person observation), personalityTags (three short single-word strings).",
        ].join("\n") : personalityExtractionSystem(locale),
      },
      {
        role: "user",
        content: [
          "[편지 본문]",
          letter,
          "",
          "[아이 이름 / Companion name]",
          petName,
          "",
          memoryBased ? "[Profile and Journey]" : "[설문 / Survey]",
          promptFormattedAnswers,
        ].join("\n"),
      },
    ],
  }, OPENAI_CHAT_OPTIONS);
  const content = completion.choices[0]?.message?.content;
  if (!content) {
    return {
      ok: false,
      error: locale === "ko" ? "성향 분석 응답이 비어 있습니다." : "Empty personality response.",
    };
  }
  try {
    const parsed = JSON.parse(content) as {
      personalityType?: string;
      personalitySummary?: string;
      personalityTags?: unknown;
    };
    if (!parsed.personalityType?.trim() || !parsed.personalitySummary?.trim()) {
      return {
        ok: false,
        error:
          locale === "ko"
            ? "성향 분석 JSON 형식이 올바르지 않습니다."
            : "Invalid personality JSON shape.",
      };
    }
    const personalityTags = normalizePersonalityTags(parsed.personalityTags, locale);
    return {
      ok: true,
      personalityType: parsed.personalityType.trim(),
      personalitySummary: parsed.personalitySummary.trim(),
      personalityTags,
    };
  } catch {
    return {
      ok: false,
      error:
        locale === "ko" ? "성향 분석 JSON을 파싱하지 못했습니다." : "Could not parse personality JSON.",
    };
  }
}

type SaveProfileResult =
  | { ok: true; letterId: string; petId: string | null; createdAt: string | null }
  | { ok: false; message: string; retryable: boolean };

/**
 * Supabase 실패를 **진단 가능한 형태로** 남긴다.
 *
 * 예전에는 `error.message` 만 찍었다. 그런데 실제로 원인을 가르는 정보는
 * `code`(예: 23514 CHECK 위반, 42703 없는 컬럼, 42P01 없는 테이블)와
 * `details`·`hint` 에 들어 있다. 그것이 없으면 "저장 실패"라는 문장만 남고
 * 프로덕션에서 무엇이 틀렸는지 알 수 없다 — 실제로 그 상태로 답변 유실이
 * 오래 방치됐다.
 *
 * ⚠️ 서버 로그 전용이다. 이 내용은 브라우저로 절대 내보내지 않는다.
 *    (키·URL 은 애초에 담지 않는다 — 담을 이유가 없다.)
 */
function logSupabaseFailure(
  stage: string,
  error: { message?: string; code?: string; details?: string; hint?: string },
  context: Record<string, unknown>,
): void {
  console.error(
    `[generate-letter] Supabase 실패 — stage=${stage} code=${error.code ?? "-"} ` +
      `message=${error.message ?? "-"} details=${error.details ?? "-"} hint=${error.hint ?? "-"} ` +
      `context=${JSON.stringify(context)}`,
  );
}

/**
 * 저장된 편지의 letter_id (Eternal Beam 핸드오프의 source_letter_id).
 *
 * **읽기 전용이고, 실패해도 저장을 되돌리지 않는다.** migration_add_letter_identity.sql
 * 이 아직 적용되지 않은 환경에서는 컬럼이 없어 이 조회가 실패한다. 그때 저장 전체를
 * 실패로 만들면 배포와 마이그레이션의 순서가 어긋나는 것만으로 편지가 유실된다.
 * 그래서 null 로 물러선다 — 편지는 정상 저장되고, 핸드오프만 아직 제공되지 않는다.
 */
async function saveProfileAndAnswersOnce(
  locale: Locale,
  letterId: string,
  userEmail: string,
  petName: string,
  preferredScenery: string,
  personalityType: string,
  letter: string,
  letterStructure: GeneratedLetterStructure,
  mode: LetterMode,
  heroImageUrl: string | null,
  answers: AnswerInput[],
  options: { letterTone?: LetterTonePrefs["mood"]; includeHeroImage: boolean; includeArchiveFields: boolean; partnerId: string | null; partnerCode: string | null; petId: string | null; serviceChannel: string | null },
): Promise<SaveProfileResult> {
  const supabase = createSupabaseServerClient();
  if (!supabase) {
    return {
      ok: false,
      message:
        locale === "ko"
          ? "Supabase 환경 변수가 설정되지 않았습니다."
          : "Supabase environment variables are not configured.",
      retryable: false,
    };
  }

  const profileRow: Record<string, string | null> = {
    letter_id: letterId,
    user_email: userEmail,
    pet_name: petName,
    personality_type: personalityType,
    generated_letter: letter,
    generation_locale: locale,
    preferred_scenery: preferredScenery,
  };
  if (options.includeArchiveFields) {
    profileRow.pet_id = options.petId;
    profileRow.service_channel = options.serviceChannel;
  }
  if (options.includeHeroImage) {
    profileRow.hero_image_url = heroImageUrl;
  }
  // 귀속이 확정된 경우에만 쓴다. NULL(직접 유입)이면 컬럼을 아예 보내지 않아,
  // 재생성 시 기존 귀속을 실수로 지우지 않는다 — 첫 유입 경로가 정본이다.
  if (options.partnerId) {
    profileRow.partner_id = options.partnerId;
  }
  // partner_id 와 같은 규칙이다 — 확정된 경우에만 쓴다. 재생성 시 컬럼을 아예
  // 보내지 않아야 첫 유입 경로가 정본으로 남는다.
  if (options.partnerCode) {
    profileRow.partner_code = options.partnerCode;
  }

  if (options.letterTone) profileRow.letter_tone = options.letterTone;
  const upsertProfile = () => supabase.from("soul_trace_profiles").upsert(profileRow, { onConflict: "letter_id" });
  let { error: profileError } = await upsertProfile();
  if (options.letterTone && (profileError?.code === "PGRST204" || profileError?.code === "42703") &&
      profileError.message.includes("letter_tone")) {
    delete profileRow.letter_tone;
    ({ error: profileError } = await upsertProfile());
  }

  if (profileError) {
    const msg = profileError.message;
    logSupabaseFailure("profile upsert", profileError, {
      userEmail,
      columns: Object.keys(profileRow),
    });
    return {
      ok: false,
      message:
        locale === "ko"
          ? `프로필 저장 중 오류가 발생했습니다: ${msg}`
          : `Could not save profile: ${msg}`,
      retryable: isRetryableSupabaseMessage(msg),
    };
  }

  // Phase 5 presentation fields are deliberately written separately. Until its
  // migration is deployed, a missing new column must not break normal Soul Trace
  // letter saving or the existing result page.
  const { error: presentationError } = await supabase
    .from("soul_trace_profiles")
    .update({
      letter_title: letterStructure.title,
      letter_ending_phrase: letterStructure.endingPhrase,
      letter_mode: mode,
    })
    .eq("letter_id", letterId);
  if (presentationError) {
    logSupabaseFailure("persistent result fields", presentationError, { userEmail });
  }

  const answerRows = answers.map((item, index) => ({
    letter_id: letterId,
    user_email: userEmail,
    answer_order: index + 1,
    question: item.question,
    answer: item.answer,
  }));

  const { error: answerSaveError } = answerRows.length === 0 ? { error: null } : await supabase.from("soul_trace_answers")
    .upsert(answerRows, { onConflict: "letter_id,answer_order" });
  if (answerSaveError) {
    const msg = answerSaveError.message;
    logSupabaseFailure("answers insert", answerSaveError, {
      userEmail,
      rowCount: answerRows.length,
      answerOrders: answerRows.map((r) => r.answer_order),
    });
    return {
      ok: false,
      message:
        locale === "ko"
          ? `답변 저장 중 오류가 발생했습니다: ${msg}`
          : `Could not save answers: ${msg}`,
      retryable: isRetryableSupabaseMessage(msg),
    };
  }

  // 저장이 끝난 뒤에 **따로** 읽는다. upsert 문에 .select() 를 붙이지 않는 이유는,
  // 마이그레이션 전 환경에서 그 한 줄이 쓰기 자체를 실패시키기 때문이다.
  // 여기서는 실패해도 null 이 되고 편지는 이미 저장돼 있다.
  const { data: legacyLink } = await supabase
    .from("soul_trace_legacy_links")
    .select("pet_id")
    .eq("letter_id", letterId)
    .maybeSingle();
  const { data: savedSubmission } = await supabase
    .from("soul_trace_submissions")
    .select("pet_id, created_at")
    .eq("letter_id", letterId)
    .maybeSingle();
  const savedPetId = legacyLink?.pet_id ?? savedSubmission?.pet_id ?? null;
  if (options.petId && savedPetId !== options.petId) {
    return {
      ok: false,
      message: locale === "ko"
        ? "편지를 선택한 반려동물 프로필에 연결하지 못했습니다. 기존 데이터는 변경하지 않았습니다."
        : "The letter could not be linked to the selected pet. No existing pet data was changed.",
      retryable: false,
    };
  }
  const { data: savedProfile } = await supabase
    .from("soul_trace_profiles")
    .select("created_at")
    .eq("letter_id", letterId)
    .maybeSingle();
  let createdAt = typeof savedProfile?.created_at === "string" ? savedProfile.created_at : null;
  if (!createdAt) createdAt = typeof savedSubmission?.created_at === "string" ? savedSubmission.created_at : null;
  return {
    ok: true,
    letterId,
    petId: savedPetId ?? options.petId,
    createdAt,
  };
}

async function saveProfileAndAnswers(
  locale: Locale,
  letterId: string,
  userEmail: string,
  petName: string,
  preferredScenery: string,
  personalityType: string,
  letter: string,
  letterStructure: GeneratedLetterStructure,
  mode: LetterMode,
  heroImageUrl: string | null,
  answers: AnswerInput[],
  partnerId: string | null,
  partnerCode: string | null,
  petId: string | null,
  serviceChannel: string | null,
  letterTone?: LetterTonePrefs["mood"],
): Promise<SaveProfileResult> {
  const attempts = petId
    ? [
        { includeHeroImage: true, includeArchiveFields: true, partnerId, partnerCode, petId, serviceChannel },
        { includeHeroImage: false, includeArchiveFields: true, partnerId, partnerCode, petId, serviceChannel },
      ] as const
    : [
        { includeHeroImage: true, includeArchiveFields: true, partnerId, partnerCode, petId, serviceChannel },
        { includeHeroImage: true, includeArchiveFields: true, partnerId, partnerCode, petId, serviceChannel },
        { includeHeroImage: false, includeArchiveFields: false, partnerId, partnerCode, petId, serviceChannel },
      ] as const;

  let last: SaveProfileResult = {
    ok: false,
    message: locale === "ko" ? "저장에 실패했습니다." : "Could not save.",
    retryable: false,
  };

  for (let i = 0; i < attempts.length; i++) {
    last = await saveProfileAndAnswersOnce(
      locale,
      letterId,
      userEmail,
      petName,
      preferredScenery,
      personalityType,
      letter,
      letterStructure,
      mode,
      heroImageUrl,
      answers,
      { ...attempts[i]!, letterTone },
    );
    if (last.ok) return last;
    if (!last.retryable || i === attempts.length - 1) return last;
    await sleep(500 * (i + 1));
  }

  return last;
}

async function storeRegeneratedLetterLocale(
  userEmail: string,
  letterId: string,
  letter: string,
  letterStructure: GeneratedLetterStructure,
  mode: LetterMode,
  locale: Locale,
): Promise<boolean> {
  const supabase = createSupabaseServerClient();
  if (!supabase) return false;
  const { error } = await supabase
    .from("soul_trace_profiles")
    .update({ generated_letter: letter, generation_locale: locale })
    .eq("letter_id", letterId)
    .eq("user_email", userEmail);
  if (error) {
    logSupabaseFailure("language regeneration update", error, { userEmail, locale });
    return false;
  }

  const { error: presentationError } = await supabase
    .from("soul_trace_profiles")
    .update({
      letter_title: letterStructure.title,
      letter_ending_phrase: letterStructure.endingPhrase,
      letter_mode: mode,
    })
    .eq("letter_id", letterId)
    .eq("user_email", userEmail);
  if (presentationError) {
    logSupabaseFailure("persistent result locale fields", presentationError, {
      userEmail,
      locale,
    });
  }
  return true;
}

/**
 * 히어로 이미지를 **우리 스토리지**로 옮긴다 (Phase 24).
 *
 * DALL·E 가 준 주소는 한두 시간이면 죽는다. 고객이 편지를 보고 바로 Eternal Beam
 * 으로 넘어가면 그쪽이 제때 복사하지만, 이틀 뒤에 넘어가면 원본은 이미 없다 —
 * 편지 본문은 멀쩡한데 실물 편지에서 배경만 사라진다.
 *
 * **응답 전에** 마친다. 여기서 after() 로 미루면 함수가 먼저 종료되는 환경에서
 * 조용히 유실될 수 있고, 그러면 고치려던 결함이 그대로 남는다. 대신 비용은
 * 업로드 한 번뿐이다(이미 만든 이미지를 한 번 더 받아 넣는다).
 *
 * 실패해도 던지지 않는다 — hero_image_url 이 남아 있어 지금까지의 동작으로
 * 떨어질 뿐이다.
 */
async function persistHeroForLetter(
  letterId: string | null,
  heroImageUrl: string | null,
): Promise<void> {
  if (!letterId || !heroImageUrl) return;
  try {
    const ref = await persistHeroImage({
      letterId,
      heroImageUrl,
      storage: createHeroStorageFromEnv(),
    });
    if (!ref) {
      // 조용히 넘기지 않는다. 이 로그가 없으면 며칠 뒤 배경 없는 편지가
      // 인쇄된 뒤에야 알게 된다.
      console.error(
        `[generate-letter] 히어로 영구 보관 실패 — letter=${letterId}. ` +
          `원본이 만료되면 이 편지는 배경 없이 인쇄된다.`,
      );
    }
  } catch (reason) {
    console.error("[generate-letter] 히어로 영구 보관 중 예외:", reason);
  }
}

function letterSaveProof(letterId: string | null): string | null {
  if (!letterId) return null;
  return createResultSaveProof("letter", letterId, resultSaveSecret());
}

/** The cause is already logged; database messages are never sent to the browser. */
function saveFailureResponse(locale: Locale, letterKept: boolean): NextResponse {
  const error = letterKept
    ? locale === "ko"
      ? "편지는 완성됐지만 아직 저장하지 못했어요. 잠시 후 다시 시도하면 새로 쓰지 않고 저장해 드려요."
      : "Your letter is finished but could not be saved yet. Try again shortly and we will save it without writing a new one."
    : locale === "ko"
      ? "편지를 저장하지 못했어요. 잠시 후 다시 시도해 주세요."
      : "Your letter could not be saved. Please try again shortly.";
  return NextResponse.json({ error }, { status: 500 });
}

function scheduleGoogleSheetsIngest(args: {
  locale: Locale;
  userEmail: string;
  petName: string;
  preferredScenery: string;
  personalityType: string;
  personalitySummary: string;
  personalityTags: unknown;
  heroImageUrl: string | null;
  letter: string;
  answers: AnswerInput[];
}) {
  after(() => {
    const tags = Array.isArray(args.personalityTags)
      ? args.personalityTags.map((t) => String(t)).join(" · ")
      : "";
    void appendSoulTraceToGoogleSheets({
      locale: args.locale,
      userEmail: args.userEmail,
      petName: args.petName,
      preferredScenery: args.preferredScenery,
      personalityType: args.personalityType,
      personalitySummary: args.personalitySummary,
      personalityTags: tags,
      heroImageUrl: args.heroImageUrl,
      letterPreview: args.letter,
      answersJson: JSON.stringify(
        args.answers.map((a) => ({ question: a.question, answer: a.answer })),
      ),
    });
  });
}

function sseEncode(obj: unknown): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(obj)}\n\n`);
}

export async function POST(request: Request) {
  let activeRequestHash: string | null = null;
  const requestStartedAt = performance.now();
  const debugTiming = (stage: string) => {
    if (process.env.NODE_ENV === "development") {
      console.debug("[letter-timing:server]", stage, {
        elapsedMs: Math.round(performance.now() - requestStartedAt),
      });
    }
  };
  try {
    const raw = await request.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    }
    const memory = raw.version === 2 ? parseMemoryLetter(raw) : null;
    if (raw.version !== undefined && raw.version !== 1 && !memory) {
      return NextResponse.json({ error: "invalid_letter_request" }, { status: 400 });
    }
    const body: RequestBody = memory ? { ...memory } : raw;
    const locale: Locale = body.locale === "en" ? "en" : "ko";
    const mode: LetterMode = isLetterMode(body.mode) ? body.mode : DEFAULT_LETTER_MODE;
    if (body.privacyConsent !== true) {
      return err(locale, "privacyRequired", 400);
    }
    const workerJobId = request.headers.get("x-soul-trace-ai-job-id")?.trim() ?? "";
    const workerToken = request.headers.get("x-soul-trace-ai-worker-token") ?? "";
    const workerAuthorized = Boolean(
      process.env.AI_GENERATION_WORKER_SECRET &&
      workerToken &&
      workerToken === process.env.AI_GENERATION_WORKER_SECRET &&
      /^[a-f0-9]{64}$/i.test(workerJobId),
    );
    if (memory && workerAuthorized) {
      if (typeof raw.email !== "string" || typeof raw.authenticatedUserId !== "string") {
        return NextResponse.json({ error: "invalid_worker_input" }, { status: 400 });
      }
      body.email = raw.email;
      body.authenticatedUserId = raw.authenticatedUserId;
    }
    const authClient = await createSupabaseAuthServerClient();
    const authenticatedUser = authClient ? (await authClient.auth.getUser()).data.user : null;
    const authenticatedEmail = normalizeQuestionnaireEmail(authenticatedUser?.email ?? "");
    const submittedEmail = normalizeQuestionnaireEmail(body.email ?? "");
    if (authenticatedUser) {
      if (!authenticatedEmail) {
        return NextResponse.json({ error: "authentication_required" }, { status: 401 });
      }
      // The verified Supabase account, not a form field, owns this request.
      body.email = authenticatedEmail;
      body.authenticatedUserId = authenticatedUser.id;
    } else if (!workerAuthorized) {
      return NextResponse.json(
        { error: "authentication_required" },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!authenticatedUser && !isValidQuestionnaireEmail(submittedEmail)) {
      return NextResponse.json(
        { error: locale === "ko" ? "올바른 이메일 주소를 입력해주세요." : "Please enter a valid email address." },
        { status: 400 },
      );
    }
    const channel = parseServiceChannel(body.channel);
    if (channel && !isServiceChannelCompatible(channel, mode)) {
      return err(locale, "profileIncomplete", 400);
    }

    const ownershipClient = createSupabaseServerClient();
    const userEmail = authenticatedEmail || submittedEmail;
    if (!ownershipClient) {
      return NextResponse.json(
        { error: locale === "ko" ? "저장소에 연결할 수 없습니다." : "Could not connect to storage." },
        { status: 503 },
      );
    }

    // soul_trace_profiles intentionally stores one row per letter. This read
    // establishes the email ownership namespace without changing older records;
    // the save step creates a fresh letter row after generation succeeds.
    const { data: latestLetters, error: ownerLookupError } = await ownershipClient
      .from("soul_trace_profiles")
      .select("letter_id")
      .eq("user_email", userEmail)
      .order("created_at", { ascending: false })
      .limit(1);
    if (ownerLookupError) {
      logSupabaseFailure("email owner lookup", ownerLookupError, { userEmail });
      return NextResponse.json(
        { error: locale === "ko" ? "이메일 소유 정보를 확인할 수 없습니다." : "Could not establish email ownership." },
        { status: 503 },
      );
    }
    // A tab opened before an update sends no attemptId, so its rewrite would match the
    // finished job and get the same letter back. The latest saved letter stands in: it
    // changes once a letter is saved, while repeated clicks before that still share a job.
    // A worker replays the stored payload, which already holds the value used here.
    if (memory && !workerAuthorized) memory.attemptId ??= latestLetters?.[0]?.letter_id;

    const requestedPetId = typeof body.petId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.petId)
      ? body.petId
      : null;
    const isLanguageRerunOnly = body.skipImageGeneration === true && body.stream !== true;
    if (body.petId && !requestedPetId) {
      return NextResponse.json({ error: "Invalid pet selection." }, { status: 400 });
    }
    type SelectedPetRow = {
      pet_id: string;
      owner_user_id: string | null;
      pet_name: string;
      life_status?: string | null;
      species?: string | null;
      birthday?: string | null;
      adopted_on?: string | null;
      traits?: string | null;
      walking_habits?: string | null;
      special_behaviors?: string | null;
      family_stories?: string | null;
    };
    // Preference columns are independently deployed. Only the allowlisted
    // fields below may enter a memory letter, even if new columns appear.
    const petColumns = memory ? "*" : "pet_id, owner_user_id, pet_name, life_status, species, birthday, adopted_on, traits";
    let selectedPetForLetter: SelectedPetRow | null = null;
    if (requestedPetId) {
      const requestUserId = authenticatedUser?.id ?? (workerAuthorized ? body.authenticatedUserId ?? null : null);
      let ownedPet: SelectedPetRow | null = null;
      let ownedPetLookupError: { code?: string; message?: string; details?: string; hint?: string } | null = null;
      if (authenticatedUser && authClient) {
        const result = await authClient
          .from("soul_trace_pets")
          .select(petColumns)
          .eq("pet_id", requestedPetId)
          .eq("owner_user_id", authenticatedUser.id)
          .maybeSingle();
        ownedPet = result.data as SelectedPetRow | null;
        ownedPetLookupError = result.error;
      } else if (requestUserId) {
        const result = await ownershipClient
          .from("soul_trace_pets")
          .select(petColumns)
          .eq("pet_id", requestedPetId)
          .eq("owner_user_id", requestUserId)
          .maybeSingle();
        ownedPet = result.data as SelectedPetRow | null;
        ownedPetLookupError = result.error;
      }
      if (ownedPetLookupError) {
        logSupabaseFailure("Pet-First pet ownership lookup", ownedPetLookupError, { userEmail });
        return NextResponse.json({ error: "Could not verify pet ownership." }, { status: 503 });
      }

      // Several letters can link to one registered pet. An owned pet needs
      // no legacy fallback, and an existence lookup only needs one match.
      const { data: legacyLink, error: legacyLinkError } = ownedPet ? { data: null, error: null } : await ownershipClient
        .from("soul_trace_legacy_links")
        .select("pet_id")
        .eq("pet_id", requestedPetId)
        .eq("user_email", userEmail)
        .limit(1)
        .maybeSingle();
      if (legacyLinkError) {
        logSupabaseFailure("verified legacy pet ownership lookup", legacyLinkError, { userEmail });
        return NextResponse.json({ error: "Could not verify pet ownership." }, { status: 503 });
      }

      let linkedPetOwnerId: string | null = ownedPet?.owner_user_id ?? null;
      let linkedPet = ownedPet;
      let hasConflictingSubmissionOwner = false;
      if (!ownedPet && legacyLink) {
        const petResult = await ownershipClient
          .from("soul_trace_pets")
          .select(petColumns)
          .eq("pet_id", requestedPetId)
          .maybeSingle();
        if (petResult.error) {
          logSupabaseFailure("legacy pet owner lookup", petResult.error, { userEmail });
          return NextResponse.json({ error: "Could not verify pet ownership." }, { status: 503 });
        }
        linkedPet = petResult.data as SelectedPetRow | null;
        linkedPetOwnerId = linkedPet?.owner_user_id ?? null;
        if (requestUserId) {
          const submissionOwner = await ownershipClient
            .from("soul_trace_submissions")
            .select("owner_user_id")
            .eq("pet_id", requestedPetId)
            .not("owner_user_id", "is", null)
            .neq("owner_user_id", requestUserId)
            .limit(1)
            .maybeSingle();
          if (submissionOwner.error) {
            logSupabaseFailure("legacy pet submission owner lookup", submissionOwner.error, { userEmail });
            return NextResponse.json({ error: "Could not verify pet ownership." }, { status: 503 });
          }
          hasConflictingSubmissionOwner = Boolean(submissionOwner.data);
        }
      }
      const decision = decideLetterPetAccess({
        userId: requestUserId,
        requestedPetId,
        ownedPetId: ownedPet?.pet_id ?? null,
        verifiedLegacyLinkMatches: Boolean(
          legacyLink?.pet_id === requestedPetId &&
          (authenticatedUser?.email_confirmed_at || workerAuthorized),
        ),
        linkedPetOwnerId,
        hasConflictingSubmissionOwner,
      });
      if (!decision.allowed) {
        return NextResponse.json({ error: "Pet selection is unavailable." }, { status: 403 });
      }
      selectedPetForLetter = ownedPet ?? linkedPet;
      if (selectedPetForLetter) {
        const savedStatus = selectedPetForLetter.life_status;
        if (!isLanguageRerunOnly && (savedStatus === "living" || savedStatus === "memorial") && savedStatus !== mode) {
          return NextResponse.json({ error: "pet_life_status_mismatch", mode: savedStatus }, { status: 409 });
        }
        // Pet identity comes from the owned/verified record. Letter-specific
        // questionnaire answers remain request-local and never PATCH the profile.
        body.petName = selectedPetForLetter.pet_name;
        const savedPetType = petTypeFromSpecies(selectedPetForLetter.species);
        if (savedPetType) body.petType = savedPetType;
      }
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: friendlyGenerateError(locale) }, { status: 503 });
    }

    const petProfile = memory ? null : parsePetProfileFromBody(body);
    const answers = body.answers ?? [];
    if (memory && (!selectedPetForLetter?.pet_name.trim() || !body.authenticatedUserId)) {
      return NextResponse.json({ error: "pet_unavailable" }, { status: 403 });
    }
    if (!memory && !petProfile) {
      return err(locale, "profileIncomplete", 400);
    }
    if (
      petProfile && (petProfile.letterRecipient === "byName" || petProfile.letterRecipient === "custom") &&
      !petProfile.letterRecipientDetail.trim()
    ) {
      return err(locale, "profileIncomplete", 400);
    }
    // 파트너 귀속은 **서버가** 정한다. 코드가 틀렸거나 꺼졌으면 조용히 null —
    // 편지 생성을 막지 않는다(고객 잘못이 아니다). 틀린 귀속보다 없는 귀속이 낫다.
    let partnerId: string | null = null;
    let partnerCode: string | null = null;
    {
      const sb = createSupabaseServerClient();
      if (sb) {
        const partner = await resolvePartnerCode(sb, body.partnerCode);
        partnerId = partner?.partnerId ?? null;
        // 코드도 함께 남긴다. 한 파트너가 지점·캠페인별로 여러 코드를 갖는 것이
        // 설계 전제인데(Phase 15), 어느 코드가 데려왔는지 남지 않으면 그 구분이
        // 정산에서 사라진다. **확정된 코드만** 쓴다 — 요청 본문 값이 아니다.
        partnerCode = partner?.partnerCode ?? null;
        if (body.partnerCode && !partner) {
          console.warn("[generate-letter] 알 수 없거나 비활성인 파트너 코드 — 귀속 없이 진행");
        }
      }
    }

    const tonePrefs: LetterTonePrefs | null = memory
      ? { mood: memory.tone, length: "normal", options: [] }
      : parseTonePrefs(body);
    if (!tonePrefs) {
      return err(locale, "profileIncomplete", 400);
    }
    const petName = petProfile?.petName ?? selectedPetForLetter!.pet_name.trim();
    const letterName = petProfile ? letterPetName(petProfile) : petName;
    const title = petProfile ? generatedLetterTitle(locale, petProfile, mode)
      : locale === "ko" ? letterName + "의 편지" : "A letter from " + letterName;
    const preferredScenery = memory ? "" : sceneryFallback(locale);
    const profilePromptBlock = [
      petProfile ? buildPetProfilePromptBlock(locale, petProfile, mode) : "",
      buildPetLetterContextBlock(selectedPetForLetter ? {
        petId: selectedPetForLetter.pet_id,
        petName: selectedPetForLetter.pet_name,
        lifeStatus: selectedPetForLetter.life_status === "living" || selectedPetForLetter.life_status === "memorial"
          ? selectedPetForLetter.life_status
          : "unspecified",
        species: selectedPetForLetter.species ?? null,
        birthday: selectedPetForLetter.birthday ?? null,
        adoptedOn: selectedPetForLetter.adopted_on ?? null,
        traits: selectedPetForLetter.traits ?? null,
      } : null, locale),
    ].filter(Boolean).join("\n\n");
    const tonePromptBlock = memory ? "" : buildTonePromptBlock(
      locale,
      tonePrefs,
      locale === "ko" ? ko : en,
      mode,
    );

    if (!memory) {
      const expectedAnswerCount = memoryQuestionCount(channel, mode) + TONE_STEP_COUNT;
      if (!Array.isArray(answers) || answers.length !== expectedAnswerCount) {
        return NextResponse.json(
          {
            error: locale === "ko"
              ? `현재 설문 답변 ${expectedAnswerCount}개가 필요합니다.`
              : `${expectedAnswerCount} questionnaire answers are required.`,
          },
          { status: 400 },
        );
      }

      const memoryCount = memoryQuestionCount(channel, mode);
      const memoryQuestions = activeMemoryQuestions(locale === "ko" ? ko : en, mode, channel);
      for (let i = 0; i < memoryCount; i++) {
        if (isMemoryQuestionRequired(memoryQuestions[i]) && !answers[i]?.answer?.trim()) {
          return NextResponse.json(
            {
              error: locale === "ko"
                ? "필수 기억 질문에 답해 주세요."
                : "Please answer every required memory question.",
            },
            { status: 400 },
          );
        }
      }
    }

    const journey = memory
      ? await readLetterMemories(ownershipClient, body.authenticatedUserId!, memory, workerAuthorized ? workerJobId : null)
      : null;
    if (memory && !journey) {
      return NextResponse.json({ error: "memory_unavailable" }, { status: 403 });
    }
    const memoryFacts = memory && journey ? JSON.stringify({
      profile: {
        petName,
        details: profilePromptBlock || undefined,
        walkingHabits: selectedPetForLetter?.walking_habits?.trim() || undefined,
        specialBehaviors: selectedPetForLetter?.special_behaviors?.trim() || undefined,
        familyStories: selectedPetForLetter?.family_stories?.trim() || undefined,
      },
      journey: journey.facts,
      personalMessage: memory.personalMessage,
    }) : null;
    // The leading newline lets a profile with favourites only split correctly.
    const petNotes = splitPetNotes("\n" + (selectedPetForLetter?.traits?.trim() ?? ""));
    const memoryPrompt = memory && journey ? buildMemoryLetterPrompt({
      locale, mode, tone: memory.tone, petName,
      profile: {
        species: selectedPetForLetter?.species,
        personality: petNotes.personality,
        favorites: petNotes.favorites,
        walking: selectedPetForLetter?.walking_habits,
        behaviors: selectedPetForLetter?.special_behaviors,
        stories: selectedPetForLetter?.family_stories,
      },
      memories: journey.facts,
      message: memory.personalMessage,
      turn: memory.turn ?? 0,
      today: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" }),
      stream: memory.stream,
    }) : null;
    const finishMemory = memoryPrompt
      ? (letter: string, endings: unknown) =>
          finishMemoryLetter(letter, endings, { locale, petName, turn: memory?.turn ?? 0, plan: memoryPrompt.plan })
      : undefined;
    const promptFormattedAnswers = memoryFacts ?? answers
      .map((item, index) => {
        const q = clampPromptField(item.question, PROMPT_Q_MAX);
        const a = clampPromptField(item.answer, PROMPT_A_MAX);
        return `${index + 1}. Q: ${q}\nA: ${a}`;
      })
      .join("\n\n");
    const allowedCrossLanguageText = [
      petName,
      petProfile?.petNickname ?? "",
      petProfile?.letterRecipientDetail ?? "",
      ...extractExplicitlyPreservedPhrases(memory ? [
        memory.personalMessage ?? "",
        ...(journey?.facts.flatMap(f => [f.title ?? "", f.story ?? ""]) ?? []),
      ] : answers.map((item) => item.answer)),
    ].filter((value) => value.trim().length > 0);
    const generationKey = generationCacheKey(userEmail, mode, locale);

    /** 언어 전환만: stream 없음 + skipImageGeneration — 기존 편지·배경 유지한 채 문구만 다시 생성 */
    const existingLetterId = typeof body.letterId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.letterId)
      ? body.letterId
      : null;
    const persistenceLetterId = isLanguageRerunOnly ? existingLetterId : crypto.randomUUID();
    if (isLanguageRerunOnly) {
      if (!existingLetterId) {
        return NextResponse.json({ error: "Invalid letter selection." }, { status: 400 });
      }
      const requestUserId = authenticatedUser?.id ?? (workerAuthorized ? body.authenticatedUserId ?? null : null);
      let userLetter = null as { letter_id: string; pet_id: string | null } | null;
      let userLetterError: { code?: string; message?: string; details?: string; hint?: string } | null = null;
      if (authenticatedUser && authClient) {
        const lookup = await authClient
          .from("soul_trace_submissions")
          .select("letter_id, pet_id")
          .eq("letter_id", existingLetterId)
          .eq("owner_user_id", authenticatedUser.id)
          .maybeSingle();
        userLetter = lookup.data as typeof userLetter;
        userLetterError = lookup.error;
      } else if (requestUserId) {
        const lookup = await ownershipClient
          .from("soul_trace_submissions")
          .select("letter_id, pet_id")
          .eq("letter_id", existingLetterId)
          .eq("owner_user_id", requestUserId)
          .maybeSingle();
        userLetter = lookup.data as typeof userLetter;
        userLetterError = lookup.error;
      }
      if (userLetterError) {
        logSupabaseFailure("authenticated letter ownership lookup", userLetterError, { userEmail });
        return NextResponse.json({ error: "Could not verify letter ownership." }, { status: 503 });
      }

      let legacyLetterAllowed = false;
      let linkedLetterPetId: string | null = userLetter?.pet_id ?? null;
      if (!userLetter) {
        const { data: submission, error: submissionError } = await ownershipClient
          .from("soul_trace_submissions")
          .select("owner_user_id, pet_id")
          .eq("letter_id", existingLetterId)
          .maybeSingle();
        if (submissionError) {
          logSupabaseFailure("legacy submission owner lookup", submissionError, { userEmail });
          return NextResponse.json({ error: "Could not verify letter ownership." }, { status: 503 });
        }
        if (submission?.owner_user_id && submission.owner_user_id !== requestUserId) {
          return NextResponse.json({ error: "Letter selection is unavailable." }, { status: 403 });
        }
        const { data: emailLetter, error: emailLetterError } = await ownershipClient
          .from("soul_trace_profiles")
          .select("letter_id")
          .eq("letter_id", existingLetterId)
          .eq("user_email", userEmail)
          .maybeSingle();
        if (emailLetterError) {
          logSupabaseFailure("verified legacy letter ownership lookup", emailLetterError, { userEmail });
          return NextResponse.json({ error: "Could not verify letter ownership." }, { status: 503 });
        }
        const { data: legacyLetterLink, error: legacyLetterLinkError } = await ownershipClient
          .from("soul_trace_legacy_links")
          .select("pet_id")
          .eq("letter_id", existingLetterId)
          .maybeSingle();
        if (legacyLetterLinkError) {
          logSupabaseFailure("legacy letter pet lookup", legacyLetterLinkError, { userEmail });
          return NextResponse.json({ error: "Could not verify letter ownership." }, { status: 503 });
        }
        linkedLetterPetId = legacyLetterLink?.pet_id ?? submission?.pet_id ?? null;
        const verifiedLegacyAccount = Boolean(
          requestUserId && (authenticatedUser?.email_confirmed_at || workerAuthorized),
        );
        legacyLetterAllowed = verifiedLegacyAccount && Boolean(emailLetter) &&
          (!submission?.owner_user_id || submission.owner_user_id === requestUserId);
      }
      if (!userLetter && !legacyLetterAllowed) {
        return NextResponse.json({ error: "Letter selection is unavailable." }, { status: 403 });
      }
      if (!letterMatchesSelectedPet(linkedLetterPetId, requestedPetId)) {
        return NextResponse.json({ error: "Letter selection is unavailable." }, { status: 403 });
      }
    }

    // The hash is derived from the complete logical payload, not a browser flag,
    // so duplicate requests from retries or other tabs converge on one durable job.
    const queueInput = memory ? {
      ...memory, email: userEmail, authenticatedUserId: body.authenticatedUserId,
      contextHash: await sha256Hex(JSON.stringify([memoryFacts, journey?.paths])),
    } : body;
    const aiRequestHash = await sha256Hex(canonicalJson(queueInput));
    const workerJob = workerAuthorized ? await readAiGenerationJob(workerJobId) : null;
    const isAuthorizedWorkerJob = Boolean(
      workerJob &&
      workerJob.request_hash === aiRequestHash &&
      workerJob.generation_kind === "letter" &&
      workerJob.status === "processing",
    );

    if (workerAuthorized && !isAuthorizedWorkerJob) {
      return NextResponse.json({ error: "Generation not found." }, { status: 404 });
    }

    const workerAvailable = Boolean(process.env.AI_GENERATION_WORKER_SECRET?.trim());
    const letterJob = {
      idempotencyKey: await aiGenerationIdempotencyKey("letter", aiRequestHash),
      requestHash: aiRequestHash,
    };

    /** Saves a finished letter. If that fails, the letter is kept so only the save is repeated. */
    const saveFinishedLetter = async (finished: UnsavedLetter): Promise<NextResponse> => {
      const { heroImageUrl } = finished;
      const saveResult = await saveProfileAndAnswers(
        locale,
        finished.letterId,
        userEmail,
        petName,
        preferredScenery,
        finished.personalityType,
        finished.letter,
        finished.letterStructure,
        mode,
        heroImageUrl,
        answers,
        partnerId,
        partnerCode,
        requestedPetId,
        channel,
        memory?.tone,
      ).catch((): SaveProfileResult => ({
        ok: false,
        message: locale === "ko" ? "저장에 실패했습니다." : "Could not save.",
        retryable: true,
      }));
      if (!saveResult.ok) {
        const kept = await keepUnsavedLetter(ownershipClient, letterJob, finished, { workerAvailable });
        if (kept === "lost") await failAiGeneration("letter", aiRequestHash, "persistence_failed");
        scheduleAiGenerationWorker(request, kept === "queued" ? { queuedKnown: true } : undefined);
        if (kept === "queued" && !isAuthorizedWorkerJob) {
          return NextResponse.json(
            { status: "queued", jobId: letterJob.idempotencyKey },
            { status: 202, headers: { "Retry-After": "5" } },
          );
        }
        return saveFailureResponse(locale, kept !== "lost");
      }

      await persistHeroForLetter(saveResult.letterId, heroImageUrl);

      scheduleGoogleSheetsIngest({
        locale,
        userEmail,
        petName,
        preferredScenery,
        personalityType: finished.personalityType,
        personalitySummary: finished.personalitySummary,
        personalityTags: finished.personalityTags,
        heroImageUrl,
        letter: finished.letter,
        answers,
      });

      const completedPayload = {
        ...finished,
        endingPhrase: finished.letterStructure.endingPhrase,
        savedPetName: letterName,
        createdAt: saveResult.createdAt,
        persistenceFailed: false,
        // Eternal Beam 핸드오프의 source_letter_id. 마이그레이션 전이면 null 이다.
        letterId: saveResult.letterId,
        saveProof: letterSaveProof(saveResult.letterId),
        petId: saveResult.petId,
        generationLocale: locale,
        generationCacheKey: generationKey,
      };
      await completeAiGeneration("letter", aiRequestHash, completedPayload);
      scheduleAiGenerationWorker(request);
      return NextResponse.json(completedPayload);
    };

    // A letter that was written but not saved is saved now, not written again.
    const unsavedLetter = isAuthorizedWorkerJob
      ? readUnsavedLetter(workerJob?.result)
      : await claimUnsavedLetter(ownershipClient, letterJob, AI_JOB_LEASE_SECONDS);
    if (unsavedLetter) return saveFinishedLetter(unsavedLetter);

    if (isAuthorizedWorkerJob) {
      activeRequestHash = aiRequestHash;
    } else {
      const admission = await acquireAiGeneration({
        request,
        kind: "letter",
        requestHash: aiRequestHash,
        identity: userEmail,
      });
      if (admission.decision === "succeeded") {
        return NextResponse.json(admission.result, {
          headers: { "X-Idempotent-Replay": "true" },
        });
      }
      if (admission.decision === "acquired" || admission.decision === "queued") {
        const attached = await attachAiGenerationInput({
          kind: "letter",
          requestHash: aiRequestHash,
          payload: queueInput as unknown as Record<string, unknown>,
          ownerIdentity: userEmail,
        });
        if (!attached) {
          await failAiGeneration("letter", aiRequestHash, "queue_input_failed");
          scheduleAiGenerationWorker(request);
          return Response.json(
            { error: "Your letter could not be placed in the generation queue. Please try again shortly." },
            { status: 503, headers: { "Retry-After": "15" } },
          );
        }
      }
      if (admission.decision === "queued") {
        scheduleAiGenerationWorker(request, { queuedKnown: true });
      }
      if (admission.decision !== "acquired") return guardHttpResponse(admission);
      activeRequestHash = aiRequestHash;
    }

    const languageInstruction =
      locale === "ko"
        ? [
            "필수: personalityType, personalitySummary, personalityTags, letter, endingPhrase 다섯 필드는 모두 한국어로만 작성한다. 설문 답이 영어여도 모두 한국어로 서술한다.",
            "출력은 유효한 UTF-8 한글·기호만 사용하고, JSON 문자열 안에서 줄이 중간에 끊기지 않게 완전한 문장으로 마무리한다.",
            "letter만 1인칭 아이 대화 톤. personalitySummary는 제3자 분석 문체만.",
            "letter는 설문의 실제 장면에서 자연스럽게 시작하고 질문 순서를 그대로 따르지 않는다. 상대는 엄마·아빠 등 선택한 호칭만 쓰고 '너'·'너희'는 금지한다.",
            "letter는 정상 본문만 담는다. endingPhrase는 줄바꿈 없는 짧은 한국어 한 문장만 담고, 본문 마지막 문단을 잘라 옮기지 않는다. AI·시·광고 문체 금지.",
            "letter 길이는 [편지 톤] 블록의 유연한 지침을 따른다. 고정 인사나 필수 마무리 문장을 추가하지 않는다.",
            "응답에 stop 시퀀스 문자열이나 메타 지시문, 프롬프트·시스템 언급을 섞어 넣지 마라.",
          ].join("\n")
        : [
            "MANDATORY: personalityType, personalitySummary, personalityTags, letter, and endingPhrase must be entirely in natural English.",
            "letter: first-person spoken voice. Begin with one of the controlled, recipient-safe salutations in the addressing rules, then make the pet identity clear. Do not default to 'Hey'. Conversation, not an AI essay.",
            "personalitySummary: third-person gentle analyst for parents—not the pet speaking; no first-person pet voice there.",
            "personalityTags: JSON array of exactly three short tags.",
            "Use the most meaningful answered memories without following questionnaire order or forcing every answer into equal space. Length follows the flexible [Letter tone] guidance. Create a fresh memory-led opening and closing with no reusable phrase.",
            "letter contains complete normal body paragraphs only. endingPhrase is one original 3-8 word sentence with no newline; never derive it by splitting or truncating the last body paragraph.",
            "Do not include meta-instructions, stop-sequence markers, or prompt/system/model/API wording in the output.",
          ].join("\n");

    const openai = new OpenAI({ apiKey });

    const memoryContent = memoryPrompt && journey
      ? await letterContent(ownershipClient, memoryPrompt.user, memoryPrompt.plan.photoIndexes.map(index => journey.paths[index]))
      : null;
    const userPayload = memory ? "" :
      locale === "ko"
        ? [
            "Return JSON only with these exact keys: personalityType, personalitySummary, personalityTags, letter, endingPhrase.",
            "",
            profilePromptBlock,
            "",
            tonePromptBlock,
            "",
            "[아이 이름 — 편지에서 자연스럽게 부를 것 (애칭 우선)]",
            letterName,
            "",
            "[현재 설문 답변 — 편지에 사용할 수 있는 유일한 사실. 답변에 없는 일은 짓지 말 것]",
            promptFormattedAnswers,
          ].join("\n")
        : [
            "Return JSON only with these exact keys: personalityType, personalitySummary, personalityTags, letter, endingPhrase.",
            "",
            profilePromptBlock,
            "",
            tonePromptBlock,
            "",
            "[Companion’s name — use naturally in the letter (nickname first)]",
            letterName,
            "",
            "[Survey Q&As — the letter's only facts. Select and connect the most meaningful answered memories; do not follow questionnaire order or invent anything.]",
            promptFormattedAnswers,
          ].join("\n");

    const channelAwareUserPayload = withServiceChannelPrompt(userPayload, channel);

    const skipImageGeneration = body.skipImageGeneration === true;
    const existingHeroImageUrl =
      typeof body.existingHeroImageUrl === "string" && body.existingHeroImageUrl.trim().length > 0
        ? body.existingHeroImageUrl.trim()
        : null;

    if (body.stream === true) {
      const userLetterPayload = memory ? "" :
        locale === "ko"
          ? [
              profilePromptBlock,
              "",
              tonePromptBlock,
              "",
              "[아이 이름 — 편지에서 자연스럽게 부를 것 (애칭 우선)]",
              letterName,
              "",
              "[현재 설문 답변 — 편지에 사용할 수 있는 유일한 사실. 답변에 없는 일은 짓지 말 것]",
              promptFormattedAnswers,
            ].join("\n")
          : [
              profilePromptBlock,
              "",
              tonePromptBlock,
              "",
              "[Companion’s name — use naturally in the letter (nickname first)]",
              letterName,
              "",
              "[Survey Q&As — the letter's only facts. Select and connect the most meaningful answered memories; do not follow questionnaire order or invent anything.]",
              promptFormattedAnswers,
          ].join("\n");

      const channelAwareUserLetterPayload = withServiceChannelPrompt(userLetterPayload, channel);

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let openAIStage = "letter-stream";
          const send = (payload: unknown) => {
            controller.enqueue(sseEncode(payload));
          };
          try {
            let heroImageUrl: string | null = null;
            let heroImageSkipped = false;

            const imageTask = (async () => {
              if (skipImageGeneration) {
                heroImageUrl = existingHeroImageUrl;
                heroImageSkipped = !heroImageUrl;
                send({ type: "hero", heroImageUrl, heroImageSkipped });
                return;
              }
              if (memory || envSkipsHeroImage()) {
                heroImageUrl = null;
                heroImageSkipped = true;
                send({ type: "hero", heroImageUrl: null, heroImageSkipped: true });
                return;
              }
              try {
                const imagePrompt = buildHeroImagePrompt(
                  promptFormattedAnswers,
                  letterName,
                  preferredScenery,
                  locale,
                );
                const img = await openai.images.generate({
                  model: "dall-e-3",
                  prompt: imagePrompt,
                  n: 1,
                  size: "1024x1024",
                  quality: "standard",
                }, OPENAI_IMAGE_OPTIONS);
                const url = img.data?.[0]?.url ?? null;
                heroImageUrl = url;
                heroImageSkipped = !url;
                send({ type: "hero", heroImageUrl: url, heroImageSkipped: !url });
              } catch {
                heroImageUrl = null;
                heroImageSkipped = true;
                send({ type: "hero", heroImageUrl: null, heroImageSkipped: true });
              }
            })();

            debugTiming("OpenAI letter request begins");
            const letterStream = await openai.chat.completions.create({
              ...LETTER_CHAT_MODEL,
              temperature: 0.85,
              max_completion_tokens: 2200,
              stream: true,
              messages: [
                {
                  role: "system",
                  content: memoryPrompt ? memoryPrompt.system : [
                    plainLetterSystemPrompt(
                      locale,
                      petProfile!,
                      letterName,
                      preferredScenery,
                      mode,
                    ),
                    plainLetterLanguageInstruction(locale),
                  ].join("\n\n"),
                },
                { role: "user", content: memoryContent ?? channelAwareUserLetterPayload },
              ],
            }, OPENAI_CHAT_OPTIONS);

            let fullLetter = "";
            let sawFirstLetterChunk = false;
            for await (const chunk of letterStream) {
              const delta = chunk.choices[0]?.delta?.content ?? "";
              if (delta) {
                if (!sawFirstLetterChunk) {
                  sawFirstLetterChunk = true;
                  debugTiming("first OpenAI text chunk");
                }
                fullLetter += delta;
                send({ type: "letter", delta });
              }
            }
            debugTiming("OpenAI letter stream completes");

            let letterStructure = parseMarkedLetter(
              title,
              fullLetter,
              locale,
            );
            if (finishMemory) {
              const finished = finishMemory(letterStructure.paragraphs.join("\n\n"), letterStructure.endingPhrase);
              letterStructure = createGeneratedLetterStructure(title, finished.letter, finished.endingPhrase, locale);
            }
            openAIStage = "language-validation";
            letterStructure =
              (await correctLetterLanguageOnce(
                openai,
                locale,
                letterStructure,
                allowedCrossLanguageText,
              )) ?? letterStructure;
            if (!letterMatchesLocale(letterStructure, locale, allowedCrossLanguageText)) {
              await failAiGeneration("letter", aiRequestHash, "language_validation_failed");
              scheduleAiGenerationWorker(request);
              send({ type: "error", message: friendlyGenerateError(locale) });
              controller.close();
              return;
            }
            const trimmedLetter = serializeGeneratedLetter(letterStructure);
            if (!trimmedLetter || (!memory && !letterStructure.endingPhrase)) {
              await failAiGeneration("letter", aiRequestHash, "invalid_ai_response");
              scheduleAiGenerationWorker(request);
              send({ type: "error", message: friendlyGenerateError(locale) });
              controller.close();
              return;
            }

            await imageTask;

            openAIStage = "personality-extraction";
            const personality = await extractPersonalityFields(
              openai,
              locale,
              trimmedLetter,
              letterName,
              promptFormattedAnswers,
              Boolean(memory),
            );
            if (!personality.ok) {
              await failAiGeneration("letter", aiRequestHash, "invalid_ai_response");
              scheduleAiGenerationWorker(request);
              send({ type: "error", message: friendlyGenerateError(locale) });
              controller.close();
              return;
            }

            debugTiming("persistence begins");
            const saveResult = await saveProfileAndAnswers(
              locale,
              persistenceLetterId!,
              userEmail,
              petName,
              preferredScenery,
              personality.personalityType,
              trimmedLetter,
              letterStructure,
              mode,
              heroImageUrl,
              answers,
              partnerId,
              partnerCode,
              requestedPetId,
              channel,
              memory?.tone,
            );
            debugTiming("persistence completes");
            let keptUnsaved = false;
            if (!saveResult.ok) {
              // **성공인 척하지 않는다.** 여기서 조용히 넘어가면 사용자는 완벽한
              // 편지를 보고, 서버에는 아무것도 남지 않는다 — 편지를 되찾을 방법도,
              // Eternal Beam 으로 넘길 방법도 사라진다. 실제로 그 상태였다.
              console.error(
                `[generate-letter] 저장 최종 실패 — user=${userEmail} ` +
                  `retryable=${saveResult.retryable} message=${saveResult.message}`,
              );
              // The reader still sees the letter now; the worker keeps trying to save it.
              keptUnsaved = await keepUnsavedLetter(ownershipClient, letterJob, {
                letterId: persistenceLetterId!,
                letter: trimmedLetter,
                letterStructure,
                personalityType: personality.personalityType,
                personalitySummary: personality.personalitySummary,
                personalityTags: personality.personalityTags,
                heroImageUrl,
                heroImageSkipped,
              }, { workerAvailable }) !== "lost";
            } else {
              // 편지가 저장된 뒤에 부른다 — letter_id 가 있어야 객체 경로가
              // 결정되고, 그래야 같은 편지가 한 객체로 수렴한다.
              await persistHeroForLetter(saveResult.letterId, heroImageUrl);
              scheduleGoogleSheetsIngest({
                locale,
                userEmail,
                petName,
                preferredScenery,
                personalityType: personality.personalityType,
                personalitySummary: personality.personalitySummary,
                personalityTags: personality.personalityTags,
                heroImageUrl,
                letter: trimmedLetter,
                answers,
              });
            }

            const completedPayload = {
              type: "done",
              personalityType: personality.personalityType,
              personalitySummary: personality.personalitySummary,
              personalityTags: personality.personalityTags,
              letter: trimmedLetter,
              letterStructure,
              heroImageUrl,
              heroImageSkipped,
              savedPetName: letterName,
              createdAt: saveResult.ok ? saveResult.createdAt : null,
              persistenceFailed: !saveResult.ok,
              // Eternal Beam 핸드오프의 source_letter_id. 저장이 실패했거나
              // 마이그레이션 전이면 null 이다 — 편지 표시는 그대로 동작한다.
              letterId: saveResult.ok ? saveResult.letterId : null,
              saveProof: saveResult.ok ? letterSaveProof(saveResult.letterId) : null,
              petId: saveResult.ok ? saveResult.petId : requestedPetId,
              generationLocale: locale,
              generationCacheKey: generationKey,
            };
            if (!keptUnsaved) await completeAiGeneration("letter", aiRequestHash, completedPayload);
            scheduleAiGenerationWorker(request, keptUnsaved ? { queuedKnown: true } : undefined);
            send(completedPayload);
            controller.close();
          } catch (error) {
            logOpenAIStageFailure(openAIStage, error);
            await failAiGeneration("letter", aiRequestHash, "generation_failed");
            scheduleAiGenerationWorker(request);
            send({ type: "error", message: friendlyGenerateError(locale) });
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const letterPromise = openai.chat.completions.create({
      ...LETTER_CHAT_MODEL,
      temperature: 0.85,
      max_completion_tokens: 2200,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: memoryPrompt ? memoryPrompt.system : [
            letterRoleAndStyle(locale, petProfile!, letterName, mode),
            languageInstruction,
          ].join(
            "\n\n",
          ),
        },
        {
          role: "user",
          content: memoryContent ?? channelAwareUserPayload,
        },
      ],
    }, OPENAI_CHAT_OPTIONS);

    let parsed: ParsedResponse;
    let heroImageUrl: string | null = null;
    let heroImageSkipped = false;

    if (skipImageGeneration) {
      let completion: Awaited<typeof letterPromise>;
      try {
        completion = await letterPromise;
      } catch (reason) {
        throw reason;
      }
      const maybeParsed = parseLetterCompletion(completion, locale, finishMemory);
      if (maybeParsed instanceof NextResponse) {
        await failAiGeneration("letter", aiRequestHash, "invalid_ai_response");
        scheduleAiGenerationWorker(request);
        return maybeParsed;
      }
      parsed = maybeParsed;
      heroImageUrl = existingHeroImageUrl;
      heroImageSkipped = !heroImageUrl;
    } else if (memory || envSkipsHeroImage()) {
      let completion: Awaited<typeof letterPromise>;
      try {
        completion = await letterPromise;
      } catch (reason) {
        throw reason;
      }
      const maybeParsed = parseLetterCompletion(completion, locale, finishMemory);
      if (maybeParsed instanceof NextResponse) {
        await failAiGeneration("letter", aiRequestHash, "invalid_ai_response");
        scheduleAiGenerationWorker(request);
        return maybeParsed;
      }
      parsed = maybeParsed;
      heroImageUrl = null;
      heroImageSkipped = true;
    } else {
      const imagePrompt = buildHeroImagePrompt(
        promptFormattedAnswers,
        letterName,
        preferredScenery,
        locale,
      );
      const imagePromise = openai.images.generate({
        model: "dall-e-3",
        prompt: imagePrompt,
        n: 1,
        size: "1024x1024",
        quality: "standard",
      }, OPENAI_IMAGE_OPTIONS);

      const [letterSettled, imageSettled] = await Promise.allSettled([letterPromise, imagePromise]);

      if (letterSettled.status === "rejected") {
        throw letterSettled.reason;
      }

      const completion = letterSettled.value;
      const maybeParsed = parseLetterCompletion(completion, locale, finishMemory);
      if (maybeParsed instanceof NextResponse) {
        await failAiGeneration("letter", aiRequestHash, "invalid_ai_response");
        scheduleAiGenerationWorker(request);
        return maybeParsed;
      }
      parsed = maybeParsed;

      if (imageSettled.status === "fulfilled") {
        const rows = imageSettled.value.data;
        const url = rows?.[0]?.url;
        heroImageUrl = url ?? null;
        if (!heroImageUrl) {
          heroImageSkipped = true;
        }
      } else {
        heroImageSkipped = true;
      }
    }

    let letterStructure = createGeneratedLetterStructure(
      title,
      parsed.letter,
      parsed.endingPhrase,
      locale,
    );
    letterStructure =
      (await correctLetterLanguageOnce(
        openai,
        locale,
        letterStructure,
        allowedCrossLanguageText,
      )) ?? letterStructure;
    if (!letterMatchesLocale(letterStructure, locale, allowedCrossLanguageText)) {
      await failAiGeneration("letter", aiRequestHash, "language_validation_failed");
      scheduleAiGenerationWorker(request);
      return NextResponse.json({ error: friendlyGenerateError(locale) }, { status: 502 });
    }
    const serializedLetter = serializeGeneratedLetter(letterStructure);

    /**
     * 언어 전환은 이미 만들어진 편지의 표시 언어만 바꾼다.
     * 로컬처럼 Supabase 가 없는 환경에서도 동작해야 하고, 번역할 때마다 기존
     * 저장 레코드와 답변을 다시 쓰는 것도 불필요하므로 여기서 바로 반환한다.
     */
    if (isLanguageRerunOnly) {
      const regenerationStored = await storeRegeneratedLetterLocale(
        userEmail,
        persistenceLetterId ?? "",
        serializedLetter,
        letterStructure,
        mode,
        locale,
      );
      const completedPayload = {
        ...parsed,
        letter: serializedLetter,
        letterStructure,
        heroImageUrl,
        heroImageSkipped,
        savedPetName: letterName,
        generationLocale: locale,
        generationCacheKey: generationKey,
        persistenceFailed: !regenerationStored,
      };
      await completeAiGeneration("letter", aiRequestHash, completedPayload);
      scheduleAiGenerationWorker(request);
      return NextResponse.json(completedPayload);
    }

    return await saveFinishedLetter({
      letterId: persistenceLetterId!,
      letter: serializedLetter,
      letterStructure,
      personalityType: parsed.personalityType,
      personalitySummary: parsed.personalitySummary,
      personalityTags: parsed.personalityTags,
      heroImageUrl,
      heroImageSkipped,
    });
  } catch (error) {
    logGenerationFailure(error);
    if (activeRequestHash) {
      await failAiGeneration("letter", activeRequestHash, "generation_failed");
      scheduleAiGenerationWorker(request);
    }
    return aiUpstreamHttpResponse(error, friendlyGenerateError("ko"));
  }
}
