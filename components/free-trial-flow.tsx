"use client";

import { makeFramedPolaroid } from "@/lib/free-trial-print";

import { LanguageToggle } from "@/components/language-toggle";
import { SoulTraceLogo } from "@/components/storybook/soul-trace-logo";
import { trialPlateSrc, type TrialThemeId } from "@/components/trial-theme-scene";
import { useLocale } from "@/components/locale-provider";
import { fetchOrNull, jsonOrNull } from "@/lib/network-failure";
import type { FreeStyle } from "@/lib/pet-free-trial";
import { POLAROID_ASPECT_RATIOS, type CompositionMode, type PolaroidAspectRatio, type PolaroidComposition } from "@/lib/polaroid-composition";
import { useSearchParams } from "next/navigation";
import { changeResultUrl, ResultRecovery, newResultKey } from "./polaroid-result-navigation";
import { loadTrialResult, saveTrialResult, loadFreeTrialHandoff, saveFreeTrialHandoff } from "@/lib/free-trial-handoff-client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";

const GUEST_SCENES: Array<{
  id: string;
  themeId: TrialThemeId;
  ko: string;
  en: string;
}> = [
  { id: "spring-picnic", themeId: "spring-picnic", ko: "봄 피크닉", en: "Spring Picnic" },
  { id: "summer-park", themeId: "summer-park", ko: "여름 공원", en: "Summer Park" },
  { id: "autumn-walk", themeId: "autumn-walk", ko: "가을 산책", en: "Autumn Walk" },
  { id: "sunny-window", themeId: "sunny-window", ko: "햇살 창가", en: "Sunny Window" },
];

const GUEST_STYLES: Array<{
  id: FreeStyle;
  ko: string;
  en: string;
  image: string;
}> = [
  { id: "crayon-diary", ko: "파스텔", en: "Pastel", image: "/images/polaroid/style-pastel-vintage.jpg" },
  { id: "gouache-story", ko: "과슈", en: "Gouache", image: "/images/polaroid/style-gouache.jpg" },
  { id: "felt-doll", ko: "펠트", en: "Felt", image: "/images/polaroid/style-felt.jpg" },
];

const PHOTO_OK = /^image\/(jpeg|png|webp)$/i;
function photoAllowed(file: File) {
  return PHOTO_OK.test(file.type) || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name));
}

function createIdempotencyKey() {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}


function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SceneFrame({ plate, alt, aspectRatio, contain = false }: { plate: string | null; alt: string; aspectRatio: PolaroidAspectRatio; contain?: boolean }) {
  const cssAspect = aspectRatio === "3:4" ? "3 / 4" : aspectRatio === "4:5" ? "4 / 5" : "1 / 1";
  return (
    <div className="relative w-full overflow-hidden bg-[#f6efe6]" style={{ aspectRatio: cssAspect }}>
      {plate ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={plate} alt={alt} className={`h-full w-full ${contain ? "object-contain" : "object-cover"}`} />
      ) : (
        <div className="grid h-full place-items-center px-4 text-center text-sm text-[#a08b7c]">{alt}</div>
      )}
    </div>
  );
}

export function FreeTrialFlow() {
  const { lang } = useLocale();
  const copyLang = lang === "en" ? "en" : "ko";
  const key = useRef("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [style, setStyle] = useState<FreeStyle>("crayon-diary");
  const [occasion, setOccasion] = useState<TrialThemeId>("spring-picnic");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [result, setResult] = useState<FreeStyle | null>(null);
  const [completed, setCompleted] = useState<{ petName: string; theme: TrialThemeId; style: FreeStyle; aspectRatio: PolaroidAspectRatio; year: number } | null>(null);
  const [artwork, setArtwork] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [flowStep, setFlowStep] = useState<1 | 2>(1);
  const search = useSearchParams();
  const resultKey = search.get("result");
  const resume = search.get("resume") === "1";
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [showHandoff, setShowHandoff] = useState(false);
  const showResultScreen = resultKey !== null || (resume && showHandoff);
  const requestedKey = resultKey !== null ? "result:" + resultKey : resume ? "handoff" : null;
  const missing = requestedKey !== null && failedKey === requestedKey;
  const [resultNotice, setResultNotice] = useState<string | null>(null);
  const [lifeStatus, setLifeStatus] = useState<"living" | "memorial">("living");
  const [resultId, setResultId] = useState<string | null>(null);
  const [trialPetId, setTrialPetId] = useState<string | null>(null);
  const [handoffPending, setHandoffPending] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<PolaroidAspectRatio>("3:4");
  const [compositionMode, setCompositionMode] = useState<CompositionMode>("automatic");
  const [compositionX, setCompositionX] = useState(0.5);
  const [compositionY, setCompositionY] = useState(0.72);
  const [compositionScale, setCompositionScale] = useState(1);
  const scene = GUEST_SCENES.find((item) => item.themeId === occasion);
  const occasionLabel = scene?.[copyLang] ?? "";
  const lifeStatusLabel = lifeStatus === "living"
    ? (copyLang === "ko" ? "곁에 있어요" : "By my side")
    : (copyLang === "ko" ? "별이 되었어요" : "Remembering them");
  const plate = trialPlateSrc(style, occasion);
  const shown = artwork ?? plate;
  const step = flowStep === 1 ? 1 : result ? 3 : 2;
  const steps = copyLang === "ko"
    ? ["사진 업로드", "화풍 선택", "완성"]
    : ["Upload", "Style", "Done"];

  const alreadyLoaded = resultKey !== null && loadedKey === resultKey && Boolean(artwork);
  useEffect(() => {
    if (!requestedKey || alreadyLoaded) return;
    let cancelled = false;
    void (resultKey === null ? loadFreeTrialHandoff() : loadTrialResult(resultKey)).then((snapshot) => {
      if (cancelled) return;
      if (!snapshot || (resultKey !== null && !snapshot.artwork)) {
        setFailedKey(requestedKey);
        return;
      }
      setFailedKey(null);
      setLoadedKey(resultKey);
      const restored = new File([snapshot.file], snapshot.fileName, { type: snapshot.fileType });
      setName(snapshot.name);
      setLifeStatus(snapshot.lifeStatus);
      setFile(restored);
      setPreview(URL.createObjectURL(restored));
      setStyle(snapshot.style);
      setOccasion(snapshot.theme);
      setAspectRatio(snapshot.aspectRatio);
      setCompositionMode(snapshot.composition.mode);
      setCompositionX(snapshot.composition.x);
      setCompositionY(snapshot.composition.y);
      setCompositionScale(snapshot.composition.scale);
      setArtwork(snapshot.artwork);
      setResult(snapshot.artwork ? snapshot.style : null);
      setResultId(snapshot.resultId);
      setTrialPetId(snapshot.trialPetId);
      setCompleted(snapshot.artwork ? { petName: snapshot.name, theme: snapshot.theme, style: snapshot.style, aspectRatio: snapshot.aspectRatio, year: snapshot.year } : null);
      setShowHandoff(resultKey === null && Boolean(snapshot.artwork));
      setFlowStep(snapshot.artwork ? 2 : 1);
      setResultNotice(copyLang === "ko" ? "저장된 결과를 다시 불러왔어요." : "Your Polaroid was restored from this browser.");
    }).catch(() => { if (!cancelled) setFailedKey(requestedKey); });
    return () => { cancelled = true; };
  }, [copyLang, alreadyLoaded, resultKey, requestedKey]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choosePhoto(next: File | null) {
    if (preview) URL.revokeObjectURL(preview);
    if (!next) {
      setFile(null);
      setPreview(null);
      return;
    }
    if (!photoAllowed(next) || next.size < 1 || next.size > 10 * 1024 * 1024) {
      setFile(null);
      setPreview(null);
      setError(copyLang === "ko" ? "JPG, PNG, WEBP 사진만 올릴 수 있어요. 최대 10MB." : "Use a JPG, PNG, or WEBP photo under 10MB.");
      return;
    }
    setError(null);
    setFile(next);
    setPreview(URL.createObjectURL(next));
    setArtwork(null);
    setResult(null);
    setCompleted(null);
    key.current = "";
  }

  async function openPremiumNotice(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    try {
      if (file) {
        await saveFreeTrialHandoff({
          name,
          lifeStatus,
          file,
          fileName: file.name,
          fileType: file.type,
          style: result ?? style,
          theme: completed?.theme ?? occasion,
          aspectRatio: completed?.aspectRatio ?? aspectRatio,
          composition: { mode: compositionMode, aspectRatio, x: compositionX, y: compositionY, scale: compositionScale },
          artwork,
          resultId,
          trialPetId,
          year: completed?.year ?? new Date().getFullYear(),
        });
      }
      window.location.assign("/premium?back=%2Ftry");
    } catch {
      setResultNotice(copyLang === "ko" ? "작업을 이 브라우저에 보관하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요." : "This browser could not preserve the creation. Check available storage and try again.");
    }
  }

  function continueToStyles() {
    if (!file || !photoAllowed(file) || file.size < 1 || file.size > 10 * 1024 * 1024) {
      setError(copyLang === "ko" ? "사진을 먼저 골라주세요." : "Choose a valid photo to continue.");
      return;
    }
    const normalizedName = name.trim().replace(/\s+/g, " ");
    if (!normalizedName) {
      setError(copyLang === "ko" ? "이름을 입력해주세요." : "Enter your pet’s name to continue.");
      return;
    }
    if (normalizedName.length > 40) {
      setError(copyLang === "ko" ? "이름은 40자 이내로 입력해주세요." : "Use a name with 40 characters or fewer.");
      return;
    }
    setName(normalizedName);
    setError(null);
    setFlowStep(2);
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!file || pending) return;
    setPending(true);
    setError(null);
    const body = new FormData();
    body.set("petName", name);
    body.set("lifeStatus", lifeStatus);
    body.set("style", style);
    if (!key.current) key.current = createIdempotencyKey();
    body.set("idempotencyKey", key.current);
    body.set("occasionId", occasion);
    body.set("aspectRatio", aspectRatio);
    body.set("compositionMode", compositionMode);
    body.set("compositionX", String(compositionX));
    body.set("compositionY", String(compositionY));
    body.set("compositionScale", String(compositionScale));
    body.set("photo", file);
    // The idempotency key is deliberately NOT reset here. After a dropped
    // connection the server may already have generated this polaroid, so a
    // manual retry reuses the same key and is de-duplicated server side.
    const response = await fetchOrNull("/api/try/polaroid", { method: "POST", body });
    const payload = await jsonOrNull<{ error?: string; style?: FreeStyle; image?: string; resultId?: string; petId?: string }>(response);
    if (!response?.ok || !payload?.image) setPending(false);
    if (!response) {
      setError(copyLang === "ko"
        ? "연결이 끊겨 완료를 확인하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요."
        : "The connection dropped, so this could not be confirmed. Check your connection and try again.");
      return;
    }
    if (!response.ok || !payload?.image) {
      setError(payload?.error === "rate_limited"
        ? (copyLang === "ko" ? "한 시간 동안 만들 수 있는 무료 체험 횟수(10회)에 도달했어요. 잠시 후 다시 시도해 주세요." : "You’ve reached the limit of 10 Free Trial attempts per hour. Please try again later.")
        : payload?.error === "guest_start_limited"
          ? (copyLang === "ko" ? "새 무료 체험 시작 횟수에 도달했어요. 한 시간 후 다시 시도해 주세요." : "You’ve reached the hourly limit for starting new guest trials. Please try again in an hour.")
        : payload?.error === "exhausted"
        ? (copyLang === "ko" ? "이 아이의 무료 폴라로이드를 이미 사용했어요." : "This pet already used the free polaroid.")
        : copyLang === "ko" ? "지금 만들지 못했어요. 잠시 후 다시 시도해 주세요." : "This could not be made just now. Try again in a moment.");
      return;
    }
    const image = "data:image/jpeg;base64," + payload.image;
    const routeKey = newResultKey();
    const year = new Date().getFullYear();
    setResultNotice(null);
    try {
      await saveTrialResult(routeKey, {
        name, lifeStatus, file, fileName: file.name, fileType: file.type,
        style: payload.style ?? style, theme: occasion, aspectRatio, year,
        composition: { mode: compositionMode, aspectRatio, x: compositionX, y: compositionY, scale: compositionScale },
        artwork: image, resultId: payload.resultId ?? null, trialPetId: payload.petId ?? null,
      });
    } catch {
      setResultNotice(copyLang === "ko" ? "새로고침 전에 결과를 기기에 저장해 주세요." : "Download this result before refreshing. Browser storage is unavailable.");
    }
    setPending(false);
    setLoadedKey(routeKey);
    changeResultUrl(routeKey);
    setArtwork(image);
    setResult(payload.style ?? style);
    setResultId(typeof payload.resultId === "string" ? payload.resultId : null);
    setTrialPetId(typeof payload.petId === "string" ? payload.petId : null);
    setCompleted({ petName: name, theme: occasion, style: payload.style ?? style, aspectRatio, year });
  }

  async function continueToAccount() {
    if (!file || !artwork || !completed || handoffPending) return;
    setHandoffPending(true);
    const composition: PolaroidComposition = {
      mode: compositionMode,
      aspectRatio,
      x: compositionX,
      y: compositionY,
      scale: compositionScale,
    };
    try {
      await saveFreeTrialHandoff({
        name,
        lifeStatus,
        file,
        fileName: file.name,
        fileType: file.type,
        style: result ?? style,
        theme: completed.theme,
        aspectRatio: completed.aspectRatio,
        composition,
        artwork,
        resultId,
        trialPetId,
        historyKey: loadedKey,
        year: completed.year,
      });
      window.location.assign("/try/save");
    } catch {
      setHandoffPending(false);
      setResultNotice(copyLang === "ko"
        ? "결과를 이 브라우저에 안전하게 보관하지 못했어요. 저장 공간을 확인한 뒤 다시 시도해 주세요."
        : "Your result could not be backed up in this browser. Check its available storage and try again.");
    }
  }

  const resultScene = GUEST_SCENES.find((item) => item.themeId === (completed?.theme ?? occasion));

  async function exportResult() {
    if (!artwork || !resultScene) return null;
    return makeFramedPolaroid({ imageUrl: artwork, petName: completed?.petName ?? name, sceneName: resultScene[copyLang], year: completed?.year ?? new Date().getFullYear(), locale: copyLang });
  }

  async function saveResult() {
    try {
      const blob = await exportResult();
      if (blob) downloadBlob(blob, "soultrace-polaroid.jpg");
      setResultNotice(copyLang === "ko" ? "폴라로이드를 기기에 저장했어요." : "Polaroid downloaded to your device.");
    } catch {
      setResultNotice(copyLang === "ko" ? "저장할 수 없어요. 다시 시도해 주세요." : "Could not save the Polaroid. Please try again.");
    }
  }

  async function shareResult() {
    try {
      const blob = await exportResult();
      if (!blob) return;
      const file = new File([blob], "soultrace-polaroid.jpg", { type: "image/jpeg" });
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ files: [file], title: `${name}, ${resultScene?.[copyLang] ?? "Soul Trace"}` });
        setResultNotice(copyLang === "ko" ? "공유 메뉴를 열었어요." : "Opened the share menu.");
        return;
      }
      downloadBlob(blob, "soultrace-polaroid.jpg");
      setResultNotice(copyLang === "ko" ? "이 기기에서는 파일 공유를 지원하지 않아 다운로드했어요." : "File sharing is not available here, so the Polaroid was downloaded.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      try {
        const blob = await exportResult();
        if (blob) downloadBlob(blob, "soultrace-polaroid.jpg");
        setResultNotice(copyLang === "ko" ? "공유할 수 없어 다운로드했어요." : "Sharing failed, so the Polaroid was downloaded.");
      } catch {
        setResultNotice(copyLang === "ko" ? "공유할 수 없어요. 다시 시도해 주세요." : "Could not share the Polaroid. Please try again.");
      }
    }
  }

  if (missing || (resultKey !== null && !alreadyLoaded)) {
    return <ResultRecovery lang={copyLang} failed={missing} trial />;
  }

  return (
    <main className={`min-h-[100svh] overflow-x-clip bg-[#F8F5EE] text-[#2F352D] ${lang === "ko" ? "break-keep" : ""}`} style={{ fontFamily: "var(--font-noto-sans-kr), sans-serif" }}>
      {!showResultScreen && flowStep === 1 ? (
        <header className="mx-auto flex w-full max-w-md flex-wrap items-center gap-3 px-5 py-4 sm:px-6">
          <Link href="/" className="shrink-0" aria-label="SoulTrace">
            <SoulTraceLogo className="h-4 w-auto sm:h-5" />
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <LanguageToggle tone="paper" compact />
            <ol aria-label={copyLang === "ko" ? "3단계 중 현재 단계" : "Current step of 3"} className="flex items-center gap-1.5">
              {steps.map((label, index) => {
                const active = index + 1 === step;
                return (
                  <li key={label}>
                    <span className={`block rounded-full transition-all ${active ? "h-1.5 w-4 bg-[#2F352D]" : "h-1.5 w-1.5 bg-[#C6D0B8]"}`} aria-current={active ? "step" : undefined}>
                      <span className="sr-only">{label}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </header>
      ) : showResultScreen && artwork && result && completed ? (
        <header className="mx-auto flex w-full max-w-md items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <button type="button" onClick={() => { if (resultKey !== null) changeResultUrl(null); setShowHandoff(false); setFlowStep(2); }} aria-label={copyLang === "ko" ? "장면 선택으로 돌아가기" : "Back to scene selection"} className="grid h-10 w-10 place-items-center rounded-full text-[#2F352D] hover:bg-[#E9E3D7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" aria-hidden="true"><path d="m14.5 5-7 7 7 7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <ol aria-label={copyLang === "ko" ? "3단계 중 3단계" : "Step 3 of 3"} className="flex items-center gap-1.5">
            <li><span className="block h-1.5 w-1.5 rounded-full bg-[#C6D0B8]" /></li>
            <li><span className="block h-1.5 w-1.5 rounded-full bg-[#C6D0B8]" /></li>
            <li><span className="block h-1.5 w-4 rounded-full bg-[#2F352D]" aria-current="step" /></li>
          </ol>
        </header>
      ) : (
        <header className="mx-auto flex w-full max-w-md items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={() => setFlowStep(1)}
            aria-label={copyLang === "ko" ? "이전 단계로" : "Back to photo and name"}
            className="grid h-10 w-10 place-items-center rounded-full text-[#2F352D] hover:bg-[#E9E3D7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" aria-hidden="true">
              <path d="m14.5 5-7 7 7 7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <div className="flex items-center gap-3">
            <LanguageToggle tone="paper" compact />
            <ol aria-label={copyLang === "ko" ? "3단계 중 2단계" : "Step 2 of 3"} className="flex items-center gap-1.5">
              {steps.map((label, index) => {
                const active = index + 1 === step;
                return (
                  <li key={label}>
                    <span className={`block rounded-full transition-all ${active ? "h-1.5 w-4 bg-[#2F352D]" : "h-1.5 w-1.5 bg-[#C6D0B8]"}`} aria-current={active ? "step" : undefined}>
                      <span className="sr-only">{label}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </header>
      )}

      {showResultScreen && artwork && result && completed ? (
        <section className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-md flex-col justify-between gap-6 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          <h1 className="text-balance text-[26px] font-semibold leading-[1.32] tracking-[-0.025em]">
            {copyLang === "ko" ? <>{completed.petName}의 첫 폴라로이드가<br />나왔어요</> : <>{completed.petName}’s first Polaroid<br />is ready</>}
          </h1>
          <div className="flex justify-center py-1">
            <figure className="w-64 rotate-[-1deg] rounded-sm border border-[#E5DFD3] bg-[#fffefa] p-3 pb-4 shadow-md">
              <div className="w-full overflow-hidden bg-[#F3EFE6]" style={{ aspectRatio: completed.aspectRatio === "3:4" ? "3 / 4" : completed.aspectRatio === "4:5" ? "4 / 5" : "1 / 1" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={artwork} alt={`${completed.petName}, ${resultScene?.[copyLang] ?? occasionLabel}`} className="h-full w-full object-cover" />
              </div>
              <figcaption className="flex flex-col items-center gap-0.5 pt-3 text-center">
                <span className="max-w-full truncate text-base font-semibold text-[#2F352D]">{completed.petName}, {resultScene?.[copyLang] ?? occasionLabel}</span>
                <span className="text-[11px] tracking-wider text-[#77786F]">{copyLang === "ko" ? `소울 트레이스 · ${completed.year}` : `SOUL TRACE · ${completed.year}`}</span>
              </figcaption>
            </figure>
          </div>
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={() => void saveResult()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#E5DFD3] bg-white px-3 text-sm font-medium hover:bg-[#F3EFE6]">
                <span aria-hidden="true">↓</span>{copyLang === "ko" ? "저장" : "Save"}
              </button>
              <button type="button" onClick={() => void shareResult()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#E5DFD3] bg-white px-3 text-sm font-medium hover:bg-[#F3EFE6]">
                <span aria-hidden="true">↗</span>{copyLang === "ko" ? "공유" : "Share"}
              </button>
            </div>
            {resultNotice ? <p role="status" className="text-center text-xs text-[#526447]">{resultNotice}</p> : null}
            <button type="button" onClick={() => void continueToAccount()} disabled={handoffPending} className="flex min-h-12 flex-col items-center justify-center rounded-full bg-[#526447] px-4 py-2 text-center text-white hover:bg-[#43543A] disabled:opacity-60">
              <span className="text-sm font-semibold">{copyLang === "ko" ? "Soul Trace 계정 만들기" : "Create a Soul Trace account"}</span>
              <span className="text-xs text-white/80">{copyLang === "ko" ? "다른 추억을 이어가 보세요" : "Continue exploring Soul Trace"}</span>
            </button>
            <div className="rounded-lg bg-[#F3EFE6] px-4 py-3 text-center">
              <p className="text-xs leading-relaxed text-[#5E6058]">
                {copyLang === "ko" ? "다른 장면도 만들고 싶으신가요? 반려동물 한 마리당 무료 폴라로이드는 한 번 제공돼요." : "Want another scene? The free Polaroid is limited to one per pet."}
              </p>
              <button type="button" onClick={() => setResultNotice(copyLang === "ko" ? "무료 폴라로이드는 이미 사용했어요. 계정을 만들고 Soul Trace의 다른 기능을 살펴보세요." : "This pet’s free Polaroid has been used. Create an account to explore other Soul Trace features.")} className="mt-2 min-h-10 px-2 text-xs font-medium text-[#526447] underline underline-offset-2">
                {copyLang === "ko" ? "다른 장소로 다시 만들기" : "Create again with a different scene"}
              </button>
            </div>
          </div>
        </section>
      ) : flowStep === 1 ? (
        <section className="mx-auto flex min-h-[calc(100svh-4rem)] w-full max-w-md flex-col justify-between gap-6 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h1 className="text-balance text-[26px] font-semibold leading-[1.32] tracking-[-0.025em] sm:text-[28px]">
                {copyLang === "ko" ? <>우리 아이 사진을<br />올려주세요</> : <>Upload a photo<br />of your pet</>}
              </h1>
              <p className="text-sm leading-[1.65] text-[#5E6058]">
                {copyLang === "ko" ? "얼굴이 잘 보이는 사진 한 장이면 충분해요." : "One photo with a clear view of their face is enough."}
              </p>
            </div>

            <label htmlFor="trial-step-photo" className="flex h-56 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border border-[#E5DFD3] bg-[#F3EFE6] text-center transition-colors hover:bg-[#E9E3D7]">
              <input
                ref={fileRef}
                id="trial-step-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                required
                className="sr-only"
                onChange={(event) => {
                  const next = event.target.files?.[0];
                  if (next) choosePhoto(next);
                  event.target.value = "";
                }}
              />
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#E5DFD3] text-[#5E6058]" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none">
                  <path d="M4 7.5h3l1.4-2h7.2l1.4 2h3v11H4v-11Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                  <circle cx="12" cy="13" r="3.4" stroke="currentColor" strokeWidth="1.6" />
                </svg>
              </span>
              <span className="text-base font-semibold">{file ? (copyLang === "ko" ? "사진 바꾸기" : "Change photo") : (copyLang === "ko" ? "사진 고르기" : "Choose a photo")}</span>
              <span className="max-w-[90%] truncate px-3 font-mono text-xs text-[#5E6058]">
                {file ? file.name : "JPG · PNG · WEBP · 10MB"}
              </span>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[#5E6058]">{copyLang === "ko" ? "이름" : "Name"}</span>
              <input
                id="trial-pet-name"
                type="text"
                inputMode="text"
                autoComplete="off"
                required
                maxLength={40}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                  if (result) {
                    setArtwork(null);
                    setResult(null);
                    key.current = "";
                  }
                }}
                placeholder={copyLang === "ko" ? "예: 고야" : "e.g. Goya"}
                className="min-h-11 w-full rounded-xl border border-[#E5DFD3] bg-white px-4 py-3 text-sm text-[#2F352D] outline-none placeholder:text-[#77786F] focus-visible:border-[#526447]"
              />
            </label>

            <fieldset>
              <legend className="mb-2 text-xs font-medium text-[#5E6058]">{copyLang === "ko" ? "지금 이 아이는" : "Your pet is"}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["living", "memorial"] as const).map((status) => {
                  const selected = lifeStatus === status;
                  const label = status === "living"
                    ? (copyLang === "ko" ? "곁에 있어요" : "By my side")
                    : (copyLang === "ko" ? "별이 되었어요" : "Remembering them");
                  return (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setLifeStatus(status)}
                      className={`min-h-11 rounded-xl px-2.5 py-2.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] ${selected ? "border-2 border-[#526447] bg-white text-[#2F352D]" : "border border-[#E5DFD3] bg-[#F3EFE6] text-[#5E6058] hover:bg-[#E9E3D7]"}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            {error ? <p role="alert" className="text-sm text-[#a14b4b]">{error}</p> : null}
          </div>

          <button type="button" onClick={continueToStyles} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#43543A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]">
            {copyLang === "ko" ? "다음" : "Continue"}
          </button>
        </section>
      ) : (
        <form onSubmit={create} className="mx-auto flex w-full max-w-md flex-col gap-4 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="text-balance text-[26px] font-semibold leading-[1.32] tracking-[-0.025em]">
                {copyLang === "ko" ? <>{name}를 어디에<br />데려갈까요?</> : <>Where should we<br />take {name}?</>}
              </h1>
            </div>

            <figure className="flex flex-col gap-2 rounded-[20px] border border-[#E5DFD3] bg-white p-2.5 shadow-sm">
              <div className="relative overflow-hidden rounded-xl">
                <SceneFrame plate={shown} alt={`${occasionLabel} · ${GUEST_STYLES.find((item) => item.id === style)?.[copyLang] ?? ""}`} aspectRatio={aspectRatio} contain={Boolean(artwork)} />
                {!artwork && !pending && !result && compositionMode === "manual" && preview ? (
                  <div
                    aria-label={copyLang === "ko" ? "반려동물 배치 가이드. 드래그하여 위치를 조정하세요." : "Pet placement guide. Drag to adjust position."}
                    onPointerDown={(event) => {
                      event.currentTarget.setPointerCapture(event.pointerId);
                      const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
                      if (!bounds) return;
                      setCompositionX(Math.min(1 - 0.18 * compositionScale, Math.max(0.18 * compositionScale, (event.clientX - bounds.left) / bounds.width)));
                      setCompositionY(Math.min(0.94, Math.max(0.52 * compositionScale, (event.clientY - bounds.top) / bounds.height + 0.12)));
                      key.current = "";
                    }}
                    onPointerMove={(event) => {
                      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                      const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
                      if (!bounds) return;
                      setCompositionX(Math.min(1 - 0.18 * compositionScale, Math.max(0.18 * compositionScale, (event.clientX - bounds.left) / bounds.width)));
                      setCompositionY(Math.min(0.94, Math.max(0.52 * compositionScale, (event.clientY - bounds.top) / bounds.height + 0.12)));
                      key.current = "";
                    }}
                    className="absolute z-10 -translate-x-1/2 -translate-y-full touch-none cursor-move rounded-lg border-2 border-dashed border-white bg-white/20 p-1 shadow-[0_0_0_1px_rgba(47,53,45,0.55)]"
                    style={{ left: `${compositionX * 100}%`, top: `${compositionY * 100}%`, width: `${34 * compositionScale}%`, height: `${48 * compositionScale}%` }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={preview} alt="" draggable={false} className="h-full w-full select-none object-contain drop-shadow-md" />
                  </div>
                ) : null}
                {!artwork && preview ? (
                  <div aria-label={`${name} · ${lifeStatusLabel}`} className="absolute bottom-2.5 left-2.5 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-full border border-[#E5DFD3] bg-white/95 py-1 pl-1 pr-2.5 shadow-sm">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={preview} alt="" className="h-6 w-6 shrink-0 rounded-full object-cover" />
                    <span className="truncate text-xs font-medium">
                      {copyLang === "ko" ? `${name}가 이 장면에 함께해요` : `${name} will join this scene`}
                    </span>
                  </div>
                ) : null}
                {pending ? (
                  <div role="status" aria-live="polite" className="absolute inset-0 grid place-items-center gap-2 bg-[#F8F5EE]/90 px-5 text-center text-sm text-[#5E6058]">
                    <span className="h-8 w-8 animate-spin rounded-full border-2 border-[#C6D0B8] border-t-[#526447]" aria-hidden="true" />
                    <span>{copyLang === "ko" ? `${name}의 ${occasionLabel} 폴라로이드를 그리고 있어요` : `Creating ${name}’s ${occasionLabel} Polaroid`}</span>
                    <span className="text-xs">{copyLang === "ko" ? "사진, 장소, 그림체 선택은 그대로 유지됩니다." : "Your photo, scene, and style selections are kept."}</span>
                  </div>
                ) : null}
              </div>
              <figcaption className="pb-0.5 text-center text-xs text-[#5E6058]">
                {occasionLabel} · {GUEST_STYLES.find((item) => item.id === style)?.[copyLang]}
              </figcaption>
            </figure>

            <section aria-labelledby="trial-scene-title" className="flex flex-col gap-2">
              <h2 id="trial-scene-title" className="text-xs font-medium text-[#5E6058]">{copyLang === "ko" ? "장소" : "Scene"}</h2>
              <div className="grid grid-cols-4 gap-2">
                {GUEST_SCENES.map((item) => {
                  const selected = item.themeId === occasion;
                  const itemLabel = item[copyLang];
                  const thumbnail = trialPlateSrc(style, item.themeId);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={Boolean(result)}
                      aria-pressed={selected}
                      onClick={() => {
                        setOccasion(item.themeId);
                        setArtwork(null);
                        setResult(null);
                        key.current = "";
                      }}
                      className="flex min-w-0 flex-col items-center gap-1 rounded-lg text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className={`relative grid aspect-square w-full place-items-center overflow-hidden rounded-lg border bg-[#F3EFE6] ${selected ? "border-2 border-[#526447]" : "border-[#E5DFD3]"}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={thumbnail!} alt="" className="h-full w-full object-cover" />
                      </span>
                      <span className={`w-full text-[11px] leading-tight ${selected ? "font-medium text-[#2F352D]" : "text-[#5E6058]"}`}>{itemLabel}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section aria-labelledby="trial-style-title" className="flex flex-col gap-2">
              <h2 id="trial-style-title" className="text-xs font-medium text-[#5E6058]">{copyLang === "ko" ? "그림체" : "Illustration style"}</h2>
              <div className="grid grid-cols-3 gap-2">
                {GUEST_STYLES.map((item) => {
                  const selected = style === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={Boolean(result)}
                      aria-pressed={selected}
                      onClick={() => {
                        setStyle(item.id);
                        setArtwork(null);
                        setResult(null);
                        key.current = "";
                      }}
                      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border bg-white px-2 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] disabled:cursor-not-allowed disabled:opacity-60 ${selected ? "border-2 border-[#526447] text-[#2F352D]" : "border-[#E5DFD3] text-[#5E6058] hover:bg-[#F3EFE6]"}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.image} alt="" className="h-5 w-5 shrink-0 rounded-full object-cover" />
                      <span>{item[copyLang]}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <details className="rounded-xl border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-2.5 text-xs text-[#5E6058]">
              <summary className="cursor-pointer list-none font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]">
                {copyLang === "ko" ? "구도 · 비율 조절 (선택)" : "Composition · ratio (optional)"}
                <span className="float-right text-[#77786F]">{aspectRatio} · {compositionMode === "automatic" ? (copyLang === "ko" ? "자동" : "Auto") : `${Math.round(compositionScale * 100)}%`}</span>
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                <fieldset>
                  <legend className="mb-2 font-medium">{copyLang === "ko" ? "화면 비율" : "Aspect ratio"}</legend>
                  <div className="grid grid-cols-3 gap-1.5">
                    {POLAROID_ASPECT_RATIOS.map((ratio) => (
                      <button key={ratio} type="button" disabled={pending || Boolean(result)} aria-pressed={aspectRatio === ratio} onClick={() => { setAspectRatio(ratio); setArtwork(null); setResult(null); key.current = ""; }} className={`min-h-10 rounded-lg border px-1 disabled:opacity-50 ${aspectRatio === ratio ? "border-2 border-[#526447] bg-white text-[#2F352D]" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`}>
                        {ratio}{ratio === "3:4" ? (copyLang === "ko" ? " 폴라로이드" : " Polaroid") : ratio === "1:1" ? (copyLang === "ko" ? " 정사각" : " Square") : (copyLang === "ko" ? " 세로" : " Portrait")}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div className="flex gap-2">
                  <button type="button" disabled={pending || Boolean(result)} aria-pressed={compositionMode === "automatic"} onClick={() => { setCompositionMode("automatic"); setArtwork(null); setResult(null); key.current = ""; }} className={`min-h-10 flex-1 rounded-lg border px-2 disabled:opacity-50 ${compositionMode === "automatic" ? "border-2 border-[#526447] bg-white" : "border-[#E5DFD3] bg-white"}`}>
                    {copyLang === "ko" ? "자동 배치" : "Automatic placement"}
                  </button>
                  <button type="button" disabled={pending || Boolean(result)} aria-pressed={compositionMode === "manual"} onClick={() => { setCompositionMode("manual"); setArtwork(null); setResult(null); key.current = ""; }} className={`min-h-10 flex-1 rounded-lg border px-2 disabled:opacity-50 ${compositionMode === "manual" ? "border-2 border-[#526447] bg-white" : "border-[#E5DFD3] bg-white"}`}>
                    {copyLang === "ko" ? "직접 조정" : "Adjust placement"}
                  </button>
                </div>
                {compositionMode === "manual" ? (
                  <>
                    <p className="leading-relaxed">{copyLang === "ko" ? "미리보기의 점선을 드래그하거나 슬라이더로 위치를 조정하세요. AI 결과는 배치와 조금 다를 수 있어요." : "Drag the dashed guide or use the sliders. The AI result may vary slightly from this placement."}</p>
                    <label className="flex items-center gap-2">
                      <span className="w-14 shrink-0">{copyLang === "ko" ? "가로 위치" : "Horizontal"}</span>
                      <input aria-label={copyLang === "ko" ? "가로 위치" : "Horizontal position"} disabled={pending || Boolean(result)} type="range" min={Math.ceil(18 * compositionScale)} max={100 - Math.ceil(18 * compositionScale)} value={Math.round(compositionX * 100)} onChange={(event) => { setCompositionX(Number(event.target.value) / 100); key.current = ""; }} className="w-full accent-[#526447]" />
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="w-14 shrink-0">{copyLang === "ko" ? "세로 위치" : "Vertical"}</span>
                      <input aria-label={copyLang === "ko" ? "세로 위치" : "Vertical position"} disabled={pending || Boolean(result)} type="range" min={Math.ceil(52 * compositionScale)} max="94" value={Math.round(compositionY * 100)} onChange={(event) => { setCompositionY(Number(event.target.value) / 100); key.current = ""; }} className="w-full accent-[#526447]" />
                    </label>
                    <label className="flex items-center gap-2">
                      <span className="w-14 shrink-0">{copyLang === "ko" ? "크기" : "Size"}</span>
                      <input aria-label={copyLang === "ko" ? "반려동물 크기" : "Pet size"} disabled={pending || Boolean(result)} type="range" min="80" max="140" value={Math.round(compositionScale * 100)} onChange={(event) => { const next = Number(event.target.value) / 100; setCompositionScale(next); setCompositionX((current) => Math.min(1 - 0.18 * next, Math.max(0.18 * next, current))); setCompositionY((current) => Math.min(0.94, Math.max(0.52 * next, current))); key.current = ""; }} className="w-full accent-[#526447]" />
                      <span className="w-10 text-right tabular-nums">{Math.round(compositionScale * 100)}%</span>
                    </label>
                  </>
                ) : <p className="leading-relaxed">{copyLang === "ko" ? "장소에 맞춰 자동으로 배치합니다. 화면 비율은 선택한 값으로 생성됩니다." : "Placement follows the selected scene preset. The chosen aspect ratio is used for generation."}</p>}
              </div>
            </details>

            {error === "이 아이의 무료 폴라로이드를 이미 사용했어요." ? (
              <Link href="/premium?back=%2Ftry" onClick={(event) => void openPremiumNotice(event)} className="rounded-full bg-[#526447] py-3.5 text-center text-sm font-semibold text-white">
                {copyLang === "ko" ? "추가 콘텐츠 보기" : "Explore more creations"}
              </Link>
            ) : null}
            {error ? <p role="alert" className="text-sm text-[#a14b4b]">{error}</p> : null}
            {artwork && !result ? (
              <a href={artwork} download="soultrace-polaroid.jpg" className="rounded-full border border-[#E5DFD3] bg-white py-3.5 text-center text-sm font-medium text-[#705A42]">
                {copyLang === "ko" ? "다운로드" : "Download"}
              </a>
            ) : null}
            {result ? (
              <button type="button" onClick={() => { if (loadedKey) changeResultUrl(loadedKey); else setShowHandoff(true); }} className="rounded-full bg-[#526447] py-3.5 text-center text-sm font-semibold text-white">
                {copyLang === "ko" ? "폴라로이드 결과 보기" : "View your Polaroid"}
              </button>
            ) : (
              <button type="submit" disabled={pending || !file} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#526447] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#43543A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] disabled:cursor-not-allowed disabled:opacity-60">
                <span aria-hidden="true">✦</span>
                {pending ? (copyLang === "ko" ? "만드는 중" : "Creating") : (copyLang === "ko" ? "무료로 만들기" : "Make it free")}
              </button>
            )}
            {!result ? (
              <p className="text-center text-xs leading-5 text-[#5E6058]">
                {copyLang === "ko" ? "가입 없이 결과를 먼저 볼 수 있어요 · 아이 한 마리당 무료 체험 1회" : "See your result before signing up · One free trial per pet"}
              </p>
            ) : null}
          </div>
        </form>
      )}
    </main>
  );
}
