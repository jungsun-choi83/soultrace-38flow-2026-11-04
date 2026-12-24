"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { polaroidHrefFromArchive } from "@/lib/memory-library";
import { myPolaroidImageUrl, type SavedSeasonalPolaroid } from "@/lib/my-polaroids-client";
import { polaroidOccasionItem, polaroidThemeTitle } from "@/lib/polaroid-theme-catalog";
import { exportSeasonalPolaroidPng } from "@/lib/seasonal-polaroid-export";
import { CompositionPrint } from "./composition-print";
import { useLocale } from "./locale-provider";
import { PolaroidGenerationExperience } from "./polaroid-entry";
import { TRIAL_THEMES } from "./trial-theme-scene";

export type FileAction = "download" | "share";

export async function sendArchiveFile(file: File, action: FileAction) {
  if (action === "share" && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      // Some browsers expire transient activation while preparing the print.
    }
  }
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function sceneTitle(item: SavedSeasonalPolaroid, lang: "ko" | "en") {
  const trial = item.source === "free-trial" && TRIAL_THEMES.find(theme => theme.id === item.occasionId);
  if (trial) return trial[lang];
  if (item.themeId === "halloween" && (!item.occasionId || item.occasionId === "halloween")) return lang === "ko" ? "할로윈" : "Halloween";
  const scene = item.occasionId && polaroidOccasionItem(item.occasionId);
  return scene ? (lang === "ko" ? scene.titleKo : scene.titleEn)
    : item.occasionId || polaroidThemeTitle(item.themeId, lang) || item.themeId;
}

type Props = {
  item: SavedSeasonalPolaroid;
  memorial: boolean;
  archiveHref: string;
  exportOnly?: { action: FileAction; done: (failed: boolean) => void };
};

// Uses only saved metadata and the authenticated image reader. No draft or
// generation session is mounted when opening a print from the archive.
export function SavedPolaroid({ item, memorial, archiveHref, exportOnly }: Props) {
  const { lang, t } = useLocale();
  const router = useRouter();
  const frame = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scene = sceneTitle(item, lang);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url: string | undefined;
    async function load() {
      const response = await fetch(myPolaroidImageUrl(item.resultId, item.source), { signal, cache: "no-store" });
      if (!response.ok) throw new Error("image_unavailable");
      const blob = await response.blob();
      if (signal.aborted) return;
      // Both private readers return the original illustration. Frame it only
      // once, on the same canvas used for the displayed and exported print.
      url = URL.createObjectURL(blob);
      setImageUrl(url);
    }
    void load().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, item.resultId, item.source]);

  const unavailable = failed || ready === false;
  const loaded = !!imageUrl && ready === true;
  async function deliver(action: FileAction) {
    setBusy(true);
    setExportError(false);
    try {
      const blob = frame.current && await exportSeasonalPolaroidPng(frame.current);
      if (!blob) throw new Error("export_failed");
      await sendArchiveFile(new File([blob], "soultrace-" + item.resultId + ".png",
        { type: blob.type }), action);
      exportOnly?.done(false);
    } catch {
      setExportError(true);
      exportOnly?.done(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!exportOnly || started.current || (!unavailable && !loaded)) return;
    started.current = true;
    if (unavailable) exportOnly.done(true);
    else void deliver(exportOnly.action);
  });

  const print = imageUrl && !unavailable ? (
    <CompositionPrint polaroidRef={frame} imageUrl={imageUrl} petName={item.petName}
      occasionId={item.occasionId} themeTitle={scene} createdAt={item.createdAt} lang={lang} onReady={setReady} />
  ) : null;
  if (exportOnly) return <div aria-hidden="true" className="fixed top-0 -left-[9999px] w-[340px]">{print}</div>;
  return <PolaroidGenerationExperience
    archive={{ href: archiveHref, print: print ?? (!unavailable && <p role="status" className="text-center">…</p>) }}
    lang={lang} t={path => t(path.replace("seasonalPolaroid.generation.", "seasonalPolaroid.flow.generation."))}
    petName={item.petName} petId={item.petId} themeId={item.themeId} status={memorial ? "passed" : "living"}
    generationStatus={null} generationResult={{ themeId: item.themeId, generation: {
      occasionId: item.occasionId, generatedAt: item.createdAt, presentation: item.presentation,
    } }}
    generationError={unavailable ? t("myPolaroids.imageUnavailable") : null}
    imageUrl={imageUrl} imageLoading={!loaded && !unavailable} mockMode={false}
    loadingMessageIndex={0} polaroidRef={frame} savedNotice={loaded && !unavailable}
    saveError={exportError ? t("myPolaroids.downloadError") : null} isSaving={false}
    isDownloading={busy} authStatus="authenticated" generationEnabled={!!item.petId}
    onDownload={() => void deliver("download")} onShare={() => void deliver("share")}
    onStartOver={() => router.replace(archiveHref)} onSave={() => router.replace(archiveHref)}
    onRetry={() => { setFailed(false); setReady(null); setImageUrl(null); setAttempt(n => n + 1); }}
    onRegenerate={() => { if (item.petId) router.push(polaroidHrefFromArchive(item.petId)); }}
  />;
}
