"use client";

import { CompositionPrint } from "./composition-print";
import { useSearchParams } from "next/navigation";
import { changeResultUrl, ResultRecovery, newResultKey } from "./polaroid-result-navigation";

/* eslint-disable @next/next/no-img-element -- Phase 2 previews use local blob URLs and stay client-side. */

import { LanguageToggle } from "@/components/language-toggle";
import { BackNavLink, useBackHref, useWithBack } from "@/components/storybook/story-back";
import { BrandMark } from "@/components/storybook/brand-mark";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { PolaroidPhotoPicker, type PolaroidArchivePhoto } from "@/components/polaroid-photo-picker";
import { PolaroidComposeScreen } from "@/components/polaroid-compose-screen";
import { PetThemeController } from "@/components/pet-theme-controller";
import { readEntryBranch } from "@/lib/entry-branch";
import { petFirstCopy } from "@/lib/pet-first-archive";
import { storyTabProps } from "@/lib/story-tabs";
import { LetterDownloadGate } from "@/components/letter-download-gate";
import { useLocale } from "@/components/locale-provider";
import { useAuthSession } from "@/components/use-auth-session";
import { authCallbackUrl } from "@/lib/auth-redirect";
import { requestLetterDownloadCode, verifyLetterDownloadCode } from "@/lib/letter-download-auth";
import { normalizeAuthEmail } from "@/lib/passwordless-auth";
import { createSupabaseBrowserAuthClient } from "@/lib/supabase-auth-browser";
import {
  optionById,
  optionsForStatus,
  whisperFor,
  type PolaroidSpecies,
  type PolaroidStatus,
  type SeasonalOption,
} from "@/lib/seasonal-polaroid";
import {
  everydayPolaroidArtStyles,
  isEverydayPolaroidArtStyle,
  isPolaroidOccasionAdmitted,
  polaroidOccasionItem,
  polaroidThemeCatalogEntry,
  polaroidThemeTitle,
  POLAROID_OCCASION_GROUPS,
  type PolaroidThemeCatalogEntry,
} from "@/lib/polaroid-theme-catalog";
import { isMemberPolaroidArtStyle } from "@/lib/polaroid-member-flow";
import { resolvePolaroidFrameThemeId } from "@/lib/polaroid-frames";
import { polaroidThemeById } from "@/lib/polaroid-themes";
import {
  parseSeasonalPolaroidPetProfile,
  lifeStatusFromPolaroidStatus,
  polaroidStatusFromLifeStatus,
  seasonalPolaroidDraftKey,
  type SeasonalPolaroidPetProfile,
} from "@/lib/seasonal-polaroid-pet";
import {
  SEASONAL_POLAROID_PHOTO_ACCEPT,
  validateSeasonalPolaroidPhoto,
  type SeasonalPolaroidPhotoError,
} from "@/lib/seasonal-polaroid-photo";
import type { Locale } from "@/lib/i18n";
import {
  admitSeasonalPolaroid,
  buildSeasonalPolaroidFormData,
  clearSeasonalPolaroidSession,
  fetchSeasonalPolaroidImage,
  readSeasonalPolaroidTrial,
  readSeasonalPolaroidSession,
  readSeasonalPolaroidStatus,
  saveSeasonalPolaroidSession,
  SeasonalPolaroidRequestError,
  type SeasonalPolaroidGenerationSession,
  type SeasonalPolaroidPreviewResult,
} from "@/lib/seasonal-polaroid-client";
import { getOccasionQuestions } from "@/lib/occasion-questions";
import { isPolaroidOccasionMissing, MAX_OCCASION_ANSWER_LENGTH, type SeasonalPolaroidQuestionnaire, type SeasonalPolaroidResult } from "@/lib/seasonal-polaroid-contract";
import { clearPendingResultSave, readPendingResultSave, writePendingResultSave } from "@/lib/pending-result-save";
import { SEASONAL_POLAROID_FRAME_BASE_CLASS, SeasonalPolaroidFrame } from "@/components/seasonal-polaroid-frame";
import { exportSeasonalPolaroidPng } from "@/lib/seasonal-polaroid-export";
import { LuArchive, LuCheck, LuDownload, LuPlus, LuChevronLeft, LuShare2 } from "@/components/icons";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { withKoreanGa } from "@/lib/storybook-copy";

const COMPOSE_TRIAL_THEME_IDS = ["spring-picnic", "summer-park", "autumn-walk", "sunny-window"] as const;

type Step = 1 | 2 | 3 | 4;
type WhisperTrigger =
  | { kind: "default" | "photo" | "habit" | "callName" }
  | { kind: "costume" | "scene" | "vibe" | "personality"; id: string };

type PolaroidAnswers = {
  themeId: string;
  occasionId: string;
  generationMode?: "preserve-original-scene";
  petName: string;
  species: PolaroidSpecies | "";
  status: PolaroidStatus | "";
  costume: string;
  scene: string;
  vibe: string;
  personalities: string[];
  habit: string;
  customHabit: string;
  callName: string;
  customCallName: string;
  occasionQuestion1: string;
  occasionQuestion2: string;
};

type SavedPolaroidDraft = Partial<PolaroidAnswers> & {
  sceneChoiceVersion?: number;
  questionnaireVersion?: "occasion-v1" | "occasion-v2";
};

type LocalPhoto = {
  id: string;
  file: File;
  url: string;
};

type GenerationView = "questionnaire" | "developing" | "result";

// UI-only estimates matching the Supabase Email OTP configuration. Supabase
// remains authoritative for whether a code is actually valid.
const OTP_VALIDITY_MS = 300_000;
const OTP_RESEND_COOLDOWN_MS = 30_000;

type PolaroidEntryProps = {
  ownerId: string;
  /** Server-derived flag. It intentionally defaults to false. */
  generationEnabled?: boolean;
  yearRoundEnabled?: boolean;
  christmasEnabled?: boolean;
  artAllEnabled?: boolean;
  initialPetId?: string | null;
  entryBranch?: "living" | "memorial" | null;
  resumeDraft?: boolean;
  initialMemoryEntryId?: string | null;
  initialMemoryAssetId?: string | null;
  startAtPhotoPicker?: boolean;
};

function polaroidStatusFromEntry(branch: string | null | undefined): PolaroidStatus | null {
  if (branch === "memorial") return "passed";
  if (branch === "living") return "living";
  return null;
}

const EMPTY_ANSWERS: PolaroidAnswers = {
  themeId: "",
  occasionId: "",
  generationMode: undefined,
  petName: "",
  species: "",
  status: "",
  costume: "",
  scene: "",
  vibe: "",
  personalities: [],
  habit: "",
  customHabit: "",
  callName: "",
  customCallName: "",
  occasionQuestion1: "",
  occasionQuestion2: "",
};

const STEP_IDS = ["meet", "scene", "questions", "preview"] as const;
const SPECIES_OPTIONS: readonly SeasonalOption[] = [
  { id: "dog", emoji: "🐶", labelKey: "options.species.dog" },
  { id: "cat", emoji: "🐱", labelKey: "options.species.cat" },
  { id: "rabbit", emoji: "🐰", labelKey: "options.species.rabbit" },
  { id: "hamster", emoji: "🐹", labelKey: "options.species.hamster" },
  { id: "bird", emoji: "🐦", labelKey: "options.species.bird" },
  { id: "other", emoji: "🐾", labelKey: "options.species.other" },
];

function fieldClass(lang: Locale, invalid = false) {
  return `w-full rounded-xl border bg-[#e7f0f4] px-4 py-3.5 text-base font-extralight text-[#1e4d3a] outline-none transition placeholder:text-[#5d7c88] focus:border-[#55603a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55603a] ${
    invalid ? "border-red-300/80" : "border-[#d9c2b0]"
  } ${lang === "ko" ? "font-ko" : "font-display-en !tracking-normal"}`;
}

function optionPath(option: SeasonalOption) {
  return `seasonalPolaroid.flow.${option.labelKey}`;
}

function koreanSubject(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "아이";
  const last = trimmed[trimmed.length - 1];
  const code = last.charCodeAt(0);
  const hasFinalConsonant = code >= 0xac00 && code <= 0xd7a3
    ? (code - 0xac00) % 28 !== 0
    : false;
  return `${trimmed}${hasFinalConsonant ? "이" : "가"}`;
}

function interpolateWhisper(text: string, name: string, lang: Locale): string {
  return text
    .replaceAll("%NAME%", name.trim())
    .replaceAll("%NAME_SUBJECT%", lang === "ko" ? koreanSubject(name) : name.trim());
}

function defaultPolaroidSceneAnswers(
  themeId: string,
  occasionId: string,
  status: PolaroidStatus | "",
  current: Pick<PolaroidAnswers, "costume" | "scene" | "vibe">,
): Pick<PolaroidAnswers, "costume" | "scene" | "vibe"> {
  const optionTheme = polaroidThemeById(occasionId) ?? polaroidThemeById(themeId);
  // Never turn a missing/unknown new-flow theme into an implicit Halloween
  // request. Admission validation will reject missing required legacy values.
  if (!optionTheme) return { costume: "", scene: "", vibe: "" };
  const resolvedStatus = status || "living";
  const costumes = optionsForStatus(optionTheme.costumes, resolvedStatus);
  const scenes = optionsForStatus(optionTheme.scenes, resolvedStatus);
  const vibes = optionsForStatus(optionTheme.vibes, resolvedStatus);
  const pick = (options: readonly SeasonalOption[], selected: string, preferred = "") =>
    options.some((item) => item.id === selected)
      ? selected
      : options.some((item) => item.id === preferred)
        ? preferred
        : options[0]?.id ?? "";

  return {
    costume: pick(costumes, current.costume, "surprise"),
    scene: pick(scenes, current.scene),
    vibe: pick(vibes, current.vibe),
  };
}

function restoreDraft(
  value: unknown,
  flags: { yearRound?: boolean; christmas?: boolean; artAll?: boolean },
): Partial<PolaroidAnswers> {
  if (!value || typeof value !== "object") return {};
  const draft = value as SavedPolaroidDraft;
  // Older drafts contain values that the UI silently selected as defaults.
  // Only restore these choices after the user has explicitly chosen them in
  // the updated questionnaire.
  const hasExplicitSceneChoices = draft.sceneChoiceVersion === 2;
  const restored: Partial<PolaroidAnswers> = {
    themeId: typeof draft.themeId === "string" && (isEverydayPolaroidArtStyle(draft.themeId) || draft.themeId === "halloween") && polaroidThemeById(draft.themeId) ? draft.themeId : "",
    occasionId: typeof draft.occasionId === "string"
      && polaroidOccasionItem(draft.occasionId)
      && isPolaroidOccasionAdmitted(draft.occasionId, flags)
      ? draft.occasionId
      : "",
    generationMode: draft.generationMode === "preserve-original-scene" ? "preserve-original-scene" : undefined,
    petName: typeof draft.petName === "string" ? draft.petName.slice(0, 12) : "",
    species: ["dog", "cat", "rabbit", "hamster", "bird", "other"].includes(String(draft.species))
      ? draft.species as PolaroidSpecies
      : "",
    status: draft.status === "living" || draft.status === "passed" ? draft.status : "",
    costume: hasExplicitSceneChoices && typeof draft.costume === "string" ? draft.costume : "",
    scene: hasExplicitSceneChoices && typeof draft.scene === "string" ? draft.scene : "",
    vibe: hasExplicitSceneChoices && typeof draft.vibe === "string" ? draft.vibe : "",
    personalities: Array.isArray(draft.personalities)
      ? draft.personalities.filter((item): item is string => typeof item === "string").slice(0, 2)
      : [],
    habit: typeof draft.habit === "string" ? draft.habit : "",
    customHabit: typeof draft.customHabit === "string" ? draft.customHabit.slice(0, 60) : "",
    // "Something else" was retired; a draft that still carries it means "A name" with the same typed name.
    callName: typeof draft.callName === "string" ? (draft.callName === "custom" ? "by-name" : draft.callName) : "",
    customCallName: typeof draft.customCallName === "string" ? draft.customCallName.slice(0, 40) : "",
    // Previous drafts stored these as option IDs; only restore responses
    // explicitly saved by the free-text questionnaire.
    occasionQuestion1: draft.questionnaireVersion === "occasion-v2" && typeof draft.occasionQuestion1 === "string"
      ? draft.occasionQuestion1.slice(0, MAX_OCCASION_ANSWER_LENGTH)
      : "",
    occasionQuestion2: draft.questionnaireVersion === "occasion-v2" && typeof draft.occasionQuestion2 === "string"
      ? draft.occasionQuestion2.slice(0, MAX_OCCASION_ANSWER_LENGTH)
      : "",
  };

  const restoredTheme = polaroidThemeById(restored.occasionId || restored.themeId || "halloween") ?? polaroidThemeById("halloween")!;
  if (restored.status) {
    if (restored.costume && !optionsForStatus(restoredTheme.costumes, restored.status).some((item) => item.id === restored.costume)) restored.costume = "";
    if (restored.scene && !optionsForStatus(restoredTheme.scenes, restored.status).some((item) => item.id === restored.scene)) restored.scene = "";
    if (restored.vibe && !optionsForStatus(restoredTheme.vibes, restored.status).some((item) => item.id === restored.vibe)) restored.vibe = "";
  }
  if (restored.species) {
    const habits = restoredTheme.habitsBySpecies[restored.species];
    if (restored.habit && restored.habit !== "custom" && !habits.some((item) => item.id === restored.habit)) restored.habit = "";
    if (restored.habit !== "custom") restored.customHabit = "";
  }
  if (restored.callName && !restoredTheme.callNames.some((item) => item.id === restored.callName)) {
    restored.callName = "";
    restored.customCallName = "";
  } else if (restored.callName !== "by-name") {
    restored.customCallName = "";
  }
  return restored;
}

function photoErrorMessage(error: SeasonalPolaroidPhotoError, t: (path: string) => string): string {
  if (error === "size") return t("seasonalPolaroid.flow.photoSize");
  if (error === "empty") return t("seasonalPolaroid.flow.photoEmpty");
  return t("seasonalPolaroid.flow.photoType");
}

function composePhotoForGeneration(file: File, zoom: number, positionX: number, positionY: number): Promise<File> {
  if (zoom === 1 && positionX === 50 && positionY === 50) return Promise.resolve(file);
  const sourceUrl = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 1200;
        canvas.height = 900;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("photo_editor_unavailable");
        context.fillStyle = "#F3EFE6";
        context.fillRect(0, 0, canvas.width, canvas.height);
        const coverScale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight) * zoom;
        const drawWidth = image.naturalWidth * coverScale;
        const drawHeight = image.naturalHeight * coverScale;
        const left = -(drawWidth - canvas.width) * positionX / 100;
        const top = -(drawHeight - canvas.height) * positionY / 100;
        context.drawImage(image, left, top, drawWidth, drawHeight);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(sourceUrl);
          if (!blob) {
            reject(new Error("photo_export_failed"));
            return;
          }
          resolve(new File([blob], "soultrace-adjusted-photo.jpg", { type: "image/jpeg" }));
        }, "image/jpeg", 0.92);
      } catch (error) {
        URL.revokeObjectURL(sourceUrl);
        reject(error);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(sourceUrl);
      reject(new Error("photo_decode_failed"));
    };
    image.src = sourceUrl;
  });
}

function formatRetryWait(seconds: number | null, lang: Locale): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds < 1) return null;
  if (seconds >= 86_400) {
    const days = Math.ceil(seconds / 86_400);
    return lang === "ko" ? `약 ${days}일` : `about ${days} day${days === 1 ? "" : "s"}`;
  }
  if (seconds >= 3_600) {
    const hours = Math.ceil(seconds / 3_600);
    return lang === "ko" ? `약 ${hours}시간` : `about ${hours} hour${hours === 1 ? "" : "s"}`;
  }
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return lang === "ko" ? `약 ${minutes}분` : `about ${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  return lang === "ko" ? `약 ${Math.ceil(seconds)}초` : `about ${Math.ceil(seconds)} second${seconds === 1 ? "" : "s"}`;
}

function seasonalRequestErrorMessage(error: unknown, lang: Locale, t: (path: string) => string): string {
  if (!(error instanceof SeasonalPolaroidRequestError)) {
    return error instanceof Error ? error.message : t("seasonalPolaroid.generation.requestError");
  }
  const wait = formatRetryWait(error.retryAfter, lang);
  if (error.code === "rate_limited") {
    return t("seasonalPolaroid.generation.rateLimited").replaceAll("%TIME%", wait ?? t("seasonalPolaroid.generation.tryLater"));
  }
  if (error.code === "busy") {
    return t("seasonalPolaroid.generation.busy").replaceAll("%TIME%", wait ?? t("seasonalPolaroid.generation.tryLater"));
  }
  if (error.code === "guest_trial_exhausted") {
    return t("seasonalPolaroid.generation.freeComplete");
  }
  return error.message || t("seasonalPolaroid.generation.requestError");
}

function ChoiceButton({
  option,
  label,
  selected,
  onClick,
  bodyFont,
  multi = false,
}: {
  option: SeasonalOption;
  label: string;
  selected: boolean;
  onClick: () => void;
  bodyFont: string;
  multi?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex h-full min-w-0 w-full min-h-14 items-center gap-3 rounded-2xl border px-4 py-3 text-left text-sm font-light transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8fb4c8] ${bodyFont} ${
        selected
          ? "border-[#55603a] bg-[#55603a] text-[#f6ebe3]"
          : "border-[#d9c2b0] bg-[#f6ebe3] text-[#1e4d3a] hover:border-[#55603a]/60 hover:bg-[#ead6c4]"
      }`}
    >
      <span className="shrink-0 text-xl leading-none" aria-hidden="true">{option.emoji}</span>
      <span className="min-w-0 flex-1 break-words leading-snug [overflow-wrap:anywhere]">{label}</span>
      {multi ? <span className={`shrink-0 text-xs ${selected ? "text-[#F0CF71]" : "text-[#8F8578]"}`} aria-hidden="true">{selected ? "✓" : "＋"}</span> : null}
    </button>
  );
}

export function PolaroidEntry({
  ownerId,
  generationEnabled = false,
  yearRoundEnabled = false,
  christmasEnabled = false,
  artAllEnabled = false,
  initialPetId = null,
  entryBranch = null,
  resumeDraft = false,
  initialMemoryEntryId = null,
  initialMemoryAssetId = null,
  startAtPhotoPicker = false,
}: PolaroidEntryProps) {
  const { lang, t: translate } = useLocale();
  // Seasonal generation copy lives under the flow namespace in both locale
  // files. Normalize legacy call sites in this component so a missing path can
  // never render the literal `seasonalPolaroid.generation.*` key.
  const t = useCallback((path: string) => translate(path.replace(
    "seasonalPolaroid.generation.",
    "seasonalPolaroid.flow.generation.",
  )), [translate]);
  const authSession = useAuthSession();
  const resultKey = useSearchParams().get("result");
  const activeResult = useRef<string | null>(null);
  const [missingResult, setMissingResult] = useState(false);
  const bodyFont = lang === "ko" ? "font-ko break-keep font-normal tracking-normal" : "font-display-en";
  const themeFlags = useMemo(() => ({
    yearRound: yearRoundEnabled,
    christmas: christmasEnabled,
    artAll: artAllEnabled,
  }), [artAllEnabled, christmasEnabled, yearRoundEnabled]);
  const [savedPets, setSavedPets] = useState<Array<{ petId: string; petName: string; species: string | null; lifeStatus: string }>>([]);
  const [selectedPet, setSelectedPet] = useState<SeasonalPolaroidPetProfile | null>(null);
  const selectedPetSpecies = selectedPet
    ? SPECIES_OPTIONS.find((item) => item.id === selectedPet.species?.trim().toLowerCase())
    : undefined;
  const selectedPetStatus = selectedPet ? polaroidStatusFromLifeStatus(selectedPet.lifeStatus) : null;
  const [petProfileLoading, setPetProfileLoading] = useState(false);
  const [petProfileError, setPetProfileError] = useState(false);
  const artThemes = useMemo(
    () => everydayPolaroidArtStyles(themeFlags),
    [themeFlags],
  );
  const [step, setStep] = useState<Step>(1);
  const [answers, setAnswers] = useState<PolaroidAnswers>(() => ({
    ...EMPTY_ANSWERS,
    themeId: yearRoundEnabled ? "" : "halloween",
  }));
  const theme = polaroidThemeById(answers.themeId) ?? polaroidThemeById("halloween")!;
  const optionTheme = polaroidThemeById(answers.occasionId) ?? theme;
  const selectedTheme = polaroidThemeCatalogEntry(answers.themeId);
  const selectedOccasion = polaroidOccasionItem(answers.occasionId);
  const occasionReady = !answers.occasionId || isPolaroidOccasionAdmitted(answers.occasionId, themeFlags);
  const [primaryPhoto, setPrimaryPhoto] = useState<LocalPhoto | null>(null);
  const [showPhotoPicker, setShowPhotoPicker] = useState(startAtPhotoPicker);
  const [showComposeScreen, setShowComposeScreen] = useState(false);
  const [photoZoom, setPhotoZoom] = useState(1);
  const [photoPositionX, setPhotoPositionX] = useState(50);
  const [photoPositionY, setPhotoPositionY] = useState(50);
  const [pickerPhotos, setPickerPhotos] = useState<PolaroidArchivePhoto[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerLoadError, setPickerLoadError] = useState(false);
  const [pickerPhotoLoading, setPickerPhotoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [view, setView] = useState<GenerationView>("questionnaire");
  const [generationSession, setGenerationSession] = useState<SeasonalPolaroidGenerationSession | null>(null);
  const [generationStatus, setGenerationStatus] = useState<"queued" | "processing" | null>(null);
  const [generationResult, setGenerationResult] = useState<(SeasonalPolaroidResult | SeasonalPolaroidPreviewResult) | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [loadingMessageIndex, setLoadingMessageIndex] = useState(0);
  const [mockMode, setMockMode] = useState(false);
  const [trialRemaining, setTrialRemaining] = useState<number | null>(null);
  const [developerTesting, setDeveloperTesting] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [generationEmail, setGenerationEmail] = useState("");
  const [generationCode, setGenerationCode] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailStep, setEmailStep] = useState<"email" | "code">("email");
  const [emailStatus, setEmailStatus] = useState<"idle" | "sending" | "verifying">("idle");
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [, setResendTick] = useState(0);
  const [codeExpiresAt, setCodeExpiresAt] = useState(0);
  const [, setCodeTick] = useState(0);
  const [saveGateOpen, setSaveGateOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<"save" | "download" | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [whisperTrigger, setWhisperTrigger] = useState<WhisperTrigger>({ kind: "default" });
  const primaryInputRef = useRef<HTMLInputElement>(null);
  const initialPetLoadKey = useRef("");
  const photoRef = useRef<LocalPhoto | null>(null);
  const composedPhotoRef = useRef<File | null>(null);
  const selectedPetIdRef = useRef<string | null>(selectedPet?.petId ?? null);
  const imageUrlRef = useRef<string | null>(null);
  const polaroidRef = useRef<HTMLDivElement>(null);
  const saveLock = useRef(false);
  const nextComposition = useRef("");
  const emailRequestPending = useRef(false);

  const releaseImagePreview = () => {
    if (imageUrlRef.current) {
      URL.revokeObjectURL(imageUrlRef.current);
      imageUrlRef.current = null;
    }
    setImageUrl(null);
  };

  const applySavedPet = useCallback((pet: SeasonalPolaroidPetProfile) => {
    const normalizedSpecies = pet.species?.trim().toLowerCase();
    const speciesId = SPECIES_OPTIONS.find((item) => item.id === normalizedSpecies)?.id as PolaroidSpecies | undefined;
    const status = polaroidStatusFromLifeStatus(pet.lifeStatus);
    if (selectedPetIdRef.current !== pet.petId) {
      if (photoRef.current) URL.revokeObjectURL(photoRef.current.url);
      setPrimaryPhoto(null);
      composedPhotoRef.current = null;
      setPhotoZoom(1);
      setPhotoPositionX(50);
      setPhotoPositionY(50);
      photoRef.current = null;
      releaseImagePreview();
      setGenerationSession(null);
      setGenerationResult(null);
      setGenerationError(null);
      setGenerationStatus(null);
      setView("questionnaire");
    }
    let draft: Partial<PolaroidAnswers> = {};
    if (resumeDraft) {
      try {
        const saved = window.sessionStorage.getItem(seasonalPolaroidDraftKey(pet.petId));
        if (saved) draft = restoreDraft(JSON.parse(saved), themeFlags);
      } catch {
        // A malformed or blocked pet draft is safely ignored.
      }
    }
    const base: PolaroidAnswers = {
      ...EMPTY_ANSWERS,
      themeId: yearRoundEnabled ? "" : "halloween",
    };
    const savedStatusMatchesProfile = !status || !draft.status || draft.status === status;
    setAnswers({
      ...base,
      ...draft,
      ...(savedStatusMatchesProfile ? {} : { costume: "", scene: "", vibe: "" }),
      // Profile fields take precedence over editable draft values.
      petName: pet.petName.slice(0, 12),
      ...(speciesId ? { species: speciesId } : {}),
      ...(status ? { status } : {}),
    });
    selectedPetIdRef.current = pet.petId;
    setSelectedPet(pet);
    setPetProfileError(false);
    setError(null);
    setWhisperTrigger({ kind: "default" });
  }, [resumeDraft, themeFlags, yearRoundEnabled]);

  useEffect(() => {
    try {
      // A pet entry link is not trusted until its owner-scoped API lookup
      // succeeds. Never hydrate that flow from the shared no-pet draft.
      if (!initialPetId && resumeDraft) {
        const saved = window.sessionStorage.getItem(seasonalPolaroidDraftKey());
        if (saved) setAnswers((current) => ({ ...current, ...restoreDraft(JSON.parse(saved), themeFlags) }));
      }
    } catch {
      // A blocked or malformed draft is safely ignored.
    }
    setHydrated(true);
  }, [initialPetId, resumeDraft, themeFlags]);

  useEffect(() => {
    const fromPet = selectedPet ? polaroidStatusFromLifeStatus(selectedPet.lifeStatus) : null;
    let stored: PolaroidStatus | null = null;
    try {
      stored = polaroidStatusFromEntry(readEntryBranch(window.sessionStorage));
    } catch {
      stored = null;
    }
    const next = fromPet ?? polaroidStatusFromEntry(entryBranch) ?? stored;
    setAnswers((current) => {
      if (next) return current.status === next ? current : { ...current, status: next };
      return current.status ? current : { ...current, status: "living" };
    });
  }, [entryBranch, selectedPet]);

  useEffect(() => {
    if (!hydrated || resumeDraft) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("resumeDraft") === "1") return;
    url.searchParams.set("resumeDraft", "1");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [hydrated, resumeDraft]);

  useEffect(() => {
    photoRef.current = primaryPhoto;
  }, [primaryPhoto]);

  useEffect(() => () => {
    if (photoRef.current) URL.revokeObjectURL(photoRef.current.url);
  }, []);

  useEffect(() => {
    if (!hydrated || (initialPetId && !selectedPet)) return;
    try {
      window.sessionStorage.setItem(seasonalPolaroidDraftKey(selectedPet?.petId), JSON.stringify({ ...answers, sceneChoiceVersion: 2, questionnaireVersion: "occasion-v2" }));
    } catch {
      // Draft restoration is an enhancement; private browsing may disable it.
    }
  }, [answers, hydrated, initialPetId, selectedPet]);

  useEffect(() => {
    if (!hydrated || activeResult.current === resultKey) return;
    if (initialPetId && selectedPet?.petId.toLowerCase() !== initialPetId.toLowerCase()) return;
    activeResult.current = resultKey;
    releaseImagePreview();
    setGenerationResult(null);
    setGenerationSession(null);
    setGenerationStatus(null);
    setGenerationError(null);
    setImageLoading(false);
    setPendingAction(null);
    setSaveError(null);
    setSavedNotice(false);
    setMissingResult(false);
    setView("questionnaire");
    if (resultKey === null) return;
    const saved = readSeasonalPolaroidSession(ownerId, resultKey);
    if (!generationEnabled || !saved || (saved.petId ?? null) !== (selectedPet?.petId ?? null)) {
      setMissingResult(true);
      return;
    }
    setGenerationSession(saved);
    if (saved.pendingAction) setPendingAction(saved.pendingAction);
    const pending = readPendingResultSave();
    if (pending?.kind === "seasonal-polaroid" && pending.jobId === saved.jobId) setPendingAction(pending.action);
    setView("developing");
    setGenerationStatus("queued");
  }, [generationEnabled, hydrated, initialPetId, selectedPet, ownerId, resultKey]);

  useEffect(() => {
    if (Date.now() >= resendAvailableAt) return;
    const timer = window.setInterval(() => {
      setResendTick((value) => value + 1);
      if (Date.now() >= resendAvailableAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendAvailableAt]);

  useEffect(() => {
    if (emailStep !== "code" || codeExpiresAt <= Date.now()) return;
    const timer = window.setInterval(() => {
      setCodeTick((value) => value + 1);
      if (Date.now() >= codeExpiresAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [codeExpiresAt, emailStep]);

  useEffect(() => {
    if (!hydrated || authSession.status !== "authenticated") return;
    const controller = new AbortController();
    void fetch("/api/my/pets", { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!body || !Array.isArray(body.pets)) return;
        setSavedPets(body.pets.map((pet: { petId: string; petName: string; species?: string | null; lifeStatus?: string }) => ({
          petId: pet.petId,
          petName: pet.petName,
          species: pet.species ?? null,
          lifeStatus: pet.lifeStatus ?? "unspecified",
        })));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [authSession.status, hydrated]);

  useEffect(() => {
    if (!initialPetId || authSession.status !== "authenticated") return;
    const loadKey = `${initialPetId}:${authSession.status}:${resumeDraft ? "resume" : "new"}`;
    if (initialPetLoadKey.current === loadKey) return;
    initialPetLoadKey.current = loadKey;
    const controller = new AbortController();
    setPetProfileLoading(true);
    setPetProfileError(false);
    void fetch(`/api/my/pets/${encodeURIComponent(initialPetId)}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error("pet_profile_unavailable");
      const profile = parseSeasonalPolaroidPetProfile(body, initialPetId);
      if (!profile) throw new Error("pet_profile_invalid");
      applySavedPet(profile);
    }).catch(() => {
      if (!controller.signal.aborted) setPetProfileError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setPetProfileLoading(false);
    });
    return () => { controller.abort(); initialPetLoadKey.current = ""; };
  }, [applySavedPet, authSession.status, initialPetId, resumeDraft]);

  useEffect(() => {
    if (!startAtPhotoPicker || !selectedPet || authSession.status !== "authenticated") return;
    const controller = new AbortController();
    setPickerLoading(true);
    setPickerLoadError(false);
    void fetch(`/api/my/pets/${encodeURIComponent(selectedPet.petId)}/memories?scope=photo`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("archive_unavailable");
      const body = await response.json() as {
        timeline?: Array<{
          entryId: string;
          kind: string;
          title: string | null;
          happenedOn: string | null;
          assets: Array<{ assetId: string; url: string; thumbUrl?: string; contentType: string }>;
        }>;
      };
      const photos = (body.timeline ?? []).filter((item) => item.kind === "photo").flatMap((item) => item.assets
        .filter((asset) => asset.contentType.startsWith("image/"))
        .map((asset) => ({ entryId: item.entryId, assetId: asset.assetId, url: asset.url, thumbUrl: asset.thumbUrl, title: item.title, happenedOn: item.happenedOn })));
      if (!controller.signal.aborted) setPickerPhotos(photos);
    }).catch(() => {
      if (!controller.signal.aborted) setPickerLoadError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setPickerLoading(false);
    });
    return () => controller.abort();
  }, [authSession.status, selectedPet, startAtPhotoPicker]);

  useEffect(() => {
    // A selected registered pet uses the authenticated generation path and
    // must not issue the separate trial-status request. Wait for an initial
    // pet lookup before deciding whether this is the general trial flow.
    if (!hydrated || !generationEnabled || (initialPetId && !selectedPet) || selectedPet) return;
    const controller = new AbortController();
    void readSeasonalPolaroidTrial(controller.signal)
      .then((trial) => {
        setDeveloperTesting(trial.developer === true);
        if (trial.remaining !== null) setTrialRemaining(trial.remaining);
      })
      .catch(() => {
        // The admission response remains authoritative when the optional
        // display read is unavailable.
      });
    return () => controller.abort();
  }, [generationEnabled, hydrated, initialPetId, selectedPet]);

  useEffect(() => {
    if (view !== "developing" || !generationSession || mockMode) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    let failures = 0;
    const poll = async () => {
      try {
        const response = await readSeasonalPolaroidStatus(generationSession, controller.signal);
        if (cancelled) return;
        failures = 0;
        if (response.status === "failed") {
          clearSeasonalPolaroidSession(generationSession);
          setGenerationSession(null);
          setGenerationStatus(null);
          // The API deliberately returns a generic, non-localized failure
          // body. Keep the user-facing terminal state in the active locale.
          setGenerationError(t("seasonalPolaroid.flow.generation.failed"));
          setView("result");
          if (!selectedPet) {
            void readSeasonalPolaroidTrial().then((trial) => {
              setDeveloperTesting(trial.developer === true);
              if (trial.remaining !== null) setTrialRemaining(trial.remaining);
            }).catch(() => undefined);
          }
          return;
        }
        if (response.status === "succeeded") {
          setGenerationStatus(null);
          setGenerationResult(response.result);
          setSavedNotice(response.result.saved === true);
          setGenerationError(null);
          const accessToken = response.result.image.accessToken;
          if (!accessToken) {
            setGenerationError(t("seasonalPolaroid.generation.imageUnavailable"));
            setView("result");
            return;
          }
          setImageLoading(true);
          try {
            const objectUrl = await fetchSeasonalPolaroidImage(generationSession, accessToken, controller.signal);
            if (!cancelled) {
              if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
              imageUrlRef.current = objectUrl;
              setImageUrl(objectUrl);
              setImageLoading(false);
              setView("result");
            } else {
              URL.revokeObjectURL(objectUrl);
            }
          } catch {
            // A status request mints a fresh short-lived image token. Retry once
            // through the status endpoint instead of exposing a private URL.
            try {
              const refreshed = await readSeasonalPolaroidStatus(generationSession, controller.signal);
              const freshToken = refreshed.status === "succeeded" ? refreshed.result.image.accessToken : undefined;
              if (!freshToken) throw new Error("image token unavailable");
              const objectUrl = await fetchSeasonalPolaroidImage(generationSession, freshToken, controller.signal);
              if (!cancelled) {
                if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
                imageUrlRef.current = objectUrl;
                setImageUrl(objectUrl);
                setImageLoading(false);
                setView("result");
              } else {
                URL.revokeObjectURL(objectUrl);
              }
            } catch {
              if (!cancelled) {
                setGenerationError(t("seasonalPolaroid.generation.imageUnavailable"));
                setImageLoading(false);
                setView("result");
              }
            }
          } finally {
            if (!cancelled) setImageLoading(false);
          }
          return;
        }
        if (response.status === "queued" || response.status === "processing") setGenerationStatus(response.status);
        timer = setTimeout(poll, response.status === "processing" ? 2500 : 1800);
      } catch (pollError) {
        if (cancelled || (pollError instanceof DOMException && pollError.name === "AbortError")) return;
        if ((pollError instanceof SeasonalPolaroidRequestError && [400, 401, 403, 404, 410].includes(pollError.status)) || ++failures >= 4) {
          setGenerationStatus(null);
          setMissingResult(true);
          return;
        }
        setGenerationError(t("seasonalPolaroid.generation.pollingError"));
        timer = setTimeout(poll, 5000);
      }
    };

    void poll();
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [generationSession, mockMode, selectedPet, t, view]);

  useEffect(() => {
    if (view !== "developing" || mockMode) return;
    const timer = window.setInterval(() => setLoadingMessageIndex((index) => index + 1), 4200);
    return () => window.clearInterval(timer);
  }, [mockMode, view]);

  useEffect(() => () => {
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
  }, []);

  const label = (option: SeasonalOption) => t(optionPath(option));
  const status = answers.status;
  // Tabs keep the pet being made and its status, so Home and Create never
  // reopen a different pet, or the other branch, than this Polaroid's.
  const tabs = storyTabProps(petFirstCopy(lang), selectedPet?.petId ?? null, true, lifeStatusFromPolaroidStatus(status));
  // Back: the screen that opened this Polaroid, else the pet's profile.
  const backHref = useBackHref(selectedPet
    ? `/my/pets/${encodeURIComponent(selectedPet.petId)}?pet=${encodeURIComponent(selectedPet.petId)}`
    : "/dashboard");
  // Answers are kept as a draft; a chosen photo and a Polaroid being made or not
  // yet saved are not, so leaving asks first.
  const hasUnsavedWork = view === "questionnaire"
    ? primaryPhoto !== null
    : Boolean(generationStatus || isSaving || isDownloading || (generationResult && !savedNotice));
  const confirmLeave = () => !hasUnsavedWork || window.confirm(lang === "en"
    ? "Your chosen photo and the Polaroid in progress will not be kept. Leave this screen?"
    : "고른 사진과 만들고 있는 폴라로이드는 남지 않아요. 이 화면을 떠날까요?");

  const whisperRule = useMemo(() => {
    if (!status) return theme.whispers.default;
    if (whisperTrigger.kind === "default") return theme.whispers.default;
    if (whisperTrigger.kind === "photo") return theme.whispers.photo;
    if (whisperTrigger.kind === "habit") return theme.whispers.habit;
    if (whisperTrigger.kind === "callName") return theme.whispers.callName;
    if (!("id" in whisperTrigger)) return theme.whispers.default;
    const list = theme.whispers[whisperTrigger.kind];
    return whisperFor(list, whisperTrigger.id, status) ?? theme.whispers.default;
  }, [status, theme.whispers, whisperTrigger]);

  const whisperPath = whisperTrigger.kind === "default" && status === "passed"
    ? "seasonalPolaroid.flow.whispers.defaultPassed"
    : whisperTrigger.kind === "default"
      ? "seasonalPolaroid.flow.whispers.defaultLiving"
      : `seasonalPolaroid.flow.${whisperRule.key}`;
  const whisperText = interpolateWhisper(t(whisperPath), answers.petName, lang);

  const isArtStyleFlow = isEverydayPolaroidArtStyle(answers.themeId);
  const selectedChips = [
    isArtStyleFlow ? undefined : answers.costume ? optionById(optionTheme.costumes, answers.costume) : undefined,
    isArtStyleFlow ? undefined : answers.scene ? optionById(optionTheme.scenes, answers.scene) : undefined,
    isArtStyleFlow ? undefined : answers.vibe ? optionById(optionTheme.vibes, answers.vibe) : undefined,
    answers.callName && answers.callName !== "by-name"
      ? optionById(theme.callNames, answers.callName)
      : answers.customCallName
        ? { id: "custom-call", emoji: "✍️", labelKey: "options.callNames.byName" }
        : undefined,
  ].filter((item): item is SeasonalOption => Boolean(item));

  const updateAnswers = (patch: Partial<PolaroidAnswers>, nextWhisper?: WhisperTrigger) => {
    setAnswers((current) => ({ ...current, ...patch }));
    setError(null);
    setNotice(null);
    if (nextWhisper) setWhisperTrigger(nextWhisper);
  };

  const updateTheme = (nextThemeId: string) => {
    const nextTheme = polaroidThemeById(nextThemeId);
    if (!nextTheme) return;
    setAnswers((current) => ({ ...current, themeId: nextThemeId, costume: "", scene: "", vibe: "" }));
    setError(null);
    setWhisperTrigger({ kind: "default" });
  };

  const updateOccasion = (nextOccasionId: string) => {
    setAnswers((current) => {
      const isPreserveOriginal = nextOccasionId === "preserve-original-scene";
      const cleared = isPreserveOriginal
        ? current.generationMode === "preserve-original-scene"
        : current.occasionId === nextOccasionId && current.generationMode !== "preserve-original-scene";
      const occasionId = cleared ? "" : nextOccasionId;
      const generationMode = cleared || !isPreserveOriginal ? undefined : "preserve-original-scene";
      return {
        ...current,
        occasionId: isPreserveOriginal ? "" : occasionId,
        generationMode,
        costume: "",
        scene: "",
        vibe: "",
        occasionQuestion1: "",
        occasionQuestion2: "",
      };
    });
    setError(null);
    setWhisperTrigger({ kind: "default" });
  };

  const updateSpecies = (nextSpecies: PolaroidSpecies) => {
    const nextHabits = theme.habitsBySpecies[nextSpecies];
    setAnswers((current) => ({
      ...current,
      species: nextSpecies,
      habit: current.habit === "custom" || nextHabits.some((item) => item.id === current.habit) ? current.habit : "",
      customHabit: current.habit === "custom" ? current.customHabit : "",
    }));
    setError(null);
  };

  // One photo only: the generation pipeline uses a single reference photo.
  const setPhoto = (file: File) => {
    const validation = validateSeasonalPolaroidPhoto(file);
    if (validation) {
      setPhotoError(photoErrorMessage(validation, t));
      return;
    }
    const photo = { id: `primary-${Date.now()}-${Math.random().toString(16).slice(2)}`, file, url: URL.createObjectURL(file) };
    if (primaryPhoto) URL.revokeObjectURL(primaryPhoto.url);
    setPrimaryPhoto(photo);
    composedPhotoRef.current = null;
    setPhotoZoom(1);
    setPhotoPositionX(50);
    setPhotoPositionY(50);
    setPhotoError(null);
    setError(null);
    setWhisperTrigger({ kind: "photo" });
  };

  const selectArchivePhoto = useCallback(async (photo: PolaroidArchivePhoto) => {
    if (!selectedPet) return;
    setPickerPhotoLoading(true);
    setPhotoError(null);
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(selectedPet.petId)}/memories/${encodeURIComponent(photo.entryId)}/assets/${encodeURIComponent(photo.assetId)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("photo_unavailable");
      const blob = await response.blob();
      const contentType = response.headers.get("content-type") ?? blob.type;
      const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
      const file = new File([blob], `memory-${photo.assetId}.${extension}`, { type: contentType });
      const validation = validateSeasonalPolaroidPhoto(file);
      if (validation) {
        setPhotoError(photoErrorMessage(validation, t));
        return;
      }
      if (primaryPhoto) URL.revokeObjectURL(primaryPhoto.url);
      const nextPhoto = { id: `memory-${photo.assetId}`, file, url: URL.createObjectURL(file) };
      setPrimaryPhoto(nextPhoto);
      photoRef.current = nextPhoto;
      composedPhotoRef.current = null;
      setPhotoZoom(1);
      setPhotoPositionX(50);
      setPhotoPositionY(50);
      setWhisperTrigger({ kind: "photo" });
    } catch {
      setPhotoError(lang === "en" ? "This saved photo could not be opened. Choose another photo." : "저장된 사진을 열지 못했어요. 다른 사진을 선택해 주세요.");
    } finally {
      setPickerPhotoLoading(false);
    }
  }, [lang, primaryPhoto, selectedPet, t]);

  const removePhoto = () => {
    if (primaryPhoto) URL.revokeObjectURL(primaryPhoto.url);
    setPrimaryPhoto(null);
    composedPhotoRef.current = null;
    setPhotoError(null);
    setWhisperTrigger({ kind: "default" });
  };

  const openPhotoPicker = () => {
    primaryInputRef.current?.click();
  };

  const onPhotoInput = (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (file) setPhoto(file);
    if (primaryInputRef.current) primaryInputRef.current.value = "";
  };

  useEffect(() => {
    if (
      !initialPetId
      || !initialMemoryEntryId
      || !initialMemoryAssetId
      || authSession.status !== "authenticated"
      || selectedPet?.petId !== initialPetId
      || primaryPhoto
    ) return;

    const controller = new AbortController();
    void fetch(`/api/my/pets/${encodeURIComponent(initialPetId)}/memories/${encodeURIComponent(initialMemoryEntryId)}/assets/${encodeURIComponent(initialMemoryAssetId)}`, {
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const blob = await response.blob();
      const contentType = response.headers.get("content-type") ?? blob.type;
      const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
      const file = new File([blob], `memory-${initialMemoryAssetId}.${extension}`, { type: contentType });
      if (validateSeasonalPolaroidPhoto(file)) return;
      const photo = {
        id: `memory-${initialMemoryAssetId}`,
        file,
        url: URL.createObjectURL(file),
      };
      setPrimaryPhoto((current) => {
        if (current || selectedPetIdRef.current !== initialPetId) {
          URL.revokeObjectURL(photo.url);
          return current;
        }
        return photo;
      });
      setPhotoError(null);
      setWhisperTrigger({ kind: "photo" });
    }).catch(() => {
      // Missing or unavailable memory photos fall back to the regular picker.
    });

    return () => controller.abort();
  }, [authSession.status, initialMemoryAssetId, initialMemoryEntryId, initialPetId, primaryPhoto, selectedPet?.petId]);

  const occasionMissing = isPolaroidOccasionMissing({ ...answers, questionnaireVersion: "occasion-v2" });
  const validateStep = (currentStep: Step): string | null => {
    if (currentStep === 1) {
      if (!answers.petName.trim()) return t("seasonalPolaroid.flow.validation.name");
      if (answers.petName.trim().length > (isArtStyleFlow && selectedPet ? 40 : 12)) return t("seasonalPolaroid.flow.validation.nameLength");
      if (!isArtStyleFlow && !answers.species) return t("seasonalPolaroid.flow.validation.species");
      if (!answers.status) return t("seasonalPolaroid.flow.validation.status");
      if (!primaryPhoto) return t("seasonalPolaroid.flow.validation.photo");
    }
    if (currentStep === 2) {
      if (!answers.themeId || !polaroidThemeById(answers.themeId)) return t("seasonalPolaroid.flow.yearRound.themeRequired");
      if (yearRoundEnabled && !isEverydayPolaroidArtStyle(answers.themeId)) return t("seasonalPolaroid.flow.yearRound.themeRequired");
      if (occasionMissing) return t("seasonalPolaroid.flow.yearRound.occasionRequired");
    }
    if (currentStep === 3 && !isArtStyleFlow) {
      if (!answers.callName) return t("seasonalPolaroid.flow.validation.callName");
      if (answers.callName === "by-name" && !answers.customCallName.trim()) return t("seasonalPolaroid.flow.validation.callNameCustom");
    }
    return null;
  };

  const requestGenerationCode = async () => {
    if (emailRequestPending.current || emailStatus !== "idle") return;
    if (Date.now() < resendAvailableAt) {
      setEmailError(t("seasonalPolaroid.flow.generation.emailResendWait"));
      return;
    }
    const email = normalizeAuthEmail(generationEmail);
    if (!email) {
      setEmailError(t("seasonalPolaroid.flow.generation.emailInvalid"));
      return;
    }
    emailRequestPending.current = true;
    setEmailStatus("sending");
    setEmailError(null);
    try {
      const client = createSupabaseBrowserAuthClient();
      const result = await requestLetterDownloadCode(client, {
        email,
        redirectTo: authCallbackUrl(
          window.location.origin,
          `${window.location.pathname}${window.location.search}`,
          lang,
        ),
        locale: lang,
      });
      if (result === "sent") {
        setGenerationEmail(email);
        setEmailStep("code");
        const now = Date.now();
        setResendAvailableAt(now + OTP_RESEND_COOLDOWN_MS);
        setCodeExpiresAt(now + OTP_VALIDITY_MS);
        return;
      }
      setEmailError(result === "invalid_email"
        ? t("seasonalPolaroid.flow.generation.emailInvalid")
        : t("seasonalPolaroid.flow.generation.emailSendFailed"));
    } catch {
      setEmailError(t("seasonalPolaroid.flow.generation.emailUnavailable"));
    } finally {
      emailRequestPending.current = false;
      setEmailStatus("idle");
    }
  };

  const verifyGenerationCode = async () => {
    if (emailRequestPending.current || emailStatus !== "idle") return;
    emailRequestPending.current = true;
    setEmailStatus("verifying");
    setEmailError(null);
    try {
      const client = createSupabaseBrowserAuthClient();
      const result = await verifyLetterDownloadCode(client, {
        email: generationEmail,
        code: generationCode,
      });
      if (result === "authenticated") {
        await authSession.refresh();
        setEmailModalOpen(false);
        setEmailStep("email");
        setEmailStatus("idle");
        await runGeneration();
        return;
      }
      setEmailError(result === "expired"
        ? t("seasonalPolaroid.flow.generation.emailCodeExpired")
        : result === "invalid_code"
          ? t("seasonalPolaroid.flow.generation.emailCodeInvalid")
          : t("seasonalPolaroid.flow.generation.emailVerifyFailed"));
    } catch {
      setEmailError(t("seasonalPolaroid.flow.generation.emailUnavailable"));
    } finally {
      emailRequestPending.current = false;
      setEmailStatus("idle");
    }
  };

  const changeGenerationEmail = () => {
    if (emailRequestPending.current) return;
    setEmailStep("email");
    setGenerationCode("");
    setEmailError(null);
    setEmailStatus("idle");
    setResendAvailableAt(0);
    setCodeExpiresAt(0);
  };

  const generationCodeSecondsLeft = codeExpiresAt > 0
    ? Math.max(0, Math.ceil((codeExpiresAt - Date.now()) / 1000))
    : null;
  const generationCodeTimeLeft = generationCodeSecondsLeft === null
    ? null
    : `${String(Math.floor(generationCodeSecondsLeft / 60)).padStart(2, "0")}:${String(generationCodeSecondsLeft % 60).padStart(2, "0")}`;

  const startGeneration = () => {
    if (view !== "questionnaire") return;
    if (initialPetId && authSession.status === "authenticated" && !selectedPet) {
      setPetProfileError(true);
      return;
    }
    const validation = validateStep(1) || validateStep(2) || validateStep(3);
    if (validation) {
      setError(validation);
      // A restored draft can reach the last step without a theme.
      if (occasionMissing && !validateStep(1)) setStep(2);
      return;
    }
    if (!primaryPhoto) {
      setError(t("seasonalPolaroid.flow.validation.photo"));
      setStep(1);
      return;
    }
    setError(null);
    setEmailError(null);
    // The server session is the only source of truth. A previous OTP result
    // must not survive a sign-out or expired/revoked session.
    if (authSession.status === "loading") return;
    if (authSession.status === "authenticated") {
      void runGeneration();
      return;
    }
    if (!generationEmail && authSession.email) setGenerationEmail(authSession.email);
    setEmailModalOpen(true);
  };

  const runGeneration = async (allowFromResult = false) => {
    if (view !== "questionnaire" && !allowFromResult) return;
    const validation = validateStep(1) || validateStep(2) || validateStep(3);
    if (validation) {
      setError(validation);
      return;
    }
    if (!primaryPhoto) {
      setError(t("seasonalPolaroid.flow.validation.photo"));
      setStep(1);
      return;
    }
    if (!generationEnabled) {
      setNotice(t("seasonalPolaroid.flow.developmentNotice"));
      return;
    }

    if (!occasionReady) {
      setError(t("seasonalPolaroid.flow.yearRound.occasionNotReady"));
      return;
    }

    const sceneAnswers = isArtStyleFlow
      ? { costume: "", scene: "", vibe: "" }
      : defaultPolaroidSceneAnswers(answers.themeId || "halloween", answers.occasionId, answers.status, answers);

    const questionnaire: SeasonalPolaroidQuestionnaire = {
      themeId: answers.themeId || "halloween",
      occasionId: answers.occasionId && isPolaroidOccasionAdmitted(answers.occasionId, themeFlags) ? answers.occasionId : "",
      locale: lang,
      petName: answers.petName.trim(),
      species: answers.species,
      status: answers.status,
      costume: sceneAnswers.costume,
      scene: sceneAnswers.scene,
      vibe: sceneAnswers.vibe,
      personalities: [],
      habit: "",
      customHabit: "",
      callName: isArtStyleFlow ? "" : answers.callName,
      customCallName: isArtStyleFlow ? "" : answers.customCallName.trim(),
      occasionQuestion1: isArtStyleFlow ? "" : answers.occasionQuestion1.trim(),
      occasionQuestion2: isArtStyleFlow ? "" : answers.occasionQuestion2.trim(),
      questionnaireVersion: "occasion-v2",
      generationMode: answers.generationMode,
      // A regeneration must be a new idempotent request. The initial
      // submission intentionally leaves this empty so safe retries reuse the
      // same job, while each explicit regeneration gets a fresh job/result.
      generationNonce: allowFromResult
        ? (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${answers.petName}`)
        : nextComposition.current,
    };
    setSavedNotice(false);
    setError(null);
    setNotice(null);
    setGenerationError(null);
    setGenerationResult(null);
    releaseImagePreview();
    setGenerationStatus("queued");
    setView("developing");
    try {
      const response = await admitSeasonalPolaroid(
        buildSeasonalPolaroidFormData(questionnaire, composedPhotoRef.current ?? primaryPhoto.file, selectedPet?.petId),
      );
      const session: SeasonalPolaroidGenerationSession = {
        ownerId,
        resultKey: newResultKey(),
        jobId: response.jobId,
        capability: response.capability,
        locale: lang,
        petName: answers.petName.trim(),
        petId: response.petId ?? selectedPet?.petId ?? null,
      };
      saveSeasonalPolaroidSession(session);
      activeResult.current = session.resultKey;
      changeResultUrl(session.resultKey, session.petId);
      setGenerationSession(session);
      setGenerationStatus(response.status === "queued" || response.status === "processing" ? response.status : "processing");
      if (typeof response.trialRemaining === "number" && Number.isInteger(response.trialRemaining) && response.trialRemaining >= 0) {
        setTrialRemaining(response.trialRemaining);
      }
    } catch (requestError) {
      if (allowFromResult) leaveResult();
      setGenerationStatus(null);
      setView("questionnaire");
      const sessionExpired = requestError instanceof SeasonalPolaroidRequestError && requestError.status === 401;
      const message = seasonalRequestErrorMessage(requestError, lang, t);
      setGenerationError(sessionExpired ? null : message);
      setError(sessionExpired ? null : message);
      // A session can expire between the client check and server admission.
      // Refresh the authoritative session state and reopen OTP instead of
      // allowing a stale client flag to retry as if it were authenticated.
      if (sessionExpired) {
        await authSession.refresh();
        setEmailStep("email");
        setGenerationCode("");
        setEmailError(null);
        setEmailModalOpen(true);
      }
      if (!selectedPet) {
        void readSeasonalPolaroidTrial().then((trial) => {
          setDeveloperTesting(trial.developer === true);
          if (trial.remaining !== null) setTrialRemaining(trial.remaining);
        }).catch(() => undefined);
      }
      if (!selectedPet && requestError instanceof SeasonalPolaroidRequestError && requestError.code === "guest_trial_exhausted") {
        setTrialRemaining(0);
      }
    }
  };

  const regenerate = () => {
    if (generationStatus || imageLoading || mockMode) return;
    if (!generationEnabled) {
      setNotice(t("seasonalPolaroid.flow.developmentNotice"));
      return;
    }
    if (!primaryPhoto) { startOver(); return; }
    setGenerationSession(null);
    setGenerationResult(null);
    setGenerationError(null);
    setGenerationStatus(null);
    setSavedNotice(false);
    setSaveError(null);
    releaseImagePreview();
    setMockMode(false);
    if (authSession.status === "authenticated") {
      void runGeneration(true);
      return;
    }
    setView("questionnaire");
    setEmailModalOpen(true);
  };

  const startMockPreview = () => {
    if (process.env.NODE_ENV === "production") return;
    const mockResult: SeasonalPolaroidResult = {
      resultId: "development-mock",
      image: { kind: "data-url", mimeType: "image/jpeg" },
      memo: {
        locale: lang,
        lines: lang === "ko"
          ? [
              `${answers.customCallName || t("seasonalPolaroid.generation.mockOwner")}, 나 ${answers.petName || "아이"}야!`,
              "오늘은 포근한 한 장을 담았어,",
              `${answers.habit ? "작은 습관까지" : "소중한 순간까지"} 마음에 두고,`,
              "여기 참 따뜻하고 좋아.",
            ] as [string, string, string, string]
          : [
              `${answers.customCallName || t("seasonalPolaroid.generation.mockOwner")}, it's ${answers.petName || "me"}!`,
              "I'm cozy in this little scene,",
              `${answers.habit ? "keeping my tiny habit close," : "holding this small moment,"}`,
              "and this quiet day feels like home.",
            ] as [string, string, string, string],
      },
      themeId: (answers.themeId || "halloween") as SeasonalPolaroidResult["themeId"],
      costumeId: isEverydayPolaroidArtStyle(answers.themeId) ? "" : answers.costume || "surprise",
      generation: { themeId: (answers.themeId || "halloween") as SeasonalPolaroidResult["themeId"], occasionId: answers.occasionId || null, imageModel: "development-mock", textModel: "development-mock", generatedAt: new Date().toISOString() },
      saveProof: null,
    };
    setMockMode(true);
    setGenerationResult(mockResult);
    setGenerationStatus(null);
    setGenerationError(null);
    releaseImagePreview();
    setImageUrl(primaryPhoto?.url ?? null);
    setView("result");
  };

  const startMockDeveloping = () => {
    if (process.env.NODE_ENV === "production") return;
    releaseImagePreview();
    setMockMode(true);
    setGenerationResult(null);
    setGenerationError(null);
    setGenerationStatus("processing");
    setView("developing");
  };

  function leaveResult() {
    activeResult.current = null;
    if (resultKey !== null) changeResultUrl(null);
    setMissingResult(false);
    setPendingAction(null);
  }

  const startOver = () => {
    leaveResult();
    const pending = readPendingResultSave();
    if (pending?.kind === "seasonal-polaroid") clearPendingResultSave();
    setGenerationSession(null);
    setGenerationResult(null);
    setGenerationStatus(null);
    setGenerationError(null);
    setMockMode(false);
    releaseImagePreview();
    setView("questionnaire");
  };

  const exportSeasonalPolaroid = async (): Promise<Blob | null> => {
    const node = polaroidRef.current;
    if (!node || !imageUrl || mockMode) return null;
    try {
      // Shared with the My Polaroids gallery, so the file matches the
      // approved on-screen composition on every surface.
      return await exportSeasonalPolaroidPng(node);
    } catch {
      return null;
    }
  };

  const downloadSeasonalPolaroid = async (): Promise<boolean> => {
    if (isDownloading) return false;
    setIsDownloading(true);
    setSaveError(null);
    try {
      const blob = await exportSeasonalPolaroid();
      if (!blob) throw new Error("export_failed");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.download = `soultrace-${answers.petName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "polaroid"}.png`;
      anchor.href = url;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch {
      setSaveError(t("seasonalPolaroid.generation.downloadError"));
      return false;
    } finally {
      setIsDownloading(false);
    }
  };

  const saveSeasonalResult = async (action: "save" | "download"): Promise<"saved" | "save_failed"> => {
    if (saveLock.current) return "saved";
    if (mockMode || !generationSession || !generationResult) {
      setSaveError(t("seasonalPolaroid.generation.saveUnavailable"));
      return "save_failed";
    }
    saveLock.current = true;
    setIsSaving(true);
    setSaveError(null);
    try {
      const response = await fetch("/api/account-result/seasonal-polaroid", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          resultId: generationResult.resultId,
          jobId: generationSession.jobId,
          capability: generationSession.capability,
          petId: generationSession.petId ?? null,
        }),
      });
      const payload = await response.json().catch(() => null) as { status?: string; error?: string } | null;
      if (!response.ok || (payload?.status !== "saved" && payload?.status !== "already_saved")) {
        setSaveError(payload?.error === "authentication_required"
          ? t("seasonalPolaroid.generation.authenticationRequired")
          : t("seasonalPolaroid.generation.saveError"));
        return "save_failed";
      }
      setSavedNotice(true);
      setPendingAction(null);
      const pending = readPendingResultSave();
      if (pending?.kind === "seasonal-polaroid" && pending.resultId === generationResult.resultId) clearPendingResultSave();
      saveSeasonalPolaroidSession({ ...generationSession, pendingAction: undefined });
      if (action === "download") await downloadSeasonalPolaroid();
      await authSession.refresh();
      return "saved";
    } catch {
      setSaveError(t("seasonalPolaroid.generation.saveError"));
      return "save_failed";
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  };

  const requestSeasonalAction = (action: "save" | "download") => {
    if (mockMode) {
      setSaveError(t("seasonalPolaroid.generation.mockSaveUnavailable"));
      return;
    }
    if (authSession.status === "loading") return;
    if (!generationSession || !generationResult) {
      setSaveError(t("seasonalPolaroid.generation.saveError"));
      return;
    }
    if (action === "download" && (savedNotice || generationResult.generation.presentation === "composition-v1")) {
      void downloadSeasonalPolaroid();
      return;
    }
    if (authSession.status === "authenticated") {
      void saveSeasonalResult(action);
      return;
    }
    setPendingAction(action);
    writePendingResultSave({
      kind: "seasonal-polaroid",
      resultId: generationResult.resultId,
      proof: generationSession.capability,
      jobId: generationSession.jobId,
      capability: generationSession.capability,
      action,
    });
    saveSeasonalPolaroidSession({ ...generationSession, pendingAction: action });
    setSaveGateOpen(true);
  };

  useEffect(() => {
    if (view !== "result" || !generationResult || !pendingAction || mockMode || authSession.status !== "authenticated") return;
    void saveSeasonalResult(pendingAction);
    // The save lock prevents duplicate requests while auth/session state settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession.status, generationResult, mockMode, pendingAction, view]);

  useEffect(() => {
    if (view !== "result" || !generationResult || !pendingAction || mockMode || authSession.status !== "anonymous") return;
    setSaveGateOpen(true);
  }, [authSession.status, generationResult, mockMode, pendingAction, view]);

  const goNext = () => {
    const validation = validateStep(step);
    if (validation) {
      setError(validation);
      const target = "polaroid-question-error";
      requestAnimationFrame(() => {
        document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      return;
    }
    setError(null);
    if (step < 4) setStep((current) => (current + 1) as Step);
    else void startGeneration();
  };

  const goBack = () => {
    setError(null);
    setNotice(null);
    if (step > 1) setStep((current) => (current - 1) as Step);
  };

  const generateFromCompose = async () => {
    if (!primaryPhoto) return;
    try {
      const adjusted = await composePhotoForGeneration(primaryPhoto.file, photoZoom, photoPositionX, photoPositionY);
      const validation = validateSeasonalPolaroidPhoto(adjusted);
      if (validation) {
        setError(photoErrorMessage(validation, t));
        return;
      }
      composedPhotoRef.current = adjusted === primaryPhoto.file ? null : adjusted;
      startGeneration();
    } catch {
      setError(lang === "en" ? "The photo framing could not be applied. Please try again." : "사진 구도를 적용하지 못했어요. 다시 시도해 주세요.");
    }
  };

  const currentTitle = status === "passed"
    ? t(`seasonalPolaroid.flow.yearRound.screen${step}TitlePassed`)
    : t(`seasonalPolaroid.flow.yearRound.screen${step}Title`);
  const currentIntro = status === "passed"
    ? t(`seasonalPolaroid.flow.yearRound.screen${step}IntroPassed`)
    : t(`seasonalPolaroid.flow.yearRound.screen${step}Intro`);

  const unavailable = missingResult || petProfileError || authSession.status === "anonymous";
  const switchingResults = generationSession && generationSession.resultKey !== resultKey;
  if (resultKey !== null && (unavailable || view === "questionnaire" || switchingResults)) {
    return <ResultRecovery lang={lang} failed={unavailable} />;
  }

  if (showPhotoPicker && view === "questionnaire" && initialPetId) {
    const pickerPet = selectedPet ?? savedPets.find((pet) => pet.petId === initialPetId);
    return <PolaroidPhotoPicker
      petId={initialPetId}
      petName={pickerPet?.petName ?? (lang === "en" ? "Your pet" : "반려동물")}
      lifeStatus={pickerPet?.lifeStatus === "memorial" ? "memorial" : pickerPet?.lifeStatus === "living" ? "living" : "unspecified"}
      photos={pickerPhotos}
      loading={pickerLoading}
      loadError={pickerLoadError}
      petLoading={petProfileLoading}
      petError={petProfileError}
      photoLoading={pickerPhotoLoading}
      selectedPhotoId={primaryPhoto?.id ?? null}
      selectedPhotoUrl={primaryPhoto?.url ?? null}
      photoError={photoError}
      backHref={backHref}
      confirmLeave={confirmLeave}
      onSelectPhoto={(photo) => void selectArchivePhoto(photo)}
      onSelectDevice={setPhoto}
      onContinue={() => {
        setError(null);
        setAnswers((current) => ({
          ...current,
          themeId: isEverydayPolaroidArtStyle(current.themeId)
            ? current.themeId
            : artThemes[0]?.id ?? "gouache-story",
          species: current.species || (selectedPetSpecies?.id as PolaroidSpecies | undefined) || "",
          petName: selectedPet?.petName ?? current.petName,
          callName: "",
          customCallName: "",
          costume: "",
          scene: "",
          vibe: "",
          personalities: [],
          habit: "",
          customHabit: "",
          occasionQuestion1: "",
          occasionQuestion2: "",
          occasionId: COMPOSE_TRIAL_THEME_IDS.includes(current.occasionId as (typeof COMPOSE_TRIAL_THEME_IDS)[number])
            ? current.occasionId
            : COMPOSE_TRIAL_THEME_IDS[0],
          generationMode: undefined,
        }));
        setStep(1);
        setShowPhotoPicker(false);
        setShowComposeScreen(true);
      }}
    />;
  }

  if (showComposeScreen && view === "questionnaire" && selectedPet && primaryPhoto) {
    const composeBackgrounds = COMPOSE_TRIAL_THEME_IDS
      .map((id) => polaroidOccasionItem(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item?.implemented));
    const composeStyles = artThemes.length
      ? artThemes
      : [polaroidThemeCatalogEntry(answers.themeId)].filter((entry): entry is PolaroidThemeCatalogEntry => Boolean(entry));
    const selectedOccasionId = answers.occasionId;
    return <PolaroidComposeScreen
      petId={selectedPet.petId}
      petName={selectedPet.petName}
      lifeStatus={selectedPet.lifeStatus === "living" || selectedPet.lifeStatus === "memorial" ? selectedPet.lifeStatus : "unspecified"}
      photoUrl={primaryPhoto.url}
      zoom={photoZoom}
      positionX={photoPositionX}
      positionY={photoPositionY}
      themeId={answers.themeId}
      occasionId={selectedOccasionId}
      backgrounds={composeBackgrounds}
      artStyles={composeStyles}
      error={error}
      notice={notice}
      onBack={() => { setError(null); setNotice(null); setShowComposeScreen(false); setShowPhotoPicker(true); }}
      onZoomChange={setPhotoZoom}
      onPositionChange={(axis, value) => axis === "x" ? setPhotoPositionX(value) : setPhotoPositionY(value)}
      onThemeChange={updateTheme}
      onOccasionChange={(value) => updateAnswers({ occasionId: value, generationMode: undefined, costume: "", scene: "", vibe: "" })}
      onGenerate={() => void generateFromCompose()}
    />;
  }

  if (view !== "questionnaire") {
    return (
      <>
        <PolaroidGenerationExperience
          lang={lang}
          t={t}
          petName={generationResult?.pet?.name || selectedPet?.petName || answers.petName}
          petId={generationSession?.petId ?? null}
          // The saved result decides the frame. The draft only covers a
          // Polaroid still being made, and is empty on a resumed session.
          themeId={resolvePolaroidFrameThemeId(generationResult?.themeId, answers.themeId) ?? ""}
          status={answers.status}
          generationStatus={generationStatus}
          generationResult={generationResult}
          generationError={generationError}
          imageUrl={imageUrl}
          imageLoading={imageLoading}
          mockMode={mockMode}
          loadingMessageIndex={loadingMessageIndex}
          polaroidRef={polaroidRef}
          savedNotice={savedNotice}
          saveError={saveError}
          isSaving={isSaving}
          isDownloading={isDownloading}
          authStatus={authSession.status}
          generationEnabled={generationEnabled}
          onDownload={() => requestSeasonalAction("download")}
          onSave={() => requestSeasonalAction("save")}
          onShare={async () => {
            try {
              const blob = await exportSeasonalPolaroid();
              if (!blob) {
                setSaveError(t("seasonalPolaroid.flow.yearRound.shareError"));
                return;
              }
              const file = new File([blob], "soultrace-polaroid.png", { type: "image/png" });
              if (navigator.share && navigator.canShare?.({ files: [file] })) {
                await navigator.share({ files: [file], title: answers.petName });
                return;
              }
              await downloadSeasonalPolaroid();
            } catch (error) {
              if (error instanceof DOMException && error.name === "AbortError") return;
              setSaveError(t("seasonalPolaroid.flow.yearRound.shareError"));
            }
          }}
          onRegenerate={() => {
            if (generationResult?.generation.presentation !== "composition-v1") return regenerate();
            // Return to editing. Only the next explicit Generate submits a new job.
            nextComposition.current = newResultKey();
            startOver();
          }}
          onStartOver={startOver}
          onRetry={() => {
            leaveResult();
            setGenerationError(null);
            setGenerationSession(null);
            setView("questionnaire");
          }}
        />
        <LetterDownloadGate
          open={saveGateOpen}
          purpose="seasonal-polaroid"
          pendingEmail={authSession.email}
          onClose={() => setSaveGateOpen(false)}
          onVerified={async () => {
            const saved = await saveSeasonalResult(pendingAction ?? "save");
            if (saved === "saved") setSaveGateOpen(false);
            return saved;
          }}
        />
      </>
    );
  }

  return (
    <main className="flex min-h-[100svh] flex-col overflow-x-hidden bg-[#e7f0f4] text-[#1e4d3a]" data-polaroid-flow={answers.themeId || "halloween"}>
      <header className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3 px-5 py-4 sm:px-7 md:px-10 md:py-5">
        <BackNavLink href={backHref} confirmLeave={confirmLeave} className={`inline-flex min-h-11 w-fit items-center gap-2 rounded-md text-sm text-[#3e6554] transition hover:text-[#3e6274] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#55603a] sm:text-base ${bodyFont}`}>
          <span aria-hidden="true" className="text-xl leading-none">←</span>
          <span>{t("seasonalPolaroid.flow.back")}</span>
        </BackNavLink>
        <Link href={tabs.hrefs.home} onClick={(event) => { if (!confirmLeave()) event.preventDefault(); }} className="flex flex-col items-center text-[#1e4d3a]">
          <BrandMark className="h-8 w-8" />
          <p className="font-display-en text-center text-sm tracking-[0.06em]">SoulTrace</p>
        </Link>
        <div className="justify-self-end"><LanguageToggle tone="paper" /></div>
      </header>

      <section className="mx-auto w-full max-w-[1240px] px-4 pb-14 pt-3 sm:px-7 md:px-10 md:pt-6">
        <div className="mx-auto max-w-[960px]">
          <div className="flex items-center justify-between gap-3">
            <p className="font-display-en text-[10px] uppercase tracking-[0.28em] text-[#3e6274] sm:text-xs">{t("seasonalPolaroid.flow.yearRound.pageTitle")}</p>
            <div className="flex items-center gap-3">
              {generationEnabled && developerTesting ? (
                <p className={`text-xs text-[#3e6274] ${bodyFont}`} aria-live="polite">
                  {t("seasonalPolaroid.flow.generation.developerUnlimited")}
                </p>
              ) : null}
              <p className={`text-xs text-[#5d7c88] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.stepOf").replace("%STEP%", String(step))}</p>
            </div>
          </div>
          <p className={`mt-3 text-sm leading-6 text-[#3e6554] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.pageIntro")}</p>
          <ol className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-2" aria-label={t("seasonalPolaroid.flow.yearRound.stepOf").replace("%STEP%", String(step))}>
            {STEP_IDS.map((id, index) => {
              const stepNumber = index + 1;
              const complete = stepNumber < step;
              const active = stepNumber === step;
              return (
                <li key={id} className="min-w-0">
                  <div className={`h-1 rounded-full transition-colors ${complete || active ? "bg-[#55603a]" : "bg-[#d9c2b0]"}`} />
                  <span className={`mt-2 block truncate text-[9px] uppercase tracking-[0.12em] sm:text-[10px] ${active ? "text-[#3e6274]" : "text-[#5d7c88]"} ${lang === "ko" ? "font-ko" : "font-display-en"}`}>
                    {t(`seasonalPolaroid.flow.yearRound.steps.${id}`)}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="mx-auto mt-7 grid max-w-[1120px] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.74fr)] lg:items-start lg:gap-8">
          <section className="order-2 min-w-0 rounded-[24px] border border-[#d9c2b0] bg-[#f6ebe3] p-5 shadow-[0_8px_28px_rgba(121,92,53,0.08)] sm:p-7 lg:order-1" aria-labelledby="polaroid-question-title">
            <p className={`text-[10px] uppercase tracking-[0.25em] text-[#3e6274] sm:text-xs ${lang === "ko" ? "font-ko" : "font-display-en"}`}>{t(`seasonalPolaroid.flow.yearRound.screen${step}Kicker`)}</p>
            <h1 id="polaroid-question-title" className={`mt-4 text-[1.65rem] font-light leading-tight text-[#1e4d3a] sm:text-3xl ${bodyFont}`}>{currentTitle}</h1>
            <p className={`mt-3 max-w-2xl whitespace-pre-line text-sm font-extralight leading-7 text-[#3e6554] sm:text-base ${bodyFont}`}>{currentIntro}</p>

            <div className="mt-7">
              {step === 1 ? (
                <div className="space-y-7">
                  {petProfileLoading ? <p role="status" className={`text-sm text-[#3e6554] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.petProfileLoading")}</p> : null}
                  {petProfileError ? <p role="alert" className={`rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.petProfileUnavailable")}</p> : null}
                  {selectedPet ? (
                    <div className="rounded-2xl border border-[#d8c4a5] bg-[#f6ebe3] p-4">
                      <p className={`text-sm font-medium text-[#1e4d3a] ${bodyFont}`}>{selectedPet.petName}</p>
                      <p className={`mt-1 text-xs leading-5 text-[#5d7c88] ${bodyFont}`}>
                        {selectedPetSpecies
                          ? t(optionPath(selectedPetSpecies))
                          : selectedPet.species?.trim() || t("seasonalPolaroid.flow.options.species.other")}
                        {selectedPetStatus ? ` · ${t(`seasonalPolaroid.flow.options.status.${selectedPetStatus}`)}` : ""}
                      </p>
                    </div>
                  ) : null}
                  {savedPets.length && (!selectedPet || savedPets.length > 1) ? (
                    <div className="space-y-2">
                      <p className={`text-sm text-[#1e4d3a] ${bodyFont}`}>
                        {t(selectedPet
                          ? "seasonalPolaroid.flow.yearRound.changePet"
                          : "seasonalPolaroid.flow.yearRound.useSavedPet")}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {savedPets.map((pet) => (
                          <button key={pet.petId} type="button" onClick={() => applySavedPet(pet)} aria-pressed={selectedPet?.petId === pet.petId} className={`min-h-10 rounded-full border border-[#d9c2b0] bg-[#f6ebe3] px-3 py-2 text-xs text-[#1e4d3a] transition hover:border-[#55603a] ${bodyFont}`}>
                            {pet.petName}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {!selectedPet ? <div className="space-y-2">
                    <label htmlFor="seasonal-pet-name" className={`text-sm text-[#1e4d3a] ${bodyFont}`}>{t("seasonalPolaroid.flow.screen1.nameLabel")}</label>
                    <input id="seasonal-pet-name" type="text" maxLength={12} value={answers.petName} onChange={(event) => updateAnswers({ petName: event.target.value.slice(0, 12) }, { kind: "default" })} placeholder={t("seasonalPolaroid.flow.screen1.namePlaceholder")} className={fieldClass(lang, Boolean(error && !answers.petName.trim()))} />
                    <p className={`text-right text-xs text-[#8F8578] ${bodyFont}`}>{answers.petName.length} / 12</p>
                  </div> : null}
                  {(!selectedPet || !SPECIES_OPTIONS.some((item) => item.id === selectedPet.species)) ? <OptionGroup label={t("seasonalPolaroid.flow.screen1.speciesLabel")} options={SPECIES_OPTIONS} selected={answers.species} onSelect={(id) => updateSpecies(id as PolaroidSpecies)} bodyFont={bodyFont} /> : null}
                  <input ref={primaryInputRef} type="file" accept={SEASONAL_POLAROID_PHOTO_ACCEPT} className="hidden" onChange={(event) => onPhotoInput(event.target.files)} />
                  <PhotoSlotView photo={primaryPhoto} label={t("seasonalPolaroid.flow.screen2.primaryLabel")} emptyLabel={t("seasonalPolaroid.flow.screen2.empty")} uploadLabel={t("seasonalPolaroid.flow.screen2.upload")} changeLabel={t("seasonalPolaroid.flow.screen2.change")} removeLabel={t("seasonalPolaroid.flow.screen2.remove")} onChoose={openPhotoPicker} onRemove={removePhoto} required bodyFont={bodyFont} />
                  <div className="rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] p-4">
                    <p className={`text-sm text-[#1e4d3a] ${bodyFont}`}>{t("seasonalPolaroid.flow.screen2.tipsTitle")}</p>
                    <p className={`mt-2 text-xs leading-6 text-[#5d7c88] ${bodyFont}`}>{t("seasonalPolaroid.flow.screen2.tips")}</p>
                    <p className={`mt-3 text-[11px] text-[#8F8578] ${bodyFont}`}>{t("seasonalPolaroid.flow.photoLimit")}</p>
                    <p className={`mt-1 text-[11px] leading-5 text-[#8F8578] ${bodyFont}`}>{t("seasonalPolaroid.flow.photoHeic")}</p>
                  </div>
                  {photoError ? <p role="alert" className={`text-sm leading-6 text-red-700 ${bodyFont}`}>{photoError}</p> : null}
                </div>
              ) : null}

              {step === 2 ? (
                <div className="space-y-10">
                  {yearRoundEnabled ? (
                    <section className="space-y-3">
                      <h2 className={`text-sm text-[#1e4d3a] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.artCategory")}</h2>
                      <div className="grid grid-cols-3 gap-2 sm:gap-3" data-polaroid-art-count={artThemes.length}>
                        {artThemes.map((item) => (
                          <ThemeCard key={item.id} entry={item} selected={answers.themeId === item.id} locale={lang} onSelect={() => updateTheme(item.id)} compact />
                        ))}
                      </div>
                    </section>
                  ) : null}
                  <section className="space-y-3" data-polaroid-occasion-list="">
                    <div className="space-y-2">
                      <h2 className={`text-center text-sm tracking-[0.12em] text-[#1e4d3a] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.seasonalCategory")}</h2>
                      <p className={`text-sm leading-6 text-[#3e6554] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.occasionHint")}</p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {POLAROID_OCCASION_GROUPS.flatMap((group) => group.items).map((item) => {
                        const isPreserveOriginal = item.id === "preserve-original-scene";
                        const ready = item.implemented && (isPreserveOriginal || isPolaroidOccasionAdmitted(item.id, themeFlags));
                        const selected = isPreserveOriginal ? answers.generationMode === "preserve-original-scene" : answers.occasionId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!ready}
                            aria-pressed={selected}
                            aria-label={`${lang === "ko" ? item.titleKo : item.titleEn}${ready ? "" : ` — ${t("seasonalPolaroid.flow.yearRound.comingSoon")}`}`}
                            onClick={() => updateOccasion(item.id)}
                            className={`min-h-12 rounded-full border px-3 py-3 text-center text-sm leading-5 transition disabled:cursor-not-allowed disabled:opacity-50 ${selected ? "border-[#55603a] bg-[#ead6c4] text-[#1e4d3a]" : "border-[#d9c2b0] bg-[#f6ebe3] text-[#1e4d3a] hover:border-[#55603a]/60"} ${bodyFont}`}
                          >
                            {lang === "ko" ? item.titleKo : item.titleEn}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </div>
              ) : null}

              {step === 3 ? (
                <div className="space-y-8">
                  {(() => {
                    const questionsConfig = getOccasionQuestions(answers.occasionId, answers.generationMode, answers.status || undefined);
                    if (questionsConfig) {
                      const petName = answers.petName.trim() || (lang === "ko" ? "반려동물" : "your pet");
                      const question1 = (lang === "ko" ? questionsConfig.question1.titleKo : questionsConfig.question1.titleEn).replaceAll("%PET_NAME%", petName);
                      const question2 = (lang === "ko" ? questionsConfig.question2.titleKo : questionsConfig.question2.titleEn).replaceAll("%PET_NAME%", petName);
                      return (
                        <>
                          <div className="space-y-2">
                            <label htmlFor="seasonal-question-1" className={`block text-sm leading-6 text-[#1e4d3a] ${bodyFont}`}>{question1}</label>
                            <textarea id="seasonal-question-1" aria-describedby="seasonal-question-1-help" maxLength={MAX_OCCASION_ANSWER_LENGTH} rows={2} value={answers.occasionQuestion1} onChange={(event) => updateAnswers({ occasionQuestion1: event.target.value.slice(0, MAX_OCCASION_ANSWER_LENGTH) })} placeholder={t("seasonalPolaroid.flow.screen6.questionAnswerPlaceholder")} className={`resize-y ${fieldClass(lang)}`} />
                            <p id="seasonal-question-1-help" className={`text-xs leading-5 text-[#5d7c88] ${bodyFont}`}>{t("seasonalPolaroid.flow.screen6.questionAnswerOptional")} · {answers.occasionQuestion1.length}/{MAX_OCCASION_ANSWER_LENGTH}</p>
                          </div>
                          <div className="space-y-2">
                            <label htmlFor="seasonal-question-2" className={`block text-sm leading-6 text-[#1e4d3a] ${bodyFont}`}>{question2}</label>
                            <textarea id="seasonal-question-2" aria-describedby="seasonal-question-2-help" maxLength={MAX_OCCASION_ANSWER_LENGTH} rows={2} value={answers.occasionQuestion2} onChange={(event) => updateAnswers({ occasionQuestion2: event.target.value.slice(0, MAX_OCCASION_ANSWER_LENGTH) })} placeholder={t("seasonalPolaroid.flow.screen6.questionAnswerPlaceholder")} className={`resize-y ${fieldClass(lang)}`} />
                            <p id="seasonal-question-2-help" className={`text-xs leading-5 text-[#5d7c88] ${bodyFont}`}>{t("seasonalPolaroid.flow.screen6.questionAnswerOptional")} · {answers.occasionQuestion2.length}/{MAX_OCCASION_ANSWER_LENGTH}</p>
                          </div>
                        </>
                      );
                    }
                    return null;
                  })()}
                  <OptionGroup label={t(status === "passed" ? "seasonalPolaroid.flow.screen6.callNameLabelPassed" : "seasonalPolaroid.flow.screen6.callNameLabel")} options={theme.callNames} selected={answers.callName} onSelect={(id) => updateAnswers({ callName: id }, { kind: "callName" })} bodyFont={bodyFont} />
                  {answers.callName === "by-name" ? <input type="text" maxLength={40} value={answers.customCallName} onChange={(event) => updateAnswers({ customCallName: event.target.value.slice(0, 40) })} placeholder={t("seasonalPolaroid.flow.screen6.callNameCustomPlaceholder")} className={fieldClass(lang)} /> : null}
                </div>
              ) : null}

              {step === 4 ? (
                <div className="space-y-5">
                  {answers.petName.trim() ? (
                    <p className={`text-sm font-semibold leading-6 text-[#1e4d3a] ${bodyFont}`}>
                      {lang === "ko" ? `이번 폴라로이드의 주인공: ${answers.petName.trim()}` : `This polaroid is for ${answers.petName.trim()}`}
                    </p>
                  ) : null}
                  <p className={`text-sm leading-6 text-[#3e6554] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.previewHint")}</p>
                  <dl className={`grid gap-3 text-sm text-[#1e4d3a] ${bodyFont}`}>
                    <div className="rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] px-4 py-3"><dt className="text-xs text-[#5d7c88]">{t("seasonalPolaroid.flow.yearRound.artStyleLabel")}</dt><dd className="mt-1">{selectedTheme ? polaroidThemeTitle(selectedTheme, lang) : answers.themeId}</dd></div>
                    <div className="rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] px-4 py-3"><dt className="text-xs text-[#5d7c88]">{t("seasonalPolaroid.flow.yearRound.occasionLabel")}</dt><dd className="mt-1">{selectedOccasion ? (lang === "ko" ? selectedOccasion.titleKo : selectedOccasion.titleEn) : t("seasonalPolaroid.flow.yearRound.occasionNone")}</dd></div>
                    <div className="rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] px-4 py-3"><dt className="text-xs text-[#5d7c88]">{t("seasonalPolaroid.flow.screen1.nameLabel")}</dt><dd className="mt-1">{answers.petName}</dd></div>
                  </dl>
                  {!occasionReady ? <p role="status" className={`text-sm leading-6 text-[#3e6274] ${bodyFont}`}>{t("seasonalPolaroid.flow.yearRound.occasionNotReady")}</p> : null}
                  {primaryPhoto ? <img src={primaryPhoto.url} alt="" className="h-auto w-full rounded-2xl border border-[#d9c2b0] object-contain" /> : null}
                </div>
              ) : null}
            </div>

            {error ? <p id="polaroid-question-error" role="alert" className={`mt-6 rounded-xl border border-[#d8b4a0] bg-[#fff1ea] px-4 py-3 text-sm leading-6 text-[#7a3e2b] ${bodyFont}`}>{error}</p> : null}
            {notice ? <p role="status" className={`mt-6 rounded-xl border border-[#d9c2b0] bg-[#f6ebe3] px-4 py-3 text-sm leading-6 text-[#3e6554] ${bodyFont}`}>{notice}</p> : null}

            <nav className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[#d9c2b0] pt-6" aria-label="Polaroid questionnaire navigation">
              <button type="button" onClick={goBack} disabled={step === 1} className={`min-h-12 rounded-xl border border-[#8aabbc] px-5 py-3 text-sm text-[#1e4d3a] transition hover:bg-[#ead6c4] disabled:cursor-not-allowed disabled:opacity-35 ${bodyFont}`}>{t("seasonalPolaroid.flow.backStep")}</button>
              <div className="ml-auto flex flex-wrap justify-end gap-3">
                <button type="button" onClick={goNext} disabled={(step === 4 && authSession.status === "loading") || (step === 4 && !occasionReady)} className={`min-h-12 rounded-xl bg-[#55603a] px-6 py-3 text-sm font-medium text-[#f6ebe3] transition hover:bg-[#46502f] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#55603a] disabled:cursor-not-allowed disabled:opacity-55 ${bodyFont}`}>
                  {step === 4 ? t("seasonalPolaroid.flow.yearRound.createPolaroid") : t("seasonalPolaroid.flow.next")}
                </button>
              </div>
            </nav>
          </section>

          <aside className="order-1 min-w-0 lg:sticky lg:top-6 lg:order-2" aria-label={t("seasonalPolaroid.flow.preview.label")}>
            <div className="rounded-[24px] border border-[#d9c2b0] bg-[#f6ebe3] p-4 shadow-[0_8px_28px_rgba(121,92,53,0.08)] sm:p-5">
              <div className="flex items-center justify-between gap-3 px-1">
                <p className="font-display-en text-[10px] uppercase tracking-[0.28em] text-[#3e6274]">{t("seasonalPolaroid.flow.preview.label")}</p>
              </div>
              <div className="mx-auto mt-4 w-[min(100%,380px)]">
                {answers.themeId && (isMemberPolaroidArtStyle(answers.themeId) || isEverydayPolaroidArtStyle(answers.themeId)) ? (
                  <SoulTraceKeepsakeCard
                    lang={lang}
                    t={t}
                    themeId={answers.themeId}
                    imageUrl={primaryPhoto?.url ?? null}
                    imageAlt={t("polaroidPreviewAlt")}
                    memoLines={answers.petName ? [answers.petName] : []}
                    showMemo={Boolean(answers.petName.trim())}
                    placeholder={!primaryPhoto}
                    placeholderLabel={t("seasonalPolaroid.flow.preview.placeholder")}
                    createdAt={new Date().toISOString()}
                  />
                ) : answers.themeId ? (
                  <SeasonalPolaroidFrame
                    lang={lang}
                    t={t}
                    themeId={answers.themeId}
                    imageUrl={primaryPhoto?.url ?? null}
                    imageAlt={t("polaroidPreviewAlt")}
                    memoLines={["", "", "", ""]}
                    showMemo={false}
                    placeholder={!primaryPhoto}
                    className={`${SEASONAL_POLAROID_FRAME_BASE_CLASS} rounded-[12px]`}
                  />
                ) : (
                  <SoulTraceKeepsakeCard
                    lang={lang}
                    t={t}
                    themeId=""
                    imageUrl={primaryPhoto?.url ?? null}
                    imageAlt={t("polaroidPreviewAlt")}
                    memoLines={answers.petName ? [answers.petName] : []}
                    showMemo={Boolean(answers.petName.trim())}
                    placeholder={!primaryPhoto}
                    placeholderLabel={t("seasonalPolaroid.flow.preview.placeholder")}
                  />
                )}
              </div>

              {step >= 2 && answers.petName ? <div className="mt-5 rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] px-4 py-3.5" aria-live="polite">
                <p className={`text-[10px] uppercase tracking-[0.24em] text-[#3e6274] ${lang === "ko" ? "font-ko" : "font-display-en"}`}>{t("seasonalPolaroid.flow.preview.whisperLabel")}</p>
                <p key={`${whisperTrigger.kind}-${"id" in whisperTrigger ? whisperTrigger.id : ""}-${status}`} className={`mt-2 text-sm leading-7 text-[#1e4d3a] animate-fade-in ${bodyFont}`}>“{whisperText}”</p>
              </div> : null}

              {selectedChips.length ? <div className="mt-5">
                <p className={`px-1 text-[10px] uppercase tracking-[0.24em] text-[#8F8578] ${lang === "ko" ? "font-ko" : "font-display-en"}`}>{t("seasonalPolaroid.flow.preview.selections")}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {selectedChips.map((item) => <span key={item.id} className={`rounded-full border border-[#8fb4c8]/28 bg-black/30 px-2.5 py-1.5 text-xs text-[#DCCDB8] ${bodyFont}`}>{item.emoji} {label(item)}</span>)}
                </div>
              </div> : null}
            </div>
          </aside>
        </div>
      </section>

      {emailModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-sm" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="seasonal-email-title" className="relative w-full max-w-md rounded-[28px] border border-[#8fb4c8]/45 bg-[#15110D] px-6 py-8 shadow-[0_24px_90px_rgba(0,0,0,0.7)] sm:px-9 sm:py-10">
            <button type="button" onClick={() => { setEmailModalOpen(false); setEmailError(null); }} aria-label={t("seasonalPolaroid.flow.generation.emailClose")} className="absolute right-4 top-4 inline-flex size-10 items-center justify-center rounded-full text-2xl font-light text-[#B6AA99] transition hover:bg-[#8fb4c8]/10 hover:text-[#F5E6C8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8fb4c8]">×</button>
            <div className="mx-auto flex size-14 items-center justify-center rounded-full border border-[#8fb4c8]/45 bg-[#8fb4c8]/10 text-[#F0C65A]">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="m4 7 8 6 8-6" />
              </svg>
            </div>
            <h2 id="seasonal-email-title" className={`mt-6 text-center text-2xl font-light text-[#FFF0D0] sm:text-3xl ${bodyFont}`}>
              {t(emailStep === "code" ? "seasonalPolaroid.flow.generation.emailCodeHeading" : "seasonalPolaroid.flow.generation.emailHeading")}
            </h2>
            <p className={`mx-auto mt-3 max-w-sm text-center text-sm leading-6 text-[#D8C9B3] ${bodyFont}`}>
              {t(emailStep === "code" ? "seasonalPolaroid.flow.generation.emailCodeDescription" : "seasonalPolaroid.flow.generation.emailDescription")}
            </p>
            {emailStep === "email" ? (
              <form className="mt-7" noValidate onSubmit={(event) => { event.preventDefault(); void requestGenerationCode(); }}>
                <label htmlFor="seasonal-generation-email" className={`mb-2 block text-sm text-[#F3EAD8] ${bodyFont}`}>{t("seasonalPolaroid.flow.generation.emailLabel")}</label>
                <input id="seasonal-generation-email" type="email" inputMode="email" autoComplete="email" autoFocus value={generationEmail} onChange={(event) => { setGenerationEmail(event.target.value); setEmailError(null); }} placeholder={t("seasonalPolaroid.flow.generation.emailPlaceholder")} className={fieldClass(lang, Boolean(emailError))} aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "seasonal-generation-email-error" : "seasonal-generation-email-supporting"} disabled={emailStatus !== "idle"} />
                {emailError ? <p id="seasonal-generation-email-error" role="alert" className={`mt-2 text-sm text-red-200 ${bodyFont}`}>{emailError}</p> : null}
                <button type="submit" disabled={emailStatus !== "idle"} className={`mt-5 min-h-12 w-full rounded-xl bg-[#55603a] px-5 py-3 text-sm font-medium text-[#f6ebe3] shadow-[0_8px_24px_rgba(201,164,58,0.18)] transition hover:bg-[#46502f] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3EAD8] ${bodyFont}`}>
                  {emailStatus === "sending" ? t("seasonalPolaroid.flow.generation.emailSending") : t("seasonalPolaroid.flow.generation.emailContinue")}
                </button>
              </form>
            ) : (
              <form className="mt-7" onSubmit={(event) => { event.preventDefault(); void verifyGenerationCode(); }}>
                <p className={`mb-4 text-center text-sm text-[#D8B84C] ${bodyFont}`}>{generationEmail}</p>
                <label htmlFor="seasonal-generation-code" className={`mb-2 block text-sm text-[#F3EAD8] ${bodyFont}`}>{t("seasonalPolaroid.flow.generation.emailCodeLabel")}</label>
                <input id="seasonal-generation-code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus value={generationCode} onChange={(event) => { setGenerationCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setEmailError(null); }} placeholder={t("seasonalPolaroid.flow.generation.emailCodePlaceholder")} className={`${fieldClass(lang, Boolean(emailError))} text-center tracking-[0.35em]`} aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "seasonal-generation-code-error" : "seasonal-generation-code-supporting"} disabled={emailStatus !== "idle"} />
                {generationCodeTimeLeft !== null ? (
                  <p className={`mt-3 text-center text-sm text-[#D8B84C] ${bodyFont}`} aria-live="off">
                    {generationCodeSecondsLeft === 0
                      ? t("seasonalPolaroid.flow.generation.emailCodeExpired")
                      : t("seasonalPolaroid.flow.generation.emailCodeExpiresIn").replace("%TIME%", generationCodeTimeLeft)}
                  </p>
                ) : null}
                {emailError ? <p id="seasonal-generation-code-error" role="alert" className={`mt-2 text-sm text-red-200 ${bodyFont}`}>{emailError}</p> : null}
                <button type="submit" disabled={emailStatus !== "idle" || generationCode.length !== 6} className={`mt-5 min-h-12 w-full rounded-xl bg-[#55603a] px-5 py-3 text-sm font-medium text-[#f6ebe3] shadow-[0_8px_24px_rgba(201,164,58,0.18)] transition hover:bg-[#46502f] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F3EAD8] ${bodyFont}`}>
                  {emailStatus === "verifying" ? t("seasonalPolaroid.flow.generation.emailVerifying") : t("seasonalPolaroid.flow.generation.emailVerify")}
                </button>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
                  <button type="button" onClick={() => void requestGenerationCode()} disabled={emailStatus !== "idle" || Date.now() < resendAvailableAt} className={`text-[#D8B84C] underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-45 ${bodyFont}`}>
                    {t("seasonalPolaroid.flow.generation.emailResend")}
                  </button>
                  <button type="button" onClick={changeGenerationEmail} disabled={emailStatus !== "idle"} className={`text-[#B9AE9B] underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-45 ${bodyFont}`}>
                    {t("seasonalPolaroid.flow.generation.emailChange")}
                  </button>
                </div>
              </form>
            )}
            <p id="seasonal-generation-email-supporting" className={`mt-5 text-center text-xs leading-5 text-[#9F927F] ${bodyFont}`}>
              {emailError ? "" : t(emailStep === "code" ? "seasonalPolaroid.flow.generation.emailCodeSupporting" : "seasonalPolaroid.flow.generation.emailSupporting")}
            </p>
          </div>
        </div>
      ) : null}
      <StoryTabbar current="create" {...tabs} />
    </main>
  );
}

function ThemeCard({
  entry,
  selected,
  locale,
  onSelect,
  compact = false,
}: {
  entry: PolaroidThemeCatalogEntry;
  selected: boolean;
  locale: Locale;
  onSelect: () => void;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border text-left transition ${selected ? "border-[#55603a] bg-[#ead6c4]" : "border-[#d9c2b0] bg-[#f6ebe3]"}`}
    >
      <span className={`relative block w-full overflow-hidden bg-[#f3e6cf] ${compact ? "aspect-[4/3]" : "aspect-square"}`}>
        <img src={entry.thumb} alt="" className="h-full w-full object-cover object-[center_35%]" />
        {selected ? <span className="absolute right-1.5 top-1.5 rounded-full bg-[#55603a] px-1.5 py-0.5 text-[10px] text-[#f6ebe3]" aria-hidden="true">✓</span> : null}
      </span>
      <span className={`block px-2 pt-1.5 text-center text-[11px] font-medium leading-tight text-[#1e4d3a] sm:px-3 sm:text-sm ${locale === "ko" ? "break-keep" : ""}`}>
        {locale === "ko" ? entry.titleKo : entry.titleEn}
      </span>
      {compact ? null : (
        <span className="block px-3 pb-3 text-[11px] leading-5 text-[#5d7c88]">{locale === "ko" ? entry.hintKo : entry.hintEn}</span>
      )}
      {compact ? <span className="block pb-2" /> : null}
    </button>
  );
}

function OptionGroup({
  label,
  options,
  selected,
  onSelect,
  bodyFont,
  labelForOption,
}: {
  label: string;
  options: readonly SeasonalOption[];
  selected: string;
  onSelect: (id: string) => void;
  bodyFont: string;
  labelForOption?: (option: SeasonalOption) => string;
}) {
  const { t } = useLocale();

  return (
    <div>
      {label ? <p className={`mb-3 text-sm text-[#3e6554] ${bodyFont}`}>{label}</p> : null}
      <div className="grid min-w-0 grid-cols-1 auto-rows-fr gap-3 sm:grid-cols-2">
        {options.map((item) => <ChoiceButton key={item.id} option={item} label={labelForOption ? labelForOption(item) : t(optionPath(item))} selected={selected === item.id} onClick={() => onSelect(item.id)} bodyFont={bodyFont} />)}
      </div>
    </div>
  );
}

function PhotoSlotView({
  photo,
  label,
  emptyLabel,
  uploadLabel,
  changeLabel,
  removeLabel,
  onChoose,
  onRemove,
  required = false,
  bodyFont,
}: {
  photo: LocalPhoto | null;
  label: string;
  emptyLabel: string;
  uploadLabel: string;
  changeLabel: string;
  removeLabel: string;
  onChoose: () => void;
  onRemove: () => void;
  required?: boolean;
  bodyFont: string;
}) {
  return (
    <div className="rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] p-3 sm:p-4">
      <div className="flex items-center justify-between gap-3">
        <p className={`text-sm text-[#1e4d3a] ${bodyFont}`}>{label}</p>
        {required ? <span className="text-xs text-[#3e6274]">*</span> : null}
      </div>
      <div className="mt-3 flex items-center gap-4">
        <div className="relative size-24 shrink-0 overflow-hidden rounded-xl border border-[#d9c2b0] bg-[#f3e6cf] sm:size-28">
          {photo ? <img src={photo.url} alt="" className="h-full w-full object-contain" /> : <button type="button" onClick={onChoose} className={`flex h-full w-full flex-col items-center justify-center px-2 text-center text-xs text-[#5d7c88] transition hover:bg-[#ead6c4] focus-visible:outline-2 focus-visible:outline-[#55603a] ${bodyFont}`}><span className="text-xl" aria-hidden="true">＋</span><span className="mt-1">{emptyLabel}</span></button>}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onChoose} className={`min-h-10 rounded-lg border border-[#8aabbc] bg-[#e7f0f4] px-3 py-2 text-xs text-[#1e4d3a] transition hover:bg-[#ead6c4] focus-visible:outline-2 focus-visible:outline-[#55603a] ${bodyFont}`}>{photo ? changeLabel : uploadLabel}</button>
            {photo ? <button type="button" onClick={onRemove} className={`min-h-10 rounded-lg px-2 py-2 text-xs text-[#5d7c88] underline underline-offset-4 transition hover:text-[#7a3e2b] focus-visible:outline-2 focus-visible:outline-[#55603a] ${bodyFont}`}>{removeLabel}</button> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PolaroidGenerationExperience({
  archive,
  lang,
  t,
  petName,
  petId,
  themeId,
  status,
  generationStatus,
  generationResult,
  generationError,
  imageUrl,
  imageLoading,
  mockMode,
  loadingMessageIndex,
  polaroidRef,
  savedNotice,
  saveError,
  isSaving,
  isDownloading,
  authStatus,
  generationEnabled,
  onDownload,
  onSave,
  onShare,
  onRegenerate,
  onStartOver,
  onRetry,
}: {
  archive?: { href: string; print: React.ReactNode };
  lang: Locale;
  t: (path: string) => string;
  petName: string;
  petId: string | null;
  themeId: string;
  status: PolaroidStatus | "";
  generationStatus: "queued" | "processing" | null;
  generationResult: {
    themeId: string;
    memo?: SeasonalPolaroidResult["memo"];
    generation: Pick<SeasonalPolaroidResult["generation"], "occasionId" | "generatedAt" | "presentation">;
  } | null;
  generationError: string | null;
  imageUrl: string | null;
  imageLoading: boolean;
  mockMode: boolean;
  loadingMessageIndex: number;
  polaroidRef: RefObject<HTMLDivElement | null>;
  savedNotice: boolean;
  saveError: string | null;
  isSaving: boolean;
  isDownloading: boolean;
  authStatus: "loading" | "authenticated" | "anonymous";
  generationEnabled: boolean;
  onDownload: () => void;
  onSave: () => void;
  onShare: () => void;
  onRegenerate: () => void;
  onStartOver: () => void;
  onRetry: () => void;
}) {
  const withBack = useWithBack();
  const passed = status === "passed";
  const bodyFont = lang === "ko" ? "font-ko break-keep" : "font-display-en !tracking-normal";
  const loadingMessages = passed
    ? [
        t("seasonalPolaroid.generation.messages.passedOne"),
        t("seasonalPolaroid.generation.messages.passedTwo"),
        t("seasonalPolaroid.generation.messages.passedThree"),
      ]
    : [
        t("seasonalPolaroid.generation.messages.livingOne"),
        t("seasonalPolaroid.generation.messages.livingTwo"),
        t("seasonalPolaroid.generation.messages.livingThree"),
      ];
  const loadingMessage = loadingMessages[loadingMessageIndex % loadingMessages.length].replaceAll("%NAME%", petName || t("seasonalPolaroid.generation.mockOwner"));
  const composition = Boolean(archive) || (generationResult
    ? generationResult.generation.presentation === "composition-v1"
    : isEverydayPolaroidArtStyle(themeId) || Boolean(petId));
  const memoLines = generationResult?.memo?.lines ?? [];
  const hasTerminalError = Boolean(generationError && !generationStatus);
  const occasionId = generationResult?.generation.occasionId ?? "";
  const occasion = occasionId ? polaroidOccasionItem(occasionId) : undefined;
  const themeSummary = generationResult
    ? [
        polaroidThemeTitle(generationResult.themeId, lang),
        occasion ? (lang === "ko" ? occasion.titleKo : occasion.titleEn) : occasionId,
      ].filter(Boolean).join(" · ")
    : "";
  const createdAt = generationResult?.generation.generatedAt ?? null;
  const memorial = passed;
  const accentText = memorial ? "text-[#82738E]" : "text-[#526447]";
  const accentButton = memorial ? "bg-[#82738E] hover:bg-[#70617A]" : "bg-[#526447] hover:bg-[#43543A]";
  const savedSurface = memorial ? "bg-[#EBE4EF] text-[#53465D]" : "bg-[#E8EDDF] text-[#526447]";
  const warmSurface = "bg-[#F8F5EE] text-[#2F352D]";

  return (
    <main className={`relative flex min-h-[100svh] flex-col overflow-x-hidden ${warmSurface}`}>
      <PetThemeController petId={petId} lifeStatus={memorial ? "memorial" : "living"} />
      <header className="sticky top-0 z-20 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur sm:px-7">
        <button type="button" onClick={onStartOver} className={`inline-flex min-h-10 w-fit items-center rounded-md text-sm ${accentText} transition hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-4 ${bodyFont}`}>
          <LuChevronLeft aria-hidden="true" className="size-6" /><span className="sr-only">{t("seasonalPolaroid.flow.back")}</span>
        </button>
        <div className="min-w-0 text-center">
          {savedNotice ? <span role="status" className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${savedSurface}`}><LuCheck aria-hidden="true" className="size-3.5 shrink-0" /><span className="truncate">{t("seasonalPolaroid.generation.saved")}</span></span> : <span className="font-display-en text-[10px] uppercase tracking-[0.28em] text-[#77786F]">SoulTrace</span>}
        </div>
        <div className="justify-self-end"><LanguageToggle tone="paper" compact /></div>
      </header>

      <section className="mx-auto flex w-full max-w-md flex-1 flex-col items-center px-5 pb-28 pt-5" aria-busy={Boolean(generationStatus || imageLoading)}>
        {!composition && <p className={`font-display-en text-[10px] uppercase tracking-[0.28em] ${accentText}`}>{t("seasonalPolaroid.generation.eyebrow")}</p>}
        <h1 className={`mt-2 text-center text-xl font-semibold text-[#2F352D] ${bodyFont} ${generationResult && !generationStatus ? "" : "animate-fade-breathe"}`}>
          {generationResult && !generationStatus
            ? composition
              ? (lang === "ko" ? petName + "의 폴라로이드가 완성됐어요" : petName + "’s Polaroid is ready")
              : t("seasonalPolaroid.generation.readyTitle")
            : passed
              ? t("seasonalPolaroid.generation.developingTitle")
              : lang === "ko"
                ? t("seasonalPolaroid.generation.developingTitleLiving").replace("%NAME%가", withKoreanGa(petName || "아이"))
                : t("seasonalPolaroid.generation.developingTitleLiving").replace("%NAME%", petName || "Your pet")}
        </h1>

        {composition ? (
          <div className="my-auto w-full py-7">
            {archive ? archive.print : generationResult && imageUrl && !imageLoading ? (
              <CompositionPrint polaroidRef={polaroidRef} imageUrl={imageUrl} petName={petName}
                occasionId={generationResult.generation.occasionId} createdAt={generationResult.generation.generatedAt} lang={lang} />
            ) : <div aria-hidden="true" className="mx-auto max-w-[368px] rotate-1 border border-[#E5DFD3] bg-white p-4 pb-16 shadow-md">
              <div className={"aspect-[3/2] motion-safe:animate-pulse " + savedSurface} />
            </div>}
          </div>
        ) : <div className="mt-4 w-full max-w-[340px]">
          <PolaroidResultFrame
            polaroidRef={polaroidRef}
            lang={lang}
            t={t}
            themeId={themeId}
            imageUrl={imageUrl}
            memoLines={memoLines}
            showMemo={Boolean(generationResult && !imageLoading)}
            placeholder={!generationResult || imageLoading || !imageUrl}
            mockMode={mockMode}
            createdAt={createdAt}
          />
        </div>}

        {!composition && generationResult && !generationStatus ? <div className="mt-3 text-center">
          <p className={`text-base font-semibold ${bodyFont}`}>{petName}</p>
          {themeSummary ? <p className={`mt-0.5 text-xs ${accentText} ${bodyFont}`}>{themeSummary}</p> : null}
          {createdAt ? <p className="mt-0.5 font-display-en text-[10px] tracking-[0.12em] text-[#77786F]">{formatKeepsakeDate(createdAt, lang)}</p> : null}
        </div> : null}

        {generationStatus ? (
          <div className="mt-7 w-full max-w-[430px] text-center" role="status" aria-live="polite">
            <p key={loadingMessage} className={`animate-fade-breathe text-base leading-7 text-[#5c4636] ${bodyFont}`}>{loadingMessage}</p>
            <div className="mt-4 flex items-center justify-center gap-2" aria-label={t("seasonalPolaroid.generation.inProgress")}>
              {[0, 1, 2].map((dot) => <span key={dot} className="size-1.5 rounded-full bg-[#55603a] motion-safe:animate-pulse" style={{ animationDelay: `${dot * 180}ms` }} />)}
            </div>
            <p className={`mt-3 text-xs text-[#8F8578] ${bodyFont}`}>{generationStatus === "processing" ? t("seasonalPolaroid.generation.processing") : t("seasonalPolaroid.generation.queued")}</p>
          </div>
        ) : null}

        {generationError ? (
          <div className={`mt-5 w-full max-w-[520px] rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-center ${bodyFont}`} role="alert">
            <p className="text-sm leading-6 text-red-800">{generationError}</p>
            {hasTerminalError ? <button type="button" onClick={onRetry} className="mt-4 min-h-11 rounded-xl border border-red-300 px-5 py-2 text-sm text-red-800 transition hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-red-600">{t("seasonalPolaroid.generation.retry")}</button> : null}
          </div>
        ) : null}

        {generationResult && !generationStatus && !imageLoading && !generationError ? (
          <div className="mt-5 w-full max-w-[430px]">
            {saveError ? <p role="alert" className={`mb-4 rounded-xl border border-[#d8b4a0] bg-[#fff1ea] px-4 py-3 text-center text-sm leading-6 text-[#7a3e2b] ${bodyFont}`}>{saveError}</p> : null}

            <div className={`grid gap-2 ${composition ? "grid-cols-3" : "grid-cols-2"}`}>
              <button
                type="button"
                disabled={mockMode || isSaving || isDownloading || authStatus === "loading"}
                onClick={onDownload}
                className={`inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-1 py-2 text-xs font-medium text-[#2F352D] transition hover:bg-[#F3EFE6] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 ${bodyFont}`}
              >
                <LuDownload aria-hidden="true" className="size-4" />
                {isDownloading ? t("seasonalPolaroid.generation.downloading") : composition ? (lang === "ko" ? "다운로드" : "Download") : t("seasonalPolaroid.generation.download")}
              </button>
              {!composition && <button
                type="button"
                disabled={mockMode || isSaving || isDownloading || authStatus === "loading"}
                onClick={onSave}
                className={`min-h-11 rounded-xl border border-[#E5DFD3] bg-white px-3 py-2 text-xs font-medium text-[#2F352D] transition hover:bg-[#F3EFE6] disabled:cursor-not-allowed disabled:opacity-55 ${bodyFont}`}
              >
                {isSaving ? t("seasonalPolaroid.generation.saving") : t("seasonalPolaroid.generation.save")}
              </button>}
              <button
                type="button"
                disabled={mockMode || isSaving || isDownloading}
                onClick={onShare}
                className={`inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-1 py-2 text-xs font-medium text-[#2F352D] transition hover:bg-[#F3EFE6] disabled:cursor-not-allowed disabled:opacity-55 ${bodyFont}`}
              >
                <LuShare2 aria-hidden="true" className="size-4" />
                {t("seasonalPolaroid.flow.yearRound.share")}
              </button>
              <Link
                href={archive?.href ?? withBack(petId ? `/my-polaroids?petId=${encodeURIComponent(petId)}` : "/my-polaroids")}
                className={`inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-[#E5DFD3] bg-white px-1 py-2 text-xs font-medium text-[#2F352D] transition hover:bg-[#F3EFE6] focus-visible:outline-2 focus-visible:outline-offset-2 ${bodyFont}`}
              >
                <LuArchive aria-hidden="true" className="size-4" />
                {t("seasonalPolaroid.generation.viewArchive")}
              </Link>
            </div>
            <button
                type="button"
                disabled={!generationEnabled || mockMode || isSaving || isDownloading || authStatus === "loading"}
                onClick={onRegenerate}
                className={`mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold text-white transition focus-visible:outline-2 focus-visible:outline-offset-2 ${memorial ? "focus-visible:outline-[#82738E]" : "focus-visible:outline-[#526447]"} disabled:cursor-not-allowed disabled:opacity-55 ${accentButton} ${bodyFont}`}
              >
                <LuPlus aria-hidden="true" className="size-4" />
                {t("seasonalPolaroid.generation.createAnother")}
              </button>

          </div>
        ) : null}

        {mockMode ? <p className={`mt-5 rounded-full border border-[#d9c2b0] bg-[#f6ebe3] px-3 py-1 text-[11px] uppercase tracking-[0.16em] text-[#3e6274] ${bodyFont}`}>{t("seasonalPolaroid.generation.mockBadge")}</p> : null}
      </section>
      <StoryTabbar className={archive ? "!fixed inset-x-0 !border-[#E5DFD3] !bg-white" : ""} current={archive && memorial ? "journey" : memorial || archive ? "memories" : "create"} {...storyTabProps(petFirstCopy(lang), petId, true, lifeStatusFromPolaroidStatus(status))} />
    </main>
  );
}

function formatKeepsakeDate(value: string | null | undefined, lang: Locale): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return lang === "ko" ? `${year}.${month}.${day}` : `${year}.${month}.${day}`;
}

function KeepsakeCardDecor() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 420 630" fill="none" aria-hidden="true">
      {/* Birds — top right */}
      <g stroke="#b08968" strokeWidth="1.2" strokeLinecap="round" opacity="0.72">
        <path d="M318 48c6-4 12-4 18 0-6 2-12 2-18 0Z" />
        <path d="M348 38c5-3.5 10-3.5 15 0-5 1.8-10 1.8-15 0Z" />
      </g>
      {/* Floral — bottom left */}
      <g opacity="0.78">
        <path d="M38 560c8-18 22-28 38-30" stroke="#9fad7a" strokeWidth="1.3" strokeLinecap="round" />
        <path d="M48 548c10-8 18-6 24 2" stroke="#9fad7a" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="42" cy="558" r="7" fill="#f4f0ea" stroke="#c9b7a0" strokeWidth="1" />
        <circle cx="58" cy="546" r="5.5" fill="#f4f0ea" stroke="#c9b7a0" strokeWidth="1" />
        <circle cx="70" cy="560" r="4.5" fill="#f4f0ea" stroke="#c9b7a0" strokeWidth="1" />
        <circle cx="42" cy="558" r="1.6" fill="#b08968" />
        <circle cx="58" cy="546" r="1.3" fill="#b08968" />
        <circle cx="70" cy="560" r="1.1" fill="#b08968" />
      </g>
      {/* Shell + starfish — bottom right */}
      <g opacity="0.75" stroke="#b08968" strokeWidth="1.15" fill="none">
        <path d="M352 552c8 10 22 14 34 8 2 8-4 16-14 18-12 2-22-6-20-16Z" />
        <path d="M358 560c6 4 14 5 22 2" strokeLinecap="round" />
        <path d="M386 528l3.5 9 9.5 1.2-7.2 6.2 2.2 9.3-7.8-4.8-7.8 4.8 2.2-9.3-7.2-6.2 9.5-1.2Z" fill="#f7f1e7" />
      </g>
    </svg>
  );
}

function SoulTraceKeepsakeCard({
  polaroidRef,
  lang,
  t,
  themeId,
  imageUrl,
  imageAlt,
  memoLines,
  showMemo,
  placeholder,
  placeholderLabel,
  mockMode = false,
  createdAt = null,
}: {
  polaroidRef?: RefObject<HTMLDivElement | null>;
  lang: Locale;
  t: (path: string) => string;
  themeId: string;
  imageUrl: string | null;
  imageAlt?: string;
  memoLines: string[];
  showMemo: boolean;
  placeholder: boolean;
  placeholderLabel?: string;
  mockMode?: boolean;
  createdAt?: string | null;
}) {
  void themeId;
  const dateLabel = formatKeepsakeDate(createdAt, lang);
  const bodyFont = lang === "ko" ? "font-ko break-keep" : "font-display-en";
  return (
    <div
      ref={polaroidRef}
      className="relative mx-auto aspect-[2/3] w-full max-w-[420px] overflow-hidden rounded-[28px] bg-[linear-gradient(168deg,#fffef9_0%,#f8f1e6_46%,#f3ebe0_100%)]"
      data-polaroid-structure="trial"
      style={{
        boxShadow:
          "0 24px 48px -26px rgba(58,42,28,0.42), inset 0 0 0 1.5px rgba(176,137,104,0.55), inset 0 0 0 4px rgba(255,252,246,0.95), inset 0 0 0 5.5px rgba(176,137,104,0.38)",
      }}
    >
      <KeepsakeCardDecor />

      <div className="relative z-[1] flex h-full flex-col px-[1.15rem] pb-[1.15rem] pt-[1.05rem] sm:px-5 sm:pb-5 sm:pt-[1.15rem]">
        <div className="flex items-center gap-2.5 px-0.5 pb-3">
          {/* Plain img keeps PNG export stable inside the capture node. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/brand/eternal-beam-mark.png" alt="" className="h-7 w-auto shrink-0 object-contain opacity-90" />
          <div className="min-w-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/brand/soul-trace-logo-ink.png" alt="SOUL TRACE" className="h-3 w-auto max-w-[9.5rem] select-none object-contain object-left" />
            <p className="mt-1 font-display-en text-[9px] uppercase tracking-[0.28em] text-[#9a8068]">
              Polaroid Keepsake
            </p>
          </div>
        </div>

        {/* Open polaroid window — cream aperture, not a solid plate */}
        <div className="relative min-h-0 flex-[2] overflow-hidden rounded-[14px] border border-[#c4a484]/70 bg-[#f8f1ea]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] backdrop-blur-[1px]">
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl} alt={imageAlt || ""} className="aspect-[3/2] h-full w-full object-cover object-center" />
          ) : (
            <div className={`grid aspect-[3/2] place-items-center bg-[linear-gradient(180deg,rgba(255,253,248,0.2)_0%,rgba(247,240,228,0.35)_100%)] px-6 text-center text-sm leading-7 text-[#b08968] ${placeholder && !showMemo ? "animate-fade-breathe" : ""} ${bodyFont}`}>
              {placeholder ? (placeholderLabel || t("seasonalPolaroid.generation.developingPhoto")) : ""}
            </div>
          )}
        </div>

        <div className="mt-auto flex min-h-[5.5rem] flex-[1] flex-col justify-end pt-4">
          {showMemo && memoLines.length ? (
            <div className={`space-y-1 px-1 text-left text-[0.9rem] leading-6 text-[#5c4636] ${bodyFont}`}>
              {memoLines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          ) : placeholder ? (
            <p className={`px-1 text-left text-sm leading-6 text-[#9a8068] ${bodyFont}`}>
              {t("seasonalPolaroid.generation.developingPhoto")}
            </p>
          ) : (
            <div className="flex items-center gap-2 px-1">
              <span className="h-px w-8 bg-[#d9c2b0]" />
              <p className="font-display-en text-[10px] uppercase tracking-[0.34em] text-[#9a8068]">SoulTrace</p>
            </div>
          )}
          <div className="mt-3 flex items-end justify-between gap-3 px-1">
            {mockMode ? (
              <p className="font-display-en text-[10px] uppercase tracking-[0.2em] text-[#b08968]">SOUL TRACE · MOCK</p>
            ) : (
              <span />
            )}
            {dateLabel ? (
              <p className="font-display-en text-[10px] tracking-[0.08em] text-[#9a8068]">{dateLabel}</p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function PolaroidResultFrame({
  polaroidRef,
  lang,
  t,
  themeId,
  imageUrl,
  memoLines,
  showMemo,
  placeholder,
  mockMode,
  createdAt = null,
}: {
  polaroidRef: RefObject<HTMLDivElement | null>;
  lang: Locale;
  t: (path: string) => string;
  themeId: string;
  imageUrl: string | null;
  memoLines: string[];
  showMemo: boolean;
  placeholder: boolean;
  mockMode: boolean;
  createdAt?: string | null;
}) {
  if (isMemberPolaroidArtStyle(themeId) || isEverydayPolaroidArtStyle(themeId)) {
    return (
      <SoulTraceKeepsakeCard
        polaroidRef={polaroidRef}
        lang={lang}
        t={t}
        themeId={themeId}
        imageUrl={imageUrl}
        memoLines={memoLines}
        showMemo={showMemo}
        placeholder={placeholder}
        mockMode={mockMode}
        createdAt={createdAt}
      />
    );
  }

  return (
    <SeasonalPolaroidFrame
      polaroidRef={polaroidRef}
      lang={lang}
      t={t}
      themeId={themeId}
      imageUrl={imageUrl}
      memoLines={memoLines}
      showMemo={showMemo}
      placeholder={placeholder}
      badge={mockMode ? "SOUL TRACE · MOCK" : null}
    />
  );
}
