"use client";

import { useLocale } from "@/components/locale-provider";
import { BackFromUrlLink, returnToEntryThenReplace, useKeepBack } from "@/components/storybook/story-back";
import { StoryState } from "@/components/storybook/story-state";
import { LiveCamera } from "@/components/pet-first-memory";
import { PetThemeController } from "@/components/pet-theme-controller";
import type { MemoriesPetChoice, PetProfile } from "@/lib/pet-first-archive-data";
import { memorialJourneyHref, memoriesMonthHref } from "@/lib/memory-library";
import { petFirstCopy, validatePhotoFiles, validateVideoFile } from "@/lib/pet-first-archive";
import { fill } from "@/lib/storybook-copy";
import { captureVideoPoster } from "@/lib/video-poster-client";
import { BACK_PARAM, returnToScreenHref } from "@/lib/back-link";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

type ComposeMode = "photo" | "video" | "story";
// No "mood journal" type: entries saved here are ordinary memories that family
// can read. Private journal entries are written on /mood-journal only.
type RecordCategory = "daily" | "reflection";
type RecordError = "missing" | "unsupported" | "upload" | "network";

class RecordSaveError extends Error {
  constructor(readonly kind: RecordError) {
    super(kind);
  }
}

export function PetMemoryRecorderScreen({ profile, pets = [], today }: { profile: PetProfile; pets?: MemoriesPetChoice[]; today: string }) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const t = lang === "en" ? en : ko;
  const memorial = profile.lifeStatus === "memorial";
  const memorialCopy = lang === "en"
    ? { title: "Preserve a Memory", dailyMemory: "Shared Memory", date: "Memory Date", story: "Your Story", storyPlaceholder: "Share a memory you hold close and what you still cherish about them.", storyMediaNote: "Preserve a meaningful moment in your own words." }
    : { title: "추억 간직하기", dailyMemory: "함께 나누는 추억", date: "기억 날짜", story: "당신의 이야기", storyPlaceholder: "마음에 간직한 추억과 지금도 소중히 여기는 순간을 적어보세요.", storyMediaNote: "소중한 순간을 당신의 말로 간직해 보세요." };
  const router = useRouter();
  const params = useSearchParams();
  const keepBack = useKeepBack();
  const petId = profile.petId;
  const memoriesBase = memoriesMonthHref(petId);
  const returnHref = returnToScreenHref(memoriesBase, params.get(BACK_PARAM));
  const saveReturnHref = memorial ? memorialJourneyHref(petId) : returnHref;
  const [mode, setMode] = useState<ComposeMode>("photo");
  const [recordCategory, setRecordCategory] = useState<RecordCategory>("daily");
  const [photos, setPhotos] = useState<File[]>([]);
  const [video, setVideo] = useState<File | null>(null);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState("");
  const [story, setStory] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [camera, setCamera] = useState<"photo" | "video" | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<RecordError | null>(null);
  const [unsupportedSelection, setUnsupportedSelection] = useState(false);
  const [detailWarning, setDetailWarning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const dirty = useRef(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = photos.map((file) => URL.createObjectURL(file));
    setPhotoUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [photos]);

  useEffect(() => {
    if (!video) {
      setVideoUrl(null);
      setVideoDuration(null);
      return;
    }
    const url = URL.createObjectURL(video);
    setVideoUrl(url);
    const element = document.createElement("video");
    element.preload = "metadata";
    element.onloadedmetadata = () => setVideoDuration(Number.isFinite(element.duration) ? element.duration : null);
    element.onerror = () => setVideoDuration(null);
    element.src = url;
    return () => URL.revokeObjectURL(url);
  }, [video]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    function preventAccidentalExit(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", preventAccidentalExit);
    return () => window.removeEventListener("beforeunload", preventAccidentalExit);
  }, [hasUnsavedChanges]);

  function confirmLeave() {
    if (saving) return false;
    return !dirty.current || window.confirm(copy.unsavedRecordConfirm);
  }

  function acceptPhoto(file: File) {
    dirty.current = true;
    setHasUnsavedChanges(true);
    setMode("photo");
    setPhotos((current) => [...current, file]);
    setCamera(null);
  }

  function acceptVideo(file: File) {
    dirty.current = true;
    setHasUnsavedChanges(true);
    setMode("video");
    setVideo(file);
    setCamera(null);
  }

  async function patchEntries(ids: string[]) {
    const values = { ...(place.trim() ? { place: place.trim() } : {}), ...(favorite ? { favorite: true } : {}) };
    if (!Object.keys(values).length) return true;
    for (const entryId of ids) {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/memories`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ entryId, ...values }),
      });
      if (!response.ok) return false;
    }
    return true;
  }

  async function saveStoryEntry() {
    const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/memories`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ story: story.trim(), title: title.trim(), happenedOn: date }),
    });
    if (!response.ok) throw new RecordSaveError(response.status === 400 ? "unsupported" : "upload");
    const result = await response.json() as { entryId?: string };
    if (!result.entryId) throw new RecordSaveError("upload");
    return result.entryId;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const hasPhotos = photos.length > 0;
    const hasVideo = video !== null;
    const hasStory = story.trim().length > 0;
    const singleMediaWithStory = hasStory && photos.length + Number(hasVideo) === 1;
    if (unsupportedSelection) {
      setFormError("unsupported");
      return;
    }
    if (!hasPhotos && !hasVideo && !hasStory) {
      setFormError("missing");
      return;
    }
    if (
      (hasPhotos && validatePhotoFiles(photos.map((file) => ({ type: file.type, size: file.size }))) !== "ok") ||
      (title.length > 80 || place.length > 80 || story.length > 2000)
    ) {
      setFormError("unsupported");
      return;
    }
    if (hasVideo) {
      let duration = videoDuration;
      try {
        if (duration === null && video) duration = await readVideoDuration(video);
      } catch {
        setFormError("unsupported");
        return;
      }
      if (!video || duration === null || validateVideoFile({ type: video.type, size: video.size }, duration, title, date) !== "ok") {
        setFormError("unsupported");
        return;
      }
    }
    setSaving(true);
    setFormError(null);
    setDetailWarning(false);
    setNotice(null);
    let extraDetailsFailed = false;
    try {
      if (hasPhotos) {
        const data = new FormData();
        photos.forEach((file) => data.append("photos", file));
        data.set("caption", title);
        data.set("place", place);
        data.set("memoryDate", date);
        if (singleMediaWithStory && !hasVideo) data.set("story", story.trim());
        const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/photos`, { method: "POST", body: data });
        if (!response.ok) throw new RecordSaveError(response.status === 400 ? "unsupported" : "upload");
        const result = await response.json() as { entryId?: string; entryIds?: string[] };
        const ids = result.entryIds ?? (result.entryId ? [result.entryId] : []);
        if (!ids.length) throw new RecordSaveError("upload");
        setPhotos([]);
        if (singleMediaWithStory && !hasVideo) setStory("");
        if (!await patchEntries(ids)) extraDetailsFailed = true;
      }
      if (hasVideo && video) {
        const data = new FormData();
        data.set("video", video);
        data.set("caption", title);
        data.set("memoryDate", date);
        data.set("duration", String(videoDuration ?? await readVideoDuration(video)));
        if (singleMediaWithStory && !hasPhotos) data.set("story", story.trim());
        try {
          const poster = await captureVideoPoster(video);
          if (poster) data.set("poster", poster, "poster.jpg");
        } catch {
          // The current endpoint accepts a video when an optional poster cannot be made.
        }
        const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/videos`, { method: "POST", body: data });
        if (!response.ok) throw new RecordSaveError(response.status === 400 ? "unsupported" : "upload");
        const result = await response.json() as { entryId?: string };
        if (!result.entryId) throw new RecordSaveError("upload");
        setVideo(null);
        if (singleMediaWithStory && !hasPhotos) setStory("");
        if (!await patchEntries([result.entryId])) extraDetailsFailed = true;
      }
      if (hasStory && !singleMediaWithStory) {
        const entryId = await saveStoryEntry();
        if (!entryId) throw new RecordSaveError("upload");
        setStory("");
        if (!await patchEntries([entryId])) extraDetailsFailed = true;
      }
      setSaving(false);
      dirty.current = false;
      setHasUnsavedChanges(false);
      if (extraDetailsFailed) {
        setDetailWarning(true);
        return;
      }
      setNotice(copy.saved);
      void returnToEntryThenReplace(saveReturnHref, saveReturnHref, (href) => router.replace(href));
    } catch (error) {
      setSaving(false);
      setFormError(error instanceof RecordSaveError ? error.kind : error instanceof TypeError ? "network" : "upload");
    }
  }

  const visiblePets = pets.length ? pets : [{ petId, petName: profile.petName, lifeStatus: profile.lifeStatus, species: profile.species, avatarUrl: null, avatarFullUrl: null, access: "owner" as const }];
  const selectedPet = visiblePets.find((pet) => pet.petId === petId);
  const selectedCount = photos.length + Number(Boolean(video));

  return <div style={{ fontFamily: "var(--font-noto-sans-kr), sans-serif" }} className={`min-h-[100svh] overflow-x-clip bg-[#F8F5EE] text-[#2F352D] ${lang === "ko" ? "break-keep" : ""}`}>
    <PetThemeController petId={petId} lifeStatus={profile.lifeStatus} />
    <header className="sticky top-0 z-30 border-b border-[#E5DFD3] bg-[#F8F5EE]">
      <div className="mx-auto flex min-h-[68px] w-full max-w-md items-center justify-between gap-3 px-5 py-3">
        <BackFromUrlLink fallback={memoriesBase} confirmLeave={confirmLeave} ariaLabel={t.close} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-[#E5DFD3] bg-white text-[#2F352D] hover:bg-[#F3EFE6]"><CloseIcon /></BackFromUrlLink>
        <h1 className="min-w-0 flex-1 text-center text-base font-semibold leading-6">{memorial ? memorialCopy.title : t.title}</h1>
        <span className="inline-flex max-w-[34%] shrink-0 items-center gap-1.5 rounded-full border border-[#E5DFD3] bg-[#F3EFE6] py-1 pl-1 pr-2 text-xs font-medium" aria-label={`${profile.petName} · ${statusLabel(profile.lifeStatus, lang)}`}>
          {selectedPet?.avatarUrl ? <Image src={selectedPet.avatarUrl} alt="" width={24} height={24} unoptimized className="size-6 rounded-full object-cover" /> : <PetMark />}
          <span className="truncate">{profile.petName}</span>
        </span>
      </div>
    </header>
    <main className="mx-auto w-full max-w-md px-5 pb-10 pt-5">
      <form onSubmit={save} onChangeCapture={() => { dirty.current = true; setHasUnsavedChanges(true); }} onInputCapture={() => { dirty.current = true; setHasUnsavedChanges(true); }} className="space-y-6" aria-busy={saving}>
        <section aria-labelledby="record-media" className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h2 id="record-media" className="text-sm font-medium text-[#5E6058]">{t.media} · {selectedCount}{t.selectedSuffix}</h2><button type="button" onClick={() => photoInput.current?.click()} disabled={saving} className="text-xs font-semibold text-[#526447] hover:underline disabled:opacity-50">{t.bulkUpload}</button></div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={saving} onClick={() => photoInput.current?.click()} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-3 text-xs font-medium hover:bg-[#E9E3D7] disabled:opacity-50"><PhotoIcon />{t.device}</button>
            <button type="button" disabled={saving} onClick={() => setCamera(mode === "video" ? "video" : "photo")} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-3 text-xs font-medium hover:bg-[#E9E3D7] disabled:opacity-50"><CameraIcon />{t.camera}</button>
          </div>
          <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" multiple className="sr-only" onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); const imageFiles = files.filter((file) => file.type.startsWith("image/")); const videoFiles = files.filter((file) => file.type.startsWith("video/")); const unsupportedFiles = files.some((file) => !file.type.startsWith("image/") && !file.type.startsWith("video/")); const unsupported = unsupportedFiles || videoFiles.length > 1; setUnsupportedSelection(unsupported); if (unsupported) setFormError("unsupported"); else setFormError(null); if (imageFiles.length) setPhotos((current) => [...current, ...imageFiles]); const videoFile = videoFiles[0]; if (videoFile) { setVideo(videoFile); setMode("video"); } else if (imageFiles.length) setMode("photo"); event.currentTarget.value = ""; }} />
          {photos.length ? <div className="grid grid-cols-3 gap-2">{photos.map((file, index) => <div key={`${file.name}-${file.lastModified}-${index}`} className="relative aspect-square overflow-hidden rounded-xl border border-[#E5DFD3] bg-[#E9E3D7]">{photoUrls[index] ? <Image src={photoUrls[index]} alt={file.name} width={220} height={220} unoptimized className="size-full object-cover"/> : null}<button type="button" aria-label={fill(t.removeItem, { ITEM: file.name })} onClick={() => setPhotos((current) => current.filter((_, i) => i !== index))} className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full bg-[#2F352D]/85 text-white"><CloseIcon small /></button></div>)}</div> : null}
          {video && videoUrl ? <div className="relative overflow-hidden rounded-xl border border-[#E5DFD3] bg-[#E9E3D7]"><video src={videoUrl} controls playsInline className="max-h-64 w-full object-contain"/><span className="absolute bottom-2 left-2 rounded bg-[#2F352D]/85 px-2 py-1 font-mono text-xs text-white">{videoDuration ? formatDuration(videoDuration) : t.durationChecking}</span><button type="button" aria-label={fill(t.removeItem, { ITEM: video.name })} onClick={() => setVideo(null)} className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-full bg-[#2F352D]/85 text-white"><CloseIcon small /></button></div> : null}
          <p className="text-[11px] leading-5 text-[#77786F]">{mode === "video" ? copy.videoHint : mode === "photo" ? copy.photoHint : memorial ? memorialCopy.storyMediaNote : t.storyMediaNote}</p>
        </section>

        <section aria-labelledby="record-pets" className="space-y-2"><div className="flex items-center justify-between gap-3"><h2 id="record-pets" className="text-xs font-medium text-[#5E6058]">{t.petSelection}</h2><span className="text-[11px] text-[#5E6058]">{t.onePetOnly}</span></div><div className="flex gap-2 overflow-x-auto pb-1">{visiblePets.map((pet) => {
          const active = pet.petId === petId;
          const item = <>{pet.avatarUrl ? <Image src={pet.avatarUrl} alt="" width={32} height={32} unoptimized className="size-8 shrink-0 rounded-full object-cover"/> : <PetMark/>}<span className="min-w-0"><span className="block truncate text-xs font-semibold">{pet.petName}</span><span className="block truncate text-[10px] text-[#5E6058]">{statusLabel(pet.lifeStatus, lang)}</span></span></>;
          return active ? <div key={pet.petId} aria-current="true" className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 border-[#526447] bg-white px-2.5 py-1">{item}</div> : <Link key={pet.petId} href={keepBack(`/my/pets/${encodeURIComponent(pet.petId)}/memories/record`)} onClick={(event) => { if (!confirmLeave()) event.preventDefault(); }} className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full border border-[#E5DFD3] bg-white px-2.5 py-1 hover:bg-[#F3EFE6]">{item}</Link>;
        })}</div></section>

        <section aria-label={t.recordInfo} className="space-y-4">
          <div className="grid grid-cols-2 gap-3"><label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-[#50534B]">{t.recordType}<select value={recordCategory} onChange={(event) => setRecordCategory(event.currentTarget.value as RecordCategory)} className="min-h-11 w-full rounded-lg border border-[#CFC7B8] bg-white px-3 text-sm text-[#2F352D] focus:border-[#526447] focus:outline-none focus:ring-2 focus:ring-[#526447]/15"><option value="daily">{memorial ? memorialCopy.dailyMemory : t.dailyMemory}</option><option value="reflection">{t.memorialReflection}</option></select></label><label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-[#50534B]">{memorial ? memorialCopy.date : t.date}<input type="date" value={date} onChange={(event) => setDate(event.currentTarget.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-[#CFC7B8] bg-white px-2 font-mono text-sm text-[#2F352D] focus:border-[#526447] focus:outline-none focus:ring-2 focus:ring-[#526447]/15"/></label></div>
          {!memorial ? <div className="space-y-2"><p className="text-xs font-medium text-[#5E6058]">{t.moodActivity}</p><div className="flex flex-wrap gap-2">{t.chips.map((chip) => <button key={chip} type="button" onClick={() => { dirty.current = true; setHasUnsavedChanges(true); setStory((value) => value ? `${value}\n${chip}` : chip); }} className="min-h-10 rounded-full border border-[#E5DFD3] bg-white px-3.5 text-xs text-[#5E6058] hover:border-[#526447] hover:text-[#526447]">{chip}</button>)}</div><p className="text-[11px] text-[#77786F]">{t.chipsNote}</p></div> : null}
          <RecordField label={t.location} value={place} onChange={setPlace} placeholder={t.locationPlaceholder} maxLength={80}/><RecordField label={t.memoryTitle} value={title} onChange={setTitle} placeholder={t.titlePlaceholder} maxLength={80}/>
          <label className="block text-xs font-medium text-[#50534B]">{memorial ? memorialCopy.story : t.story}<textarea value={story} onChange={(event) => setStory(event.currentTarget.value)} maxLength={2000} rows={4} placeholder={memorial ? memorialCopy.storyPlaceholder : t.storyPlaceholder} className="mt-1.5 min-h-28 w-full rounded-lg border border-[#CFC7B8] bg-white px-3 py-3 text-sm font-normal leading-6 text-[#2F352D] placeholder:text-[#77786F] focus:border-[#526447] focus:outline-none focus:ring-2 focus:ring-[#526447]/15"/>{photos.length + Number(Boolean(video)) > 1 ? <span className="mt-1 block text-[11px] font-normal text-[#77786F]">{t.storyWillBeSeparate}</span> : null}</label>
        </section>

        <label className="flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#E5DFD3] bg-[#F3EFE6] px-4 py-3"><span className="flex items-center gap-2.5 text-sm font-medium"><span className="text-lg text-[#526447]" aria-hidden="true">♡</span>{t.favorite}</span><input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.currentTarget.checked)} className="size-5 rounded border-[#C6D0B8] text-[#526447] focus:ring-[#526447]"/></label>
        <button type="submit" disabled={saving} className="inline-flex min-h-14 w-full items-center justify-center rounded-full bg-[#526447] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#7D906E] disabled:cursor-wait disabled:opacity-60">{saving ? copy.saving : t.save}</button>
      </form>
      <div className="mt-4 space-y-3" aria-live="polite">{notice ? <StoryState kind="success" title={notice}/>:null}{formError ? <StoryState kind="error" title={t.errors[formError]}/>:null}{detailWarning ? <p className="text-center text-xs text-[#8A5D3B]">{t.detailWarning}</p>:null}</div>
      <p className="mt-4 text-center text-xs text-[#77786F]">{copy.humanNote} {copy.noPayment}</p>
    </main>
    {camera ? <LiveCamera mode={camera} copy={copy} onClose={() => setCamera(null)} onPhoto={acceptPhoto} onVideo={acceptVideo}/> : null}
  </div>;
}

function RecordField({ label, value, onChange, placeholder, maxLength = 160 }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; maxLength?: number }) {
  return <label className="block text-xs font-medium text-[#50534B]">{label}<input value={value} onChange={(event) => onChange(event.currentTarget.value)} maxLength={maxLength} placeholder={placeholder} className="mt-1.5 min-h-11 w-full rounded-lg border border-[#CFC7B8] bg-white px-3 py-2.5 text-sm font-normal text-[#2F352D] placeholder:text-[#77786F] focus:border-[#526447] focus:outline-none focus:ring-2 focus:ring-[#526447]/15"/></label>;
}

function CloseIcon({ small = false }: { small?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className={small ? "size-3.5" : "size-5"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>;
}
function PhotoIcon() { return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 text-[#526447]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 3 3 3-3 5 5"/></svg>; }
function CameraIcon() { return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 text-[#526447]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="12.5" r="3.5"/></svg>; }
function PetMark() { return <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[#E8EDDF] text-[#526447]">♡</span>; }
function formatDuration(value: number) { const total = Math.max(0, Math.floor(value)); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`; }
function readVideoDuration(file: File) { return new Promise<number>((resolve, reject) => { const url = URL.createObjectURL(file); const video = document.createElement("video"); video.preload = "metadata"; video.onloadedmetadata = () => { URL.revokeObjectURL(url); if (Number.isFinite(video.duration)) resolve(video.duration); else reject(new Error("duration")); }; video.onerror = () => { URL.revokeObjectURL(url); reject(new Error("duration")); }; video.src = url; }); }
function statusLabel(status: string, lang: "ko" | "en") { return lang === "ko" ? status === "living" ? "반려 중" : status === "memorial" ? "기억 공간" : "상태 미설정" : status === "living" ? "Living" : status === "memorial" ? "Memorial" : "Status unset"; }

const ko = {
  title: "오늘의 추억 기록하기", close: "기록 화면 닫기", media: "사진·영상", selectedSuffix: "개 선택됨", bulkUpload: "여러 장 올리기", device: "기기에서 선택", camera: "카메라 촬영", removeItem: "%ITEM% 제거", durationChecking: "길이 확인 중", storyMediaNote: "글로 오늘의 기억을 남겨보세요.", petSelection: "함께한 아이", onePetOnly: "한 번에 한 아이에게 기록돼요", recordInfo: "기록 정보", recordType: "기록 종류", dailyMemory: "일상 추억", memorialReflection: "기억 공간 회상 (과거 날짜)", date: "날짜", moodActivity: "기분이나 활동 (선택)", chips: ["산책", "낮잠", "간식", "놀이"], chipsNote: "선택한 말은 이야기 칸에 추가돼요.", location: "장소 (선택)", locationPlaceholder: "예: 동네 공원, 우리 집 거실", memoryTitle: "기억 제목 (선택)", titlePlaceholder: "예: 첫눈을 구경하던 창가", story: "오늘의 이야기 (선택)", storyPlaceholder: "그 순간의 표정과 기분을 편안하게 적어보세요.", storyWillBeSeparate: "여러 사진·영상과 함께 적은 이야기는 별도 추억 기록으로 저장돼요.", moodUnavailable: "비공개 마음 일기는 현재 기억 공간의 반려동물만 사용할 수 있어요.", privateMoodOnly: "이 기록은 반려인만 볼 수 있는 비공개 마음 일기에 저장돼요. 오늘 쓴 글만 저장할 수 있어요.", favorite: "소중한 추억으로 즐겨찾기", save: "추억 저장하기", savedWithDetailWarning: "추억은 저장됐지만 일부 추가 정보는 저장되지 않았어요.", detailWarning: "추억은 저장됐지만 일부 추가 정보는 저장되지 않았어요. 추억함에서 확인해 주세요.", errors: { missing: "기록할 내용이나 사진·영상을 추가해 주세요.", unsupported: "지원하지 않는 파일이 있거나 파일 크기·길이·입력 내용을 확인해 주세요.", upload: "기록을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.", network: "연결이 끊겨 저장하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.", moodUnavailable: "비공개 마음 일기는 기억 공간의 반려동물만 사용할 수 있어요.", moodDetails: "비공개 마음 일기에는 오늘의 글만 저장돼요. 사진·영상, 제목, 장소, 즐겨찾기를 지우고 날짜를 오늘로 맞추거나 다른 기록 종류를 선택해 주세요." },
} as const;
const en = {
  title: "Record Today's Memory", close: "Close memory recorder", media: "Photos and videos", selectedSuffix: " selected", bulkUpload: "Add multiple", device: "Choose from device", camera: "Use camera", removeItem: "Remove %ITEM%", durationChecking: "Checking length", storyMediaNote: "Write down today's memory.", petSelection: "Pet in this memory", onePetOnly: "One pet per memory", recordInfo: "Memory details", recordType: "Record type", dailyMemory: "Daily memory", memorialReflection: "Memory-space reflection (past date)", date: "Date", moodActivity: "Mood or activity (optional)", chips: ["Walk", "Nap", "Treat", "Play"], chipsNote: "Selected words are added to the story below.", location: "Location (optional)", locationPlaceholder: "For example, the park or home", memoryTitle: "Memory title (optional)", titlePlaceholder: "For example, watching the first snow", story: "Today's story (optional)", storyPlaceholder: "Write about the moment, their expression, or how it felt.", storyWillBeSeparate: "Stories with multiple selected photos or videos stay as separate memory entries.", moodUnavailable: "The existing private Mood Journal is currently available for memorial pets only.", privateMoodOnly: "This goes into the owner-only private Mood Journal. Only today's written note can be saved here.", favorite: "Save as a favorite memory", save: "Save Memory", savedWithDetailWarning: "Memory saved, but some extra details could not be updated.", detailWarning: "The memory was saved, but some extra details could not be updated. Check it in Memories.", errors: { missing: "Add a memory, photo, or video before saving.", unsupported: "A file or detail is unsupported. Check the file type, count, size, duration, or entered text.", upload: "The memory could not be saved. Please try again.", network: "The connection failed before the memory could be saved. Check your network and try again.", moodUnavailable: "The private Mood Journal is currently supported only for memorial pets.", moodDetails: "The private Mood Journal stores only today's written note. Remove any media, title, location, or favorite selection and set the date to today, or choose another record type." },
} as const;
