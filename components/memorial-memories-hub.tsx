"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/components/locale-provider";
import { PetContextSelector } from "@/components/pet-context-selector";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { useWithBack } from "@/components/storybook/story-back";
import type { MemoriesPet } from "@/components/memories-archive";
import { petHomeHref } from "@/lib/entry-branch";
import { formatHomeMemoryDate, homeMemoryPreviewTitle } from "@/lib/home-memory-preview";
import {
  letterHrefForPet,
  memorialJourneyHref,
  memorialSpaceHref,
  memoriesCategoryHref,
  memoryDetailHref,
  moodJournalHref,
  polaroidHrefFromArchive,
  type MemoryLibraryItem,
} from "@/lib/memory-library";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";

type HubMemory = Pick<MemoryLibraryItem, "entryId" | "kind" | "title" | "story" | "happenedOn" | "createdAt" | "favorite" | "assets">;

type HubData = { timeline?: HubMemory[] };

const COPY = {
  ko: {
    title: "추억",
    favorites: "다시 꺼내 보는 추억",
    viewAll: "모두 보기",
    photos: "사진 · 영상",
    mediaCount: (count: number) => `${count.toLocaleString("ko-KR")}개의 추억`,
    mediaCountEmpty: "저장된 사진과 영상이 없어요",
    journey: "추억 여정",
    journeyBody: "아이의 기록을 시간순으로 보기",
    hall: "추모관",
    hallBody: "소중한 기억을 모아 둔 공간",
    journal: "마음 기록",
    journalBody: "오늘, 아이에게 들려주고 싶은 이야기",
    create: "저장된 추억으로 만들기",
    letter: "편지 만들기",
    letterBody: "아이에게 전하는 마음",
    polaroid: "폴라로이드 만들기",
    polaroidBody: "저장된 사진으로 추억 한 장 만들기",
    noFavorite: "아직 즐겨찾기에 추가된 추억이 없어요.",
    loading: "추억을 불러오는 중…",
    unavailable: "추억을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
    unknownDate: "날짜 정보 없음",
    photo: "사진",
    video: "영상",
    text: "기록",
    currentPet: "현재 아이",
    managePets: "아이 전환 · 관리",
    choosePet: "아이 선택",
  },
  en: {
    title: "Memories",
    favorites: "Memories to revisit",
    viewAll: "View All · Journey",
    photos: "Photos & Videos",
    mediaCount: (count: number) => `${count.toLocaleString("en-US")} saved ${count === 1 ? "item" : "items"}`,
    mediaCountEmpty: "No saved photos or videos yet",
    journey: "Memory Journey",
    journeyBody: "Browse the timeline together",
    hall: "Memorial Hall",
    hallBody: "A space for the moments you keep close",
    journal: "Mood Journal",
    journalBody: "A private place for what is on your heart",
    create: "Create from saved memories",
    letter: "Create a Letter",
    letterBody: "A note for your companion",
    polaroid: "Create a Polaroid",
    polaroidBody: "Keep a picture made from a saved photo",
    noFavorite: "There are no favorite memories yet.",
    loading: "Loading memories…",
    unavailable: "Memories could not be loaded. Please try again in a moment.",
    unknownDate: "Date not available",
    photo: "Photo",
    video: "Video",
    text: "Memory",
    currentPet: "Current pet",
    managePets: "Switch · Manage pets",
    choosePet: "Choose a pet",
  },
} as const;

export function MemorialMemoriesHub({ pets, selectedPetId, viewerKey }: { pets: MemoriesPet[]; selectedPetId: string; viewerKey: string }) {
  const { lang } = useLocale();
  const en = lang === "en";
  const copy = COPY[en ? "en" : "ko"];
  const storyCopy = petFirstCopy(lang);
  const pet = pets.find((item) => item.petId === selectedPetId) ?? null;
  const shared = pet?.access === "family";
  const [memories, setMemories] = useState<HubMemory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const withBack = useWithBack();

  const load = useCallback(async (signal: AbortSignal) => {
    if (!pet) {
      setMemories([]);
      setLoading(false);
      setLoadError(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(pet.petId)}/memories?scope=all`, { cache: "no-store", signal });
      if (!response.ok) throw new Error("memories_unavailable");
      const payload = await response.json() as HubData;
      if (signal.aborted) return;
      setMemories((payload.timeline ?? []).map((item) => ({ ...item, favorite: Boolean(item.favorite), assets: item.assets ?? [] })));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMemories([]);
      setLoadError(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [pet]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, viewerKey]);

  const petId = pet?.petId ?? selectedPetId;
  const journeyHref = memorialJourneyHref(petId);
  const mediaHref = memoriesCategoryHref(petId, "photo", "memorial");
  const mediaCount = memories.reduce((count, item) => count + item.assets.filter((asset) => asset.contentType.startsWith("image/") || asset.contentType.startsWith("video/")).length, 0);
  const favorite = memories.filter((item) => item.favorite).sort((left, right) => memoryTime(right) - memoryTime(left))[0] ?? null;
  const favoriteDate = favorite ? formatHomeMemoryDate(favorite, en ? "en" : "ko") : null;
  const favoriteTitle = favorite ? homeMemoryPreviewTitle(favorite, en ? "en" : "ko") : null;
  const favoriteAsset = favorite?.assets.find((asset) => asset.contentType.startsWith("image/") || asset.contentType.startsWith("video/")) ?? null;
  const letterHref = pet ? withBack(letterHrefForPet(pet.lifeStatus, pet.petId)) : "/memorial";
  const polaroidHref = pet ? withBack(polaroidHrefFromArchive(pet.petId)) : "/polaroid";
  const hallHref = pet ? memorialSpaceHref(pet.petId) : "/memorial-space";

  return (
    <div data-testid="memorial-memories-hub" className={`st-paper st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] text-[#2F352D] ${en ? "" : "break-keep"}`}>
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
          <h1 className="st-headline min-w-0 text-xl text-[#2F352D]">{copy.title}</h1>
          <PetContextSelector
            variant="header"
            pets={pets}
            selectedPetId={pet?.petId ?? null}
            statusLabels={{ living: en ? "Living with me" : "함께 살고 있어요", memorial: en ? "In memory" : "기억 속에 있어요", unspecified: en ? "Status not set" : "상태 확인 필요" }}
            selectedLabel={copy.currentPet}
            emptyLabel={copy.choosePet}
            manageLabel={copy.managePets}
            manageHref={`/my/pets?pet=${encodeURIComponent(petId)}`}
            hrefFor={(choice) => petHomeHref(choice.petId, choice.lifeStatus)}
          />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-5 pb-24 pt-4">
        <section className="flex flex-col gap-2" aria-labelledby="memorial-hub-favorites">
          <div className="flex items-center justify-between gap-3">
            <h2 id="memorial-hub-favorites" className="st-headline text-base text-[#2F352D]">{copy.favorites}</h2>
            <Link href={withBack(journeyHref)} className="shrink-0 text-xs font-medium text-[#756580] underline decoration-[#A397AF] underline-offset-4">{copy.viewAll}</Link>
          </div>
          {favorite ? (
            <Link href={withBack(memoryDetailHref(petId, favorite.entryId))} className="flex min-h-[84px] items-center gap-3 rounded-xl border border-[#D3C9DC] bg-[#EEE9F1] p-2 transition hover:bg-[#E8E1ED] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
              {favoriteAsset ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={favoriteAsset.thumbUrl ?? favoriteAsset.posterUrl ?? favoriteAsset.url} alt="" className="size-16 shrink-0 rounded-md border border-[#D3C9DC] object-cover" />
              ) : <span className="grid size-16 shrink-0 place-items-center rounded-md border border-[#D3C9DC] bg-white text-[#756580]"><MemoryIcon kind={favorite.kind} /></span>}
              <span className="min-w-0 flex-1"><span className="block text-[11px] font-medium text-[#756580]">{favorite.kind === "photo" ? copy.photo : favorite.kind === "video" ? copy.video : copy.text}</span><span className="mt-0.5 block truncate text-sm font-semibold text-[#372B46]">{favoriteTitle}</span><span className="mt-0.5 block text-xs tabular-nums text-[#5E6058]">{favoriteDate ?? copy.unknownDate}</span></span>
              <ChevronIcon />
            </Link>
          ) : <div className="flex min-h-[76px] items-center rounded-xl border border-[#D3C9DC] bg-[#EEE9F1] px-4 text-sm leading-5 text-[#5E6058]">{loading ? copy.loading : loadError ? copy.unavailable : copy.noFavorite}</div>}
        </section>

        <section className="grid grid-cols-2 items-stretch gap-2" aria-label={en ? "Memorial shortcuts" : "추억 바로가기"}>
          <Link href={withBack(mediaHref)} className="flex min-h-[104px] flex-col justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-white p-3 transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
            <span className="grid size-9 place-items-center rounded-full bg-[#EEE9F1] text-[#756580]"><PhotoIcon /></span>
            <span><span className="block text-sm font-semibold text-[#2F352D]">{copy.photos}</span><span className="mt-0.5 block text-xs tabular-nums text-[#5E6058]">{loading ? copy.loading : mediaCount ? copy.mediaCount(mediaCount) : copy.mediaCountEmpty}</span></span>
          </Link>
          {!shared ? <Link href={withBack(hallHref)} className="flex min-h-[104px] flex-col justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-white p-3 transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
            <span className="grid size-9 place-items-center rounded-full bg-[#EEE9F1] text-[#756580]"><LotusIcon /></span>
            <span><span className="block text-sm font-semibold text-[#2F352D]">{copy.hall}</span><span className="mt-0.5 block text-xs leading-5 text-[#5E6058]">{copy.hallBody}</span></span>
          </Link> : <Link href={withBack(journeyHref)} className="flex min-h-[104px] flex-col justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-white p-3 text-[#5E6058] transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
            <span className="grid size-9 place-items-center rounded-full bg-[#EEE9F1] text-[#756580]"><MemoryIcon kind="text" /></span>
            <span><span className="block text-sm font-semibold text-[#2F352D]">{copy.journey}</span><span className="mt-0.5 block text-xs leading-5">{copy.journeyBody}</span></span>
          </Link>}
        </section>

        {!shared && pet?.lifeStatus === "memorial" ? <Link href={withBack(moodJournalHref(pet.petId))} className="flex min-h-[68px] items-center justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-white p-3 transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
          <span className="flex min-w-0 items-center gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#EEE9F1] text-[#756580]"><JournalIcon /></span><span className="min-w-0"><span className="block text-sm font-semibold text-[#2F352D]">{copy.journal}</span><span className="mt-0.5 block truncate text-xs text-[#5E6058]">{copy.journalBody}</span></span></span><ChevronIcon />
        </Link> : null}

        {!shared && pet?.lifeStatus === "memorial" ? <section aria-labelledby="memorial-hub-create">
          <h2 id="memorial-hub-create" className="mb-2 scroll-mt-24 text-sm font-semibold text-[#2F352D]">{copy.create}</h2>
          <div className="overflow-hidden rounded-xl border border-[#D3C9DC] bg-[#F3EFE6] divide-y divide-[#D3C9DC]">
            <CreateAction href={letterHref} title={copy.letter} body={copy.letterBody} icon="letter" />
            <CreateAction href={polaroidHref} title={copy.polaroid} body={copy.polaroidBody} icon="polaroid" />
          </div>
        </section> : null}
      </main>

      <StoryTabbar current="memories" {...storyTabProps(storyCopy, petId, true, pet?.lifeStatus ?? "memorial")} className="border-t border-[#E5DFD3] !bg-white" contentClassName="!max-w-md" />
    </div>
  );
}

function memoryTime(item: HubMemory): number {
  const date = Date.parse(item.happenedOn || item.createdAt);
  return Number.isFinite(date) ? date : 0;
}

function CreateAction({ href, title, body, icon }: { href: string; title: string; body: string; icon: "letter" | "polaroid" }) {
  return <Link href={href} className="flex min-h-[58px] items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#756580]">
    <span className="flex min-w-0 items-center gap-2.5"><span className="text-[#756580]">{icon === "letter" ? <LetterIcon /> : <PhotoIcon />}</span><span className="min-w-0"><span className="block text-sm font-semibold text-[#2F352D]">{title}</span><span className="mt-0.5 block truncate text-xs text-[#5E6058]">{body}</span></span></span><ChevronIcon />
  </Link>;
}

function ChevronIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-[#756580]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>;
}

function PhotoIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="m4 17 5-5 3 3 2-2 6 5" /></svg>;
}

function LotusIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20c-4.5 0-7.8-2.5-8.7-6.1C7.2 12.8 10.1 14.2 12 20Zm0 0c4.5 0 7.8-2.5 8.7-6.1-3.9-1.1-6.8.3-8.7 6.1Zm0-1c-2.4-3.3-2.6-6.7 0-10 2.6 3.3 2.4 6.7 0 10Zm-1.3-6.2C8.1 10.5 7 7.6 8.7 4.5c3.2 1.5 4.5 4.1 2 8.3Zm2.6 0c2.6-2.3 3.7-5.2 2-8.3-3.2 1.5-4.5 4.1-2 8.3Z" /></svg>;
}

function JournalIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H20v18H7.5A2.5 2.5 0 0 1 5 17.5z" /><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H20M9 7h7M9 10h7" /></svg>;
}

function LetterIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>;
}

function MemoryIcon({ kind }: { kind: "photo" | "video" | "text" }) {
  return kind === "text" ? <JournalIcon /> : kind === "video" ? <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3z" /></svg> : <PhotoIcon />;
}
