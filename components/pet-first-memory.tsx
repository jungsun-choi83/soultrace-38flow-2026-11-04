"use client";

import { useLocale } from "@/components/locale-provider";
import { storyTabProps } from "@/components/pet-first-home";
import { storyHomeHref } from "@/lib/story-tabs";
import { BackFromUrlLink, returnToEntryThenReplace } from "@/components/storybook/story-back";
import { StoryBrandHeader } from "@/components/storybook/story-chrome";
import { StoryScene } from "@/components/storybook/story-scene";
import { StoryState } from "@/components/storybook/story-state";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { BACK_PARAM, returnToScreenHref } from "@/lib/back-link";
import type { PetProfile } from "@/lib/pet-first-archive-data";
import { memoriesMonthHref, type MemoryLibraryItem } from "@/lib/memory-library";
import { petFirstCopy } from "@/lib/pet-first-archive";
import { fill, type PetFirstCopy } from "@/lib/storybook-copy";
import { captureVideoPoster } from "@/lib/video-poster-client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { settingsPagePath } from "@/lib/pet-family";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

type TimelineItem = MemoryLibraryItem;
type ComposeMode = "photo" | "video" | "story";

function withoutEmptyFiles(data: FormData) {
  const next = new FormData();
  for (const [key, value] of data.entries()) {
    if (value instanceof File && value.size === 0) continue;
    next.append(key, value);
  }
  return next;
}

/**
 * "Keep today's memory": the recording screen. Photo and video uploads, the camera,
 * written stories, notes, place and date are saved to the pet's existing memory
 * records; saving returns to the pet's unified Memories page, Cancel returns
 * without saving.
 */
export function PetFirstMemory({
  profile,
}: {
  profile: PetProfile;
  today?: string;
}) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const petId = profile.petId;
  const petName = profile.petName;
  const status = profile.lifeStatus;
  const [notice, setNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mode, setMode] = useState<ComposeMode>("photo");
  const [chosen, setChosen] = useState(0);
  const [camera, setCamera] = useState<"photo" | "video" | null>(null);
  const photoForm = useRef<HTMLFormElement>(null);
  const videoForm = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const memorial = status === "memorial";
  const letterHref = `/life-archive?pet=${petId}`;
  const homeHref = storyHomeHref(petId, true, status);
  // Cancel (and the back arrow) go back where this screen was opened from.
  const memoriesBase = memoriesMonthHref(petId);
  const memories = returnToScreenHref(memoriesBase, searchParams.get(BACK_PARAM));

  function begin() {
    setSaving(true);
    setSaveError(false);
    setNotice(null);
  }

  function finish(form: HTMLFormElement) {
    form.reset();
    setChosen(0);
    setNotice(copy.saved);
    // Back to the unified Memories page, which loads the new memory. When Memories
    // opened this screen, history steps back to it, so the way back does not repeat.
    void returnToEntryThenReplace(memories, memories, (href) => router.replace(href));
  }

  async function postPhoto(form: HTMLFormElement, data: FormData) {
    const files = data.getAll("photos").filter((value): value is File => value instanceof File && value.size > 0);
    if (!files.length) {
      setSaveError(true);
      return;
    }
    begin();
    const response = await fetch(`/api/my/pets/${petId}/photos`, { method: "POST", body: data });
    if (!response.ok) {
      setSaving(false);
      setSaveError(true);
      return;
    }
    finish(form);
  }

  async function savePhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    await postPhoto(form, withoutEmptyFiles(new FormData(form)));
  }

  async function saveStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    begin();
    const response = await fetch(`/api/my/pets/${petId}/memories`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        story: data.get("story"),
        title: data.get("title"),
        happenedOn: data.get("memoryDate"),
      }),
    });
    if (!response.ok) {
      setSaving(false);
      setSaveError(true);
      return;
    }
    finish(form);
  }

  async function postVideo(form: HTMLFormElement, data: FormData, knownDuration?: number) {
    const file = data.get("video");
    if (!(file instanceof File) || file.size === 0) {
      setSaveError(true);
      return;
    }
    begin();
    try {
      const duration = knownDuration ?? await videoDuration(file);
      data.set("duration", String(duration));
    } catch {
      setSaving(false);
      setSaveError(true);
      return;
    }
    try {
      // A still frame for the video's tile; the upload goes ahead without it if it cannot be made.
      const poster = await captureVideoPoster(file);
      if (poster) data.set("poster", poster, "poster.jpg");
    } catch {
      // No still frame; the video shows its own first frame instead.
    }
    const response = await fetch(`/api/my/pets/${petId}/videos`, { method: "POST", body: data });
    if (!response.ok) {
      setSaving(false);
      setSaveError(true);
      return;
    }
    finish(form);
  }

  async function saveVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    await postVideo(form, withoutEmptyFiles(new FormData(form)));
  }

  function uploadCapturedPhoto(file: File) {
    const form = photoForm.current;
    if (!form) return;
    const data = withoutEmptyFiles(new FormData(form));
    data.delete("photos");
    data.append("photos", file);
    setCamera(null);
    void postPhoto(form, data);
  }

  function uploadCapturedVideo(file: File, durationSeconds: number) {
    const form = videoForm.current;
    if (!form) return;
    const data = withoutEmptyFiles(new FormData(form));
    data.delete("video");
    data.append("video", file);
    setCamera(null);
    void postVideo(form, data, durationSeconds);
  }

  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${lang === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-8 pt-5 sm:pt-8">
        <StoryBrandHeader backHref={memoriesBase} homeHref={homeHref} settingsHref={settingsPagePath(petId)} settingsLabel={copy.settingsTitle} />

        <section id="compose" className="mt-6 scroll-mt-6" aria-labelledby="compose-title">
          <p className="text-sm font-semibold text-[color:var(--st-text-soft)]">{petName}</p>
          <h1 id="compose-title" className="st-headline mt-1 text-2xl">{copy.composeTitle}</h1>
          <p className="mt-1 text-sm text-[color:var(--st-text-soft)]">{copy.composeBody}</p>
          {memorial ? (
            <MemorialRoom copy={copy} letterCount={profile.letterCount} letterHref={letterHref} saving={saving} onSave={saveStory} />
          ) : null}
          <div className="mt-4 grid grid-cols-3 gap-2" role="group" aria-label={copy.composeTitle}>
            {(["photo", "video", "story"] as ComposeMode[]).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => { setMode(value); setChosen(0); }}
                className={`st-btn min-h-12 px-2 text-[0.8rem] leading-tight ${mode === value ? "st-btn-sage" : "st-btn-quiet"}`}
              >
                {value === "photo" ? copy.photoTab : value === "video" ? copy.videoTab : copy.storyTab}
              </button>
            ))}
          </div>

          <div className="st-card mt-4 px-5 py-5">
            {mode === "photo" ? (
              <form ref={photoForm} onSubmit={savePhoto} className="space-y-4" aria-busy={saving}>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="st-file min-h-24" onClick={() => setCamera("photo")}>
                    <PictureMark />
                    <span className="font-medium">{copy.photoCapture}</span>
                  </button>
                  <label htmlFor="pet-photo" className="st-file min-h-24">
                    <PictureMark />
                    <span className="font-medium">{chosen ? fill(copy.filesChosen, { COUNT: chosen }) : copy.photoLibrary}</span>
                    <input id="pet-photo" name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(event) => setChosen(event.currentTarget.files?.length ?? 0)} />
                  </label>
                </div>
                <p className="text-xs text-[color:var(--st-text-soft)]">{copy.photoHint}</p>
                <TextLine id="photo-caption" name="caption" label={copy.captionLabel} placeholder={copy.captionPlaceholder} optional={copy.optional} />
                <TextLine id="photo-place" name="place" label={copy.placeLabel} placeholder={copy.placePlaceholder} optional={copy.optional} />
                <DateField id="photo-date" copy={copy} />
                <p className="text-xs text-[color:var(--st-text-soft)]">{copy.webUploadOnly}</p>
                <SubmitButton saving={saving} copy={copy} label={copy.savePhoto} />
              </form>
            ) : null}
            {mode === "video" ? (
              <form ref={videoForm} onSubmit={saveVideo} className="space-y-4" aria-busy={saving}>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="st-file min-h-24" onClick={() => setCamera("video")}>
                    <PictureMark video />
                    <span className="font-medium">{copy.videoCapture}</span>
                  </button>
                  <button type="button" className="st-file min-h-24" onClick={() => setCamera("video")}>
                    <PictureMark video />
                    <span className="font-medium">{copy.videoLibrary}</span>
                  </button>
                </div>
                <label htmlFor="pet-video" className="st-btn st-btn-quiet w-full">
                  {chosen ? fill(copy.filesChosen, { COUNT: chosen }) : copy.photoLibrary}
                  <input id="pet-video" name="video" type="file" accept="video/mp4,video/webm,video/quicktime" className="sr-only" onChange={(event) => setChosen(event.currentTarget.files?.length ?? 0)} />
                </label>
                <p className="text-xs text-[color:var(--st-text-soft)]">{copy.videoHint}</p>
                <TextLine id="video-caption" name="caption" label={copy.captionLabel} placeholder={copy.captionPlaceholder} optional={copy.optional} />
                <DateField id="video-date" copy={copy} />
                <SubmitButton saving={saving} copy={copy} label={copy.saveVideo} />
              </form>
            ) : null}
            {mode === "story" ? (
              <form onSubmit={saveStory} className="space-y-4" aria-busy={saving}>
                <TextLine id="story-title" name="title" label={copy.captionLabel} placeholder={copy.captionPlaceholder} optional={copy.optional} />
                <div>
                  <label htmlFor="story-body" className="mb-1.5 block text-sm font-medium">{copy.storyLabel}</label>
                  <textarea id="story-body" name="story" required maxLength={2000} rows={5} placeholder={copy.storyPlaceholder} className="st-field" />
                </div>
                <DateField id="story-date" copy={copy} />
                <SubmitButton saving={saving} copy={copy} label={copy.saveStory} />
              </form>
            ) : null}
          </div>
          <BackFromUrlLink fallback={memoriesBase} className="st-btn st-btn-quiet mt-3 w-full">{RECORD_COPY[lang === "en" ? "en" : "ko"].cancel}</BackFromUrlLink>
          <p className="mt-3 text-xs text-[color:var(--st-text-soft)]">{copy.humanNote} {copy.noPayment}</p>
        </section>
        {camera ? (
          <LiveCamera
            mode={camera}
            copy={copy}
            onClose={() => setCamera(null)}
            onPhoto={uploadCapturedPhoto}
            onVideo={uploadCapturedVideo}
          />
        ) : null}

        <div className="mt-4 space-y-3" aria-live="polite">
          {notice ? <StoryState kind="success" title={notice} /> : null}
          {saveError ? <StoryState kind="error" title={copy.saveError} /> : null}
        </div>
      </main>

      <StoryTabbar current="memories" {...storyTabProps(copy, petId, true, status)} />
    </div>
  );
}

const RECORD_COPY = {
  ko: { cancel: "취소" },
  en: { cancel: "Cancel" },
} as const;

function MemorialRoom({
  copy,
  letterCount,
  letterHref,
  saving,
  onSave,
}: {
  copy: PetFirstCopy;
  letterCount: number;
  letterHref: string;
  saving: boolean;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <section id="memorial" className="st-card mt-10 scroll-mt-6 overflow-hidden" aria-labelledby="memorial-title">
      <div className="bg-[color:var(--st-rose-soft)]/40 px-5 py-6 sm:px-7">
        <p className="st-eyebrow">{copy.memorialEyebrow}</p>
        <h2 id="memorial-title" className="st-headline mt-2 text-2xl">{copy.memorialTitle}</h2>
        <p className="mt-2 text-sm">{copy.memorialBody}</p>
        <p className="mt-3 text-xs text-[color:var(--st-text-soft)]">{copy.memorialQuiet}</p>
        {letterCount > 0 ? <Link href={letterHref} className="st-btn st-btn-quiet mt-4">{copy.rereadLetter}</Link> : null}
      </div>
      <form onSubmit={onSave} className="space-y-3 px-5 py-5 sm:px-7" aria-busy={saving}>
        <label htmlFor="heart-body" className="flex items-baseline justify-between gap-3 text-sm font-medium">
          {copy.heartTitle}
          <span className="text-xs font-normal text-[color:var(--st-text-soft)]">{copy.heartPrivate}</span>
        </label>
        <textarea id="heart-body" name="story" required maxLength={2000} rows={4} placeholder={copy.heartPlaceholder} className="st-field" />
        <button type="submit" disabled={saving} className="st-btn st-btn-sage">{saving ? copy.saving : copy.heartSave}</button>
      </form>
    </section>
  );
}

export function MonthlyCard({
  copy,
  petName,
  monthKey,
  lang,
  entries,
}: {
  copy: PetFirstCopy;
  petName: string;
  monthKey: string;
  lang: string;
  entries: TimelineItem[];
}) {
  const photos = entries.flatMap((item) => item.assets.filter((asset) => asset.contentType.startsWith("image/")).map((asset) => ({ asset, item }))).slice(0, 4);
  const line = entries.find((item) => item.story)?.story ?? entries.find((item) => item.title)?.title ?? null;
  return (
    <article className="st-card st-rise mt-5 overflow-hidden" aria-label={copy.monthlyTitle}>
      <StoryScene scene="monthly" className="rounded-none" />
      <div className="px-5 py-5 sm:px-7">
        <p className="st-eyebrow">{copy.monthlyTitle}</p>
        <h3 className="st-headline mt-1 text-2xl">{petName} · {monthLabel(monthKey, lang)}</h3>
        <p className="mt-1 text-sm text-[color:var(--st-text-soft)]">{fill(copy.monthlyCount, { COUNT: entries.length })}</p>
        {photos.length ? (
          <div className="mt-4 grid grid-cols-2 gap-3">
            {photos.map(({ asset, item }, index) => (
              <div key={asset.assetId} className={`st-polaroid ${index % 2 ? "rotate-1" : "-rotate-1"}`}>
                {/* Signed storage URLs expire and are outside the image optimizer allowlist. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={asset.thumbUrl ?? asset.url} alt={item.title || petName} loading="lazy" decoding="async" className="aspect-square w-full rounded-md object-cover" />
              </div>
            ))}
          </div>
        ) : null}
        {line ? <p className="st-pen mt-5 line-clamp-4 text-xl leading-snug">“{line}”</p> : null}
        <p className="mt-5 text-xs text-[color:var(--st-text-soft)]">{copy.monthlyNote}</p>
      </div>
    </article>
  );
}

function TextLine({ id, name, label, placeholder, optional }: { id: string; name: string; label: string; placeholder: string; optional: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label} <span className="font-normal text-[color:var(--st-text-soft)]">({optional})</span>
      </label>
      <input id={id} name={name} maxLength={80} placeholder={placeholder} className="st-field" />
    </div>
  );
}

function DateField({ id, copy }: { id: string; copy: PetFirstCopy }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {copy.dateLabel} <span className="font-normal text-[color:var(--st-text-soft)]">({copy.optional})</span>
      </label>
      <input id={id} name="memoryDate" type="date" className="st-field" aria-describedby={`${id}-hint`} />
      <p id={`${id}-hint`} className="mt-1.5 text-xs text-[color:var(--st-text-soft)]">{copy.dateHint}</p>
    </div>
  );
}

function SubmitButton({ saving, copy, label }: { saving: boolean; copy: PetFirstCopy; label: string }) {
  return (
    <button type="submit" disabled={saving} className="st-btn st-btn-primary w-full sm:w-auto">
      {saving ? copy.saving : label}
    </button>
  );
}

function PictureMark({ video = false }: { video?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="size-8 text-[color:var(--st-accent)]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {video ? (
        <>
          <rect x="4" y="8" width="18" height="16" rx="3" />
          <path d="m22 14 6-3v10l-6-3" />
        </>
      ) : (
        <>
          <rect x="4" y="6" width="24" height="20" rx="3" />
          <circle cx="11" cy="13" r="2.5" />
          <path d="m5 23 7-6 5 4 4-3 6 5" />
        </>
      )}
    </svg>
  );
}

const VIDEO_LIMIT_SECONDS = 29.5;

export function LiveCamera({
  mode,
  copy,
  onPhoto,
  onVideo,
  onClose,
}: {
  mode: "photo" | "video";
  copy: PetFirstCopy;
  onPhoto: (file: File) => void;
  onVideo: (file: File, durationSeconds: number) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const acceptRef = useRef(true);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const release = useCallback(() => {
    acceptRef.current = false;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    const open = navigator.mediaDevices?.getUserMedia?.({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: mode === "video",
    });
    if (!open) {
      void Promise.resolve().then(() => { if (!cancelled) setError(true); });
      return () => { cancelled = true; };
    }
    open.then((stream) => {
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const element = videoRef.current;
      if (element) {
        element.srcObject = stream;
        void element.play().catch(() => undefined);
      }
      setReady(true);
    }).catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      release();
    };
  }, [mode, release]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    setRecording(false);
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - startedRef.current) / 1000;
      setSeconds(Math.min(30, Math.floor(elapsed)));
      if (elapsed >= VIDEO_LIMIT_SECONDS) stopRecording();
    }, 250);
    return () => window.clearInterval(timer);
  }, [recording, stopRecording]);

  function close() {
    release();
    onClose();
  }

  function shoot() {
    const element = videoRef.current;
    if (!element?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(element, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      onPhoto(new File([blob], `scene-${Date.now()}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.92);
  }

  function startRecording() {
    const stream = streamRef.current;
    if (!stream || recording || typeof MediaRecorder === "undefined") {
      setError(true);
      return;
    }
    const mime = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
    let recorder: MediaRecorder;
    try {
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_000_000, audioBitsPerSecond: 128_000 })
        : new MediaRecorder(stream);
    } catch {
      setError(true);
      return;
    }
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      if (!acceptRef.current) return;
      const raw = recorder.mimeType || mime || "video/webm";
      const type = raw.startsWith("video/mp4") ? "video/mp4" : "video/webm";
      const extension = type === "video/mp4" ? "mp4" : "webm";
      const duration = Math.min(VIDEO_LIMIT_SECONDS, Math.max(0.2, (Date.now() - startedRef.current) / 1000));
      onVideo(new File(chunksRef.current, `memory-${Date.now()}.${extension}`, { type }), duration);
    };
    startedRef.current = Date.now();
    acceptRef.current = true;
    try {
      recorder.start();
    } catch {
      setError(true);
      return;
    }
    recorderRef.current = recorder;
    setRecording(true);
    setSeconds(0);
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#2a2118]/55 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={mode === "photo" ? copy.photoCapture : copy.videoLibrary}>
      <div className="w-full max-w-md overflow-hidden rounded-[22px] bg-[#e7f0f4] text-[#1e4d3a] shadow-[0_18px_40px_-24px_rgba(42,33,24,0.7)]">
        <video ref={videoRef} autoPlay playsInline muted className="aspect-[4/3] w-full bg-[#1c1612] object-contain" />
        <div className="space-y-3 px-4 py-4">
          {error ? <p className="text-sm text-[#8a4b32]">{copy.cameraDenied}</p> : null}
          {!error && !ready ? <p className="text-sm text-[color:var(--st-text-soft)]">{copy.cameraPreparing}</p> : null}
          {recording ? <p className="text-center text-sm tabular-nums">{seconds}s / 30s</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="st-btn st-btn-quiet" onClick={close}>{copy.cameraClose}</button>
            {mode === "photo" ? (
              <button type="button" className="st-btn st-btn-primary" disabled={!ready || error} onClick={shoot}>{copy.cameraShoot}</button>
            ) : (
              <button type="button" className="st-btn st-btn-primary" disabled={!ready || error} onClick={recording ? stopRecording : startRecording}>
                {recording ? copy.cameraStop : copy.cameraRecord}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function monthLabel(key: string, lang: string) {
  return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en-US", { year: "numeric", month: "long", timeZone: "UTC" })
    .format(new Date(`${key}-01T00:00:00Z`));
}

function videoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(duration)) reject(new Error("duration"));
      else resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("duration"));
    };
    video.src = url;
  });
}
