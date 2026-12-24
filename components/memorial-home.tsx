"use client";

import Link from "next/link";
import { useLocale } from "@/components/locale-provider";
import { useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { PetContextSelector } from "@/components/pet-context-selector";
import { petHomeHref, petsOnBranch } from "@/lib/entry-branch";
import { formatHomeMemoryDate, homeMemoryPreviewTitle, recentMemoriesForPet } from "@/lib/home-memory-preview";
import { memorialSpaceHref, memoriesHref, memoriesMonthHref, memoryDetailHref, memoryRecordHref, moodJournalHref } from "@/lib/memory-library";
import type { HomePet, HomeRecent } from "@/lib/pet-first-archive-data";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";
import { settingsPagePath } from "@/lib/pet-family";

const COPY = {
  ko: {
    title: "우리의 이야기는 여기에 남아 있어요",
    memorial: "기억 공간",
    revisit: "우리의 추억 다시 보기",
    firstMet: "입양일",
    dateMissing: "아직 입양일이 등록되지 않았어요",
    memories: "다시 꺼내 보는 기억",
    seeAll: "모든 추억 보기",
    addMemory: "오늘의 추억 남기기",
    addMemoryBody: "사진, 영상 또는 짧은 이야기를 기록해 보세요.",
    noMemories: "아직 저장된 추억이 없어요. 함께한 순간을 하나씩 남겨 보세요.",
    photos: "사진 · 영상",
    hall: "추모관",
    journal: "마음 기록",
    journalBody: "오늘 마음에 남은 이야기를 적어 보세요.",
    create: "추억으로 편지와 폴라로이드 만들기",
    noMemorial: "아직 추억 공간에 등록된 아이가 없어요.",
    noMemorialBody: "다른 아이를 선택하거나 추억 공간을 만들 수 있어요.",
    empty: "먼저 아이를 등록해 추억을 간직할 공간을 만들어 보세요.",
    addPet: "아이 등록하기",
    choosePet: "아이 선택",
    managePets: "아이 전환 · 관리",
    currentPet: "현재 아이",
    settings: "설정",
    unknownDate: "날짜 정보 없음",
    photo: "사진 기록",
    video: "영상 기록",
    written: "글 기록",
  },
  en: {
    title: "Our story stays here",
    memorial: "Memorial space",
    revisit: "Revisit our memories",
    firstMet: "Adoption date",
    dateMissing: "No adoption date has been saved yet",
    memories: "Memories we return to",
    seeAll: "See all memories",
    addMemory: "Keep a memory from today",
    addMemoryBody: "Save a photo, video, or a few words.",
    noMemories: "There are no saved memories yet. Keep a moment you shared here.",
    photos: "Photos & videos",
    hall: "Memorial Space",
    journal: "Mood Journal",
    journalBody: "Write down what is on your heart today.",
    create: "Make a letter or Polaroid from a memory",
    noMemorial: "There is no pet in the memorial space yet.",
    noMemorialBody: "Choose another pet or create a memorial profile.",
    empty: "Add your pet to begin keeping your memories together.",
    addPet: "Add a pet",
    choosePet: "Choose a pet",
    managePets: "Switch · Manage pets",
    currentPet: "Current pet",
    settings: "Settings",
    unknownDate: "Date not available",
    photo: "Photo memory",
    video: "Video memory",
    written: "Written memory",
  },
} as const;

export function MemorialHome({
  signedIn,
  pets,
  recent,
  selectedPetId = null,
}: {
  signedIn: boolean;
  pets: HomePet[];
  recent: HomeRecent[];
  selectedPetId?: string | null;
}) {
  const { lang } = useLocale();
  const en = lang === "en";
  const copy = COPY[en ? "en" : "ko"];
  const tabs = petFirstCopy(lang);
  const memorialPets = petsOnBranch(pets, "memorial", selectedPetId);
  const selected = memorialPets.find((pet) => pet.petId === selectedPetId) ?? memorialPets.find((pet) => pet.lifeStatus === "memorial") ?? null;
  const petId = selected?.petId ?? null;
  const homeStatus = selected?.lifeStatus === "unspecified" ? "unspecified" : "memorial";
  const withBack = useWithBack();
  const shared = selected?.access === "family";
  const albumHref = petId ? memoriesMonthHref(petId, null, "memorial") : "/memories?branch=memorial";
  const memoriesHubHref = memoriesHref(petId, "memorial");
  const recordHref = petId ? memoryRecordHref(petId) : "/my/pets/new?status=memorial";
  const createHref = selected?.lifeStatus === "memorial"
    ? withBack(`${memoriesHubHref}#memorial-hub-create`)
    : withBack(petId ? `/create?pet=${encodeURIComponent(petId)}&branch=memorial` : "/create?branch=memorial");
  const petMemories = recentMemoriesForPet(recent, petId)
    .slice()
    .sort((left, right) => previewTime(right.happenedOn || right.createdAt) - previewTime(left.happenedOn || left.createdAt))
    .slice(0, 2);
  const memorialPetHref = selected?.lifeStatus === "memorial" ? memorialSpaceHref(selected.petId) : null;
  const dateText = selected?.adoptedOn ? formatProfileDate(selected.adoptedOn, en ? "en-US" : "ko-KR") : copy.dateMissing;
  const noPetInBranch = signedIn && pets.length > 0 && !selected;

  return (
    <div data-testid="memorial-home" className={`st-paper st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] text-[#2F352D] ${en ? "" : "break-keep"}`}>
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
          <Link href={petHomeHref(petId, homeStatus)} className="st-headline text-xl tracking-tight text-[#2F352D]">SoulTrace</Link>
          <div className="flex min-w-0 items-center gap-1.5">
            <PetContextSelector
              variant="header"
              pets={pets}
              selectedPetId={petId}
              statusLabels={{ living: tabs.living, memorial: tabs.memorial, unspecified: tabs.unspecified }}
              selectedLabel={copy.currentPet}
              emptyLabel={copy.choosePet}
              manageLabel={copy.managePets}
              manageHref={petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets"}
              hrefFor={(pet) => petHomeHref(pet.petId, pet.lifeStatus)}
            />
            {petId ? <Link href={settingsPagePath(petId)} aria-label={copy.settings} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[#5E6058] hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]"><SettingsIcon /></Link> : null}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-5 pb-8 pt-4">
        {!selected ? (
          <section className="rounded-2xl border border-[#D3C9DC] bg-[#EEE9F1] p-4">
            <h1 className="st-headline text-xl text-[#372B46]">{copy.noMemorial}</h1>
            <p className="mt-1 text-sm leading-6 text-[#5E6058]">{noPetInBranch ? copy.noMemorialBody : copy.empty}</p>
            <div className="mt-3 flex flex-col gap-2">
              {!noPetInBranch && signedIn ? <Link href={withBack("/my/pets/new?status=memorial")} className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#756580] px-4 text-sm font-semibold text-white">{copy.addPet}</Link> : null}
              {noPetInBranch ? <Link href={withBack("/my/pets?manage=1")} className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#756580] px-4 text-sm font-semibold text-white">{copy.managePets}</Link> : null}
              {!signedIn ? <Link href={withBack("/my/pets/new?status=memorial")} className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#756580] px-4 text-sm font-semibold text-white">{copy.addPet}</Link> : null}
            </div>
          </section>
        ) : (
          <>
            <section className="flex flex-col gap-4 rounded-2xl border border-[#D3C9DC] bg-[#EEE9F1] p-4 shadow-sm">
              <div className="flex items-center gap-4">
                <PetPortrait pet={selected} />
                <div className="min-w-0">
                  <span className="text-xs font-semibold tracking-wide text-[#756580]">{copy.memorial}</span>
                  <h1 className="st-headline mt-0.5 text-xl leading-snug text-[#372B46]">{copy.title}</h1>
                  <p className="mt-1 truncate text-sm text-[#5E6058]">{selected.petName}</p>
                </div>
              </div>
              <Link href={withBack(memoriesHubHref)} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#756580] px-4 text-sm font-semibold text-white transition hover:bg-[#675773] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#372B46]">
                <BookIcon />{copy.revisit}
              </Link>
            </section>

            <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-[#F3EFE6] px-4 py-3">
              <span className="flex min-w-0 items-center gap-2.5"><CalendarIcon /><span className="truncate text-sm font-semibold text-[#372B46]">{copy.firstMet} <span className="font-normal text-[#5E6058]">· {dateText}</span></span></span>
              {!shared && memorialPetHref ? <Link href={withBack(memorialPetHref)} className="shrink-0 text-xs font-medium text-[#756580] underline underline-offset-2">{copy.hall}</Link> : null}
            </div>

            <section aria-labelledby="memorial-recent-title" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <h2 id="memorial-recent-title" className="st-headline text-base text-[#2F352D]">{copy.memories}</h2>
                <Link href={albumHref} className="shrink-0 text-xs font-semibold text-[#756580] underline decoration-[#A397AF] underline-offset-4">{copy.seeAll}</Link>
              </div>
              {petMemories.length ? (
                <div className="overflow-hidden rounded-xl border border-[#D3C9DC] bg-white divide-y divide-[#E5DFD3]">
                  {petMemories.map((item) => <MemoryRow key={item.entryId} item={item} href={memoryDetailHref(item.petId, item.entryId)} title={homeMemoryPreviewTitle(item, en ? "en" : "ko")} date={formatHomeMemoryDate(item, en ? "en" : "ko")} labels={copy} />)}
                </div>
              ) : (
                <Link href={albumHref} className="rounded-xl border border-[#D3C9DC] bg-white px-4 py-4 text-sm leading-6 text-[#5E6058]">{copy.noMemories}</Link>
              )}
            </section>

            <section className="grid grid-cols-2 gap-2" aria-label={en ? "Memorial shortcuts" : "추억 공간 바로가기"}>
              <Shortcut href={albumHref} title={copy.photos} mark="photos" />
              {!shared && memorialPetHref ? <Shortcut href={withBack(memorialPetHref)} title={copy.hall} mark="hall" /> : <Shortcut href={albumHref} title={copy.seeAll} mark="hall" />}
            </section>

            {!shared ? <Link href={recordHref} className="flex min-h-[58px] items-center justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-[#EEE9F1] px-4 py-3 transition hover:bg-[#E8E1ED] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
              <span className="flex min-w-0 items-center gap-3"><span className="text-[#756580]"><PhotoIcon /></span><span className="min-w-0"><span className="block text-sm font-semibold text-[#372B46]">{copy.addMemory}</span><span className="mt-0.5 block truncate text-xs text-[#5E6058]">{copy.addMemoryBody}</span></span></span><ChevronIcon />
            </Link> : null}

            {!shared && selected.lifeStatus === "memorial" ? <Link href={moodJournalHref(selected.petId)} className="flex min-h-[68px] items-center gap-3 rounded-xl border border-[#D3C9DC] bg-white px-4 py-3 transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#EEE9F1] text-[#756580]"><JournalIcon /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-[#372B46]">{copy.journal}</span><span className="mt-0.5 block text-xs leading-5 text-[#5E6058]">{copy.journalBody}</span></span>
              <ChevronIcon />
            </Link> : null}

            {!shared ? <Link href={createHref} className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-[#F3EFE6] px-4 py-3 text-sm font-semibold text-[#372B46] transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
              <span className="flex items-center gap-2"><LetterIcon />{copy.create}</span><ChevronIcon />
            </Link> : null}
          </>
        )}
      </main>

      <StoryTabbar current="home" {...storyTabProps(tabs, petId, signedIn, homeStatus)} className="border-t border-[#E5DFD3] !bg-white" contentClassName="!max-w-md" />
    </div>
  );
}

function previewTime(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatProfileDate(value: string, locale: "en-US" | "ko-KR"): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  return Number.isFinite(parsed.getTime())
    ? new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }).format(parsed)
    : (locale === "en-US" ? "Date not available" : "날짜 정보 없음");
}

function PetPortrait({ pet }: { pet: HomePet }) {
  return pet.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={pet.avatarUrl} alt="" className="size-16 shrink-0 rounded-lg border border-[#D3C9DC] bg-white object-cover" />
  ) : (
    <span className="grid size-16 shrink-0 place-items-center rounded-lg border border-[#D3C9DC] bg-white text-[#756580]" aria-hidden="true"><PawIcon /></span>
  );
}

function MemoryRow({ item, href, title, date, labels }: { item: HomeRecent; href: string; title: string; date: string | null; labels: typeof COPY.en | typeof COPY.ko }) {
  const kind = item.kind === "photo" ? labels.photo : item.kind === "video" ? labels.video : labels.written;
  return (
    <Link href={href} className="flex min-h-[72px] items-center gap-3 px-3 py-2.5 transition hover:bg-[#FAF8F3] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#756580]">
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt="" className="size-14 shrink-0 rounded-md border border-[#D3C9DC] object-cover" />
      ) : (
        <span className="grid size-14 shrink-0 place-items-center rounded-md border border-[#D3C9DC] bg-[#EEE9F1] text-[#756580]" aria-hidden="true">{item.kind === "text" ? <JournalIcon /> : item.kind === "video" ? <VideoIcon /> : <PhotoIcon />}</span>
      )}
      <span className="min-w-0 flex-1"><span className="block text-[11px] font-semibold text-[#756580]">{kind}</span><span className="mt-0.5 block truncate text-sm font-semibold text-[#2F352D]">{title}</span><span className="mt-0.5 block text-xs tabular-nums text-[#5E6058]">{date ?? labels.unknownDate}</span></span>
      <ChevronIcon />
    </Link>
  );
}

function Shortcut({ href, title, mark }: { href: string; title: string; mark: "photos" | "hall" }) {
  return <Link href={href} className="flex min-h-[84px] flex-col justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-white p-3 transition hover:bg-[#EEE9F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]">
    <span className="grid size-9 place-items-center rounded-full bg-[#EEE9F1] text-[#756580]">{mark === "photos" ? <PhotoIcon /> : <LotusIcon />}</span>
    <span className="text-sm font-semibold text-[#372B46]">{title}</span>
  </Link>;
}

function ChevronIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 shrink-0 text-[#756580]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>;
}

function BookIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 7v14m0-14C9.8 5.2 6.8 4.8 3 6v13c3.8-1.2 6.8-.8 9 1m0-13c2.2-1.8 5.2-2.2 9-1v13c-3.8-1.2-6.8-.8-9 1" /></svg>;
}

function CalendarIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 text-[#756580]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 10h17" /><path d="M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" /></svg>;
}

function PhotoIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="m4 17 5-5 3 3 2-2 6 5" /></svg>;
}

function VideoIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3z" /></svg>;
}

function JournalIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H20v18H7.5A2.5 2.5 0 0 1 5 17.5z" /><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H20M9 7h7M9 10h7" /></svg>;
}

function LetterIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 text-[#756580]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>;
}

function LotusIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20c-4.5 0-7.8-2.5-8.7-6.1C7.2 12.8 10.1 14.2 12 20Zm0 0c4.5 0 7.8-2.5 8.7-6.1-3.9-1.1-6.8.3-8.7 6.1Zm0-1c-2.4-3.3-2.6-6.7 0-10 2.6 3.3 2.4 6.7 0 10Zm-1.3-6.2C8.1 10.5 7 7.6 8.7 4.5c3.2 1.5 4.5 4.1 2 8.3Zm2.6 0c2.6-2.3 3.7-5.2 2-8.3-3.2 1.5-4.5 4.1-2 8.3Z" /></svg>;
}

function PawIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-8" fill="currentColor"><ellipse cx="12" cy="15.5" rx="4.6" ry="3.6" /><ellipse cx="6.5" cy="9" rx="1.8" ry="2.2" /><ellipse cx="10" cy="6.5" rx="1.7" ry="2.1" /><ellipse cx="14" cy="6.5" rx="1.7" ry="2.1" /><ellipse cx="17.5" cy="9" rx="1.8" ry="2.2" /></svg>;
}

function SettingsIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1 1.7-1.7 2.9-2-.5a7.8 7.8 0 0 1-1.5.9l-.4 2h-3.4l-.4-2a7.8 7.8 0 0 1-1.5-.9l-2 .5-1.7-2.9 1-1.7a7.5 7.5 0 0 1 0-1.8l-1-1.7 1.7-2.9 2 .5a7.8 7.8 0 0 1 1.5-.9l.4-2h3.4l.4 2a7.8 7.8 0 0 1 1.5.9l2-.5 1.7 2.9-1 1.7a7.5 7.5 0 0 1 0 1.8Z" transform="translate(-1 -1) scale(1.08)" /></svg>;
}
