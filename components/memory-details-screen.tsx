"use client";

import { BackFromUrlLink, useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { useLocale } from "@/components/locale-provider";
import { authEntryPath } from "@/lib/auth-redirect";
import { isMoodJournalItem, letterHrefForPet, memoriesTimelineHref, memoryDetailHref, polaroidHrefFromArchive, type MemoryLibraryItem } from "@/lib/memory-library";
import { petFirstCopy, timelineDay } from "@/lib/pet-first-archive";
import type { PetProfile } from "@/lib/pet-first-archive-data";
import { storyTabProps } from "@/lib/story-tabs";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

type LoadState = "loading" | "ready" | "missing" | "unavailable" | "login";

const COPY = {
  ko: {
    title: "추억 상세", back: "여정으로 돌아가기", share: "공유하기", edit: "편집", save: "저장", cancel: "취소",
    currentPet: "함께한 아이", favorite: "즐겨찾기", addFavorite: "즐겨찾기 추가", removeFavorite: "즐겨찾기 해제",
    written: "글로 남긴 추억", noTitle: "제목 없는 추억", date: "날짜", location: "장소", story: "이야기",
    createLetter: "편지 만들기", createPolaroid: "이 추억으로 폴라로이드 만들기",
    loading: "추억을 불러오고 있어요.", missing: "이 추억을 찾을 수 없어요.", unavailable: "추억을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
    signIn: "다시 로그인", copied: "추억 링크를 복사했어요.", shared: "공유 메뉴를 열었어요.", shareFailed: "공유할 수 없었어요. 다시 시도해 주세요.",
    saveFailed: "변경 내용을 저장하지 못했어요. 다시 시도해 주세요.", saved: "변경 내용을 저장했어요.", video: "영상", photo: "사진",
    editTitle: "추억 제목", editStory: "추억 이야기", editDate: "날짜", editPlace: "장소",
  },
  en: {
    title: "Memory Details", back: "Back to Journey", share: "Share", edit: "Edit", save: "Save", cancel: "Cancel",
    currentPet: "Memory with", favorite: "Favorite", addFavorite: "Add to favorites", removeFavorite: "Remove from favorites",
    written: "Written memory", noTitle: "Untitled memory", date: "Date", location: "Location", story: "Story",
    createLetter: "Create a Letter", createPolaroid: "Create a Polaroid from This Memory",
    loading: "Loading this memory.", missing: "This memory could not be found.", unavailable: "This memory could not be loaded. Please try again.",
    signIn: "Sign in again", copied: "Memory link copied.", shared: "Share menu opened.", shareFailed: "Could not share this memory. Please try again.",
    saveFailed: "Changes could not be saved. Please try again.", saved: "Changes saved.", video: "Video", photo: "Photo",
    editTitle: "Memory title", editStory: "Memory story", editDate: "Date", editPlace: "Location",
  },
} as const;

export function MemoryDetailsScreen({ pet, entryId }: { pet: PetProfile; entryId: string }) {
  const { lang } = useLocale();
  const copy = COPY[lang === "en" ? "en" : "ko"];
  const generalCopy = petFirstCopy(lang);
  const searchParams = useSearchParams();
  const withBack = useWithBack();
  const [state, setState] = useState<LoadState>("loading");
  const [item, setItem] = useState<MemoryLibraryItem | null>(null);
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const canEdit = pet.access !== "family" && Boolean(item?.deletable);

  useEffect(() => {
    let cancelled = false;
    async function loadMemory() {
      try {
        const response = await fetch(`/api/my/pets/${encodeURIComponent(pet.petId)}/memories?scope=all`, { cache: "no-store" });
        if (cancelled) return;
        if (response.status === 401) { setState("login"); return; }
        if (!response.ok) { setState("unavailable"); return; }
        const body = await response.json() as { timeline?: MemoryLibraryItem[] };
        const result = (body.timeline ?? []).find((entry) => entry.entryId === entryId && !isMoodJournalItem(entry));
        if (!result) { setState("missing"); return; }
        setItem(result);
        setActiveAssetId(result.assets[0]?.assetId ?? null);
        setState("ready");
      } catch {
        if (!cancelled) setState("unavailable");
      }
    }
    void loadMemory();
    return () => { cancelled = true; };
  }, [entryId, pet.petId]);

  const activeAsset = item?.assets.find((asset) => asset.assetId === activeAssetId) ?? item?.assets[0] ?? null;
  const imageAssets = item?.assets.filter((asset) => asset.contentType.startsWith("image/")) ?? [];
  const tabProps = storyTabProps(generalCopy, pet.petId, true, pet.lifeStatus);
  const returnRoute = searchParams.get("back") ?? "";
  const currentTab = pet.lifeStatus === "memorial" && returnRoute.includes("view=timeline") ? "journey" : "memories";
  const journeyHref = memoriesTimelineHref(pet.petId, pet.lifeStatus === "memorial" ? "memorial" : "living");
  const typeLabel = activeAsset?.contentType.startsWith("video/") ? copy.video : activeAsset ? copy.photo : copy.written;

  async function toggleFavorite() {
    if (!item || !canEdit || saving) return;
    const favorite = !item.favorite;
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(pet.petId)}/memories`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ entryId, favorite }),
      });
      if (!response.ok) throw new Error("favorite");
      setItem((current) => current ? { ...current, favorite } : current);
      setNotice(copy.saved);
    } catch {
      setNotice(copy.saveFailed);
    } finally {
      setSaving(false);
    }
  }

  async function shareMemory() {
    if (!item) return;
    setNotice("");
    const title = item.title?.trim() || copy.noTitle;
    const text = [title, item.story?.trim()].filter(Boolean).join("\n\n");
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url: window.location.href });
        setNotice(copy.shared);
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${text}\n\n${window.location.href}`);
        setNotice(copy.copied);
        return;
      }
      setNotice(copy.shareFailed);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setNotice(copy.shareFailed);
    }
  }

  return (
    <div className={`st-paper st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] !bg-none text-[#2F352D] ${lang === "ko" ? "break-keep" : ""}`}>
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <BackFromUrlLink fallback={journeyHref} ariaLabel={copy.back} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-[#E5DFD3] bg-white text-[#2F352D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]"><BackIcon /></BackFromUrlLink>
            <h1 className="st-headline truncate text-lg text-[#2F352D] sm:text-xl">{copy.title}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" aria-label={copy.share} onClick={() => void shareMemory()} disabled={state !== "ready"} className="inline-flex size-10 items-center justify-center rounded-full border border-[#E5DFD3] bg-white text-[#2F352D] disabled:opacity-50"><ShareIcon /></button>
            {canEdit && item ? <Link href={withBack(`${memoryDetailHref(pet.petId, item.entryId)}/edit`)} className="inline-flex min-h-10 items-center rounded-full border border-[#E5DFD3] bg-white px-3 text-xs font-semibold text-[#2F352D]">{copy.edit}</Link> : null}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-5 pb-8 pt-4 sm:px-6">
        {state === "loading" ? <p className="rounded-xl border border-[#E5DFD3] bg-white px-4 py-5 text-sm text-[#5E6058]">{copy.loading}</p> : null}
        {state === "missing" ? <p role="status" className="rounded-xl border border-[#E5DFD3] bg-white px-4 py-5 text-sm text-[#5E6058]">{copy.missing}</p> : null}
        {state === "unavailable" ? <p role="alert" className="rounded-xl border border-[#E5DFD3] bg-white px-4 py-5 text-sm text-[#5E6058]">{copy.unavailable}</p> : null}
        {state === "login" ? <Link href={authEntryPath(`/my/pets/${encodeURIComponent(pet.petId)}/memories/${encodeURIComponent(entryId)}`)} className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#526447] px-4 text-sm font-semibold text-white">{copy.signIn}</Link> : null}

        {item ? <>
          {activeAsset ? <figure className="flex justify-center">
            {activeAsset.contentType.startsWith("video/") ? <div className="inline-flex max-w-full overflow-hidden rounded-xl border border-[#E5DFD3] bg-white p-2 shadow-sm"><video key={activeAsset.assetId} src={activeAsset.url} poster={activeAsset.posterUrl} controls playsInline preload="metadata" className="max-h-[72svh] max-w-full rounded-lg bg-[#2F352D] object-contain" /></div> : <a href={activeAsset.displayUrl ?? activeAsset.url} target="_blank" rel="noreferrer" aria-label={lang === "ko" ? "사진 크게 보기" : "Open photo full size"} className="inline-flex w-fit max-w-full items-center justify-center rounded-xl border border-[#E5DFD3] bg-white p-[7px] shadow-sm"><img src={activeAsset.displayUrl ?? activeAsset.url} alt={item.title?.trim() || pet.petName} className="block h-auto max-h-[460px] w-auto max-w-full rounded-lg object-contain" /></a>}
            {item.assets.length > 1 ? <figcaption className="mt-2 flex gap-2 overflow-x-auto pb-1">{item.assets.map((asset) => <button key={asset.assetId} type="button" aria-pressed={asset.assetId === activeAsset.assetId} onClick={() => setActiveAssetId(asset.assetId)} className={`relative size-16 shrink-0 overflow-hidden rounded-lg border-2 bg-[#E9E3D7] ${asset.assetId === activeAsset.assetId ? "border-[#526447]" : "border-transparent"}`}>{asset.contentType.startsWith("video/") ? asset.posterUrl ? <img src={asset.posterUrl} alt="" className="size-full object-cover"/> : <VideoIcon/> : <img src={asset.thumbUrl ?? asset.url} alt="" className="size-full object-cover"/>}</button>)}</figcaption> : null}
          </figure> : <section aria-label={copy.written} className="rounded-xl border border-[#E5DFD3] bg-white px-5 py-7 sm:px-8"><p className="text-xs font-medium uppercase tracking-[0.12em] text-[#7B806F]">{copy.written}</p><p className="st-pen mt-4 whitespace-pre-wrap text-lg leading-8 text-[#3F493B]">{item.story || item.title || copy.written}</p></section>}

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[#526447]/25 bg-[#526447]/10 px-2.5 py-1 text-xs font-medium text-[#526447]">{copy.currentPet}: {pet.petName}</span>
              <span className="text-xs text-[#5E6058]">{journeyDate(timelineDay(item), lang)} · {typeLabel}{item.place ? ` · ${item.place}` : ""}</span>
              {canEdit ? <button type="button" aria-label={item.favorite ? copy.removeFavorite : copy.addFavorite} aria-pressed={item.favorite} onClick={() => void toggleFavorite()} disabled={saving} className={`ml-auto inline-flex min-h-10 items-center gap-1.5 px-2 text-xs font-semibold ${item.favorite ? "text-[#526447]" : "text-[#77786F]"}`}><HeartIcon active={item.favorite}/>{item.favorite ? copy.favorite : copy.addFavorite}</button> : item.favorite ? <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-[#526447]"><HeartIcon active/>{copy.favorite}</span> : null}
            </div>

            {item.title ? <h2 className="st-headline text-2xl leading-tight text-[#2F352D] sm:text-[1.7rem]">{item.title}</h2> : null}
            {item.story ? <p className="max-w-prose whitespace-pre-wrap text-sm leading-7 text-[#5E6058]">{item.story}</p> : null}
            {!item.title && !item.story ? <p className="text-sm text-[#77786F]">{copy.noTitle}</p> : null}
          </section>

          {canEdit ? <div className="flex flex-col gap-2 border-t border-[#E5DFD3] pt-4">
            <Link href={withBack(letterHrefForPet(pet.lifeStatus, pet.petId))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#526447] px-4 text-sm font-semibold text-white"><LetterIcon/>{copy.createLetter}</Link>
            {imageAssets[0] ? <Link href={withBack(polaroidHrefFromArchive(pet.petId, item.entryId, imageAssets[0].assetId))} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#E5DFD3] bg-white px-4 text-sm font-semibold text-[#2F352D]"><PolaroidIcon/>{copy.createPolaroid}</Link> : null}
          </div> : null}
        </> : null}
        {notice ? <p aria-live="polite" className="text-center text-xs text-[#5E6058]">{notice}</p> : null}
      </main>
      <StoryTabbar current={currentTab} {...tabProps} className="border-t border-[#E5DFD3] !bg-white" contentClassName="!max-w-md" />
    </div>
  );
}

function journeyDate(value: string, lang: "ko" | "en") {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(date);
}

function BackIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m14.5 5-7 7 7 7M8 12h12"/></svg>;
}

function ShareIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.5M8.2 13.2l7.6 4.5"/></svg>;
}

function HeartIcon({ active }: { active: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20.8 8.7c0 5.2-8.8 10.2-8.8 10.2S3.2 13.9 3.2 8.7a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z"/></svg>;
}

function LetterIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>;
}

function PolaroidIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 16h18"/><circle cx="8" cy="8" r="1.4"/><path d="m5 14 5-4 3 3 3-4 3 5"/></svg>;
}

function VideoIcon() {
  return <span aria-hidden="true" className="flex size-full items-center justify-center bg-[#2F352D] text-white"><svg viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="m9 6 10 6-10 6z"/></svg></span>;
}
