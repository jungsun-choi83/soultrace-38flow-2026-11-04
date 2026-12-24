"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { PetContextSelector, type PetContextOption } from "@/components/pet-context-selector";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { useWithBack } from "@/components/storybook/story-back";
import { useLocale } from "@/components/locale-provider";
import { letterPathForLifeStatus, type LifeStatus } from "@/lib/pet-first-archive";
import { memoryRecordHref, moodJournalHref, polaroidHrefFromArchive } from "@/lib/memory-library";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyHomeHref, storyTabProps } from "@/lib/story-tabs";

const COPY = {
  en: {
    managePets: "Manage pets",
    keepsakes: "Create a keepsake",
    record: "Record today's memory",
    recordBody: "Save a photo, video, or a few words from today.",
    dailyLifeGrowth: "Daily Life & Growth Records",
    growthWeightVeterinary: "Growth · Weight · Veterinary Notes",
    moodJournal: "Today's Mood Journal",
  },
  ko: {
    managePets: "반려동물 관리",
    keepsakes: "추억을 작품으로 만들기",
    record: "오늘의 기억 기록하기",
    recordBody: "오늘의 사진과 영상, 짧은 이야기를 남겨보세요.",
    dailyLifeGrowth: "일상과 성장 기록",
    growthWeightVeterinary: "성장 · 몸무게 · 병원 메모",
    moodJournal: "오늘의 마음 일기 쓰기",
  },
} as const;

export function CreateHub({
  petId,
  pets,
  lifeStatus,
  signedIn,
}: {
  petId: string | null;
  pets: PetContextOption[];
  lifeStatus: LifeStatus;
  signedIn: boolean;
}) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const localCopy = COPY[lang === "en" ? "en" : "ko"];
  const withBack = useWithBack();
  const letterHref = petId
    ? letterPathForLifeStatus(lifeStatus, petId)
    : lifeStatus === "living"
      ? "/living"
      : lifeStatus === "memorial"
        ? "/memorial"
        : "/choose";
  const polaroidHref = petId ? polaroidHrefFromArchive(petId) : "/polaroid";
  const recordHref = petId ? memoryRecordHref(petId) : "/my/pets/new";
  const tabs = storyTabProps(copy, petId, signedIn, lifeStatus);

  return (
    <div className={`st-paper st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] !bg-none text-[#242720] ${lang === "ko" ? "break-keep" : ""}`}>
      <header className="sticky top-0 z-20 border-b border-[#e8e2d8] bg-[#f8f6f1]/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3">
          <Link href={storyHomeHref(petId, signedIn, lifeStatus)} className="st-headline shrink-0 text-xl tracking-tight text-[#283b30]">
            SoulTrace
          </Link>
          {petId ? (
            <div className="min-w-0 max-w-[68%] shrink-0">
              <PetContextSelector
                variant="header"
                pets={pets}
                selectedPetId={petId}
                statusLabels={{ living: copy.living, memorial: copy.memorial, unspecified: copy.unspecified }}
                selectedLabel={lang === "en" ? "Current pet" : "현재 반려동물"}
                manageLabel={localCopy.managePets}
                manageHref={`/my/pets?pet=${encodeURIComponent(petId)}`}
                hrefFor={(pet) => {
                  const params = new URLSearchParams({ pet: pet.petId });
                  if (pet.lifeStatus === "living" || pet.lifeStatus === "memorial") params.set("branch", pet.lifeStatus);
                  return `/create?${params.toString()}`;
                }}
              />
            </div>
          ) : null}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 pb-8 pt-5">
        <section aria-labelledby="create-title">
          <h1 id="create-title" className="st-headline text-2xl leading-tight text-[#283b30]">{copy.createTitle}</h1>
          <p className="mt-1 text-sm leading-6 text-[#70766c]">{copy.createBody}</p>
        </section>

        <Link
          href={withBack(recordHref)}
          className="group flex min-h-[88px] items-center justify-between gap-4 rounded-2xl border border-[#526447] bg-white px-4 py-3.5 shadow-[0_8px_28px_-22px_rgba(39,55,43,.45)] transition-colors hover:bg-[#f5f7f1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]"
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#526447] text-white">
              <CameraIcon />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-semibold text-[#2f352d]">{localCopy.record}</span>
              <span className="mt-0.5 block text-sm leading-5 text-[#686f64]">{localCopy.recordBody}</span>
            </span>
          </span>
          <ChevronIcon className="size-5 shrink-0 text-[#526447] transition-transform group-hover:translate-x-0.5" />
        </Link>

        <section aria-labelledby="keepsake-title">
          <h2 id="keepsake-title" className="mb-2.5 text-base font-semibold text-[#2f352d]">{localCopy.keepsakes}</h2>
          <div className="grid grid-cols-2 gap-3">
            <CreateActionCard
              href={withBack(letterHref)}
              icon={<LetterIcon />}
              iconTone="sage"
              title={copy.createLetterTitle}
              body={copy.createLetterBody}
            />
            <CreateActionCard
              href={withBack(polaroidHref)}
              icon={<PolaroidIcon />}
              iconTone="sand"
              title={copy.createPolaroidTitle}
              body={copy.createPolaroidBody}
            />
          </div>
        </section>

        <section aria-labelledby="daily-life-growth-title">
          <h2 id="daily-life-growth-title" className="mb-2.5 text-base font-semibold text-[#2f352d]">{localCopy.dailyLifeGrowth}</h2>
          <div className="overflow-hidden rounded-xl border border-[#e5dfd3] bg-[#f3efe6] divide-y divide-[#e5dfd3]">
            <Link
              href={withBack(recordHref)}
              className="group flex min-h-12 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#e9e3d7] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#526447]"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm text-[#2f352d]">
                <GrowthIcon />
                <span className="truncate">{localCopy.growthWeightVeterinary}</span>
              </span>
              <PlusIcon className="size-4 shrink-0 text-[#77786f] transition-transform group-hover:scale-110" />
            </Link>
            {/* Only memorial pets have a private journal; the recorder saves memories family can read. */}
            {petId && lifeStatus === "memorial" ? <Link
              href={withBack(moodJournalHref(petId))}
              className="group flex min-h-12 items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#e9e3d7] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#526447]"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm text-[#2f352d]">
                <MoodNoteIcon />
                <span className="truncate">{localCopy.moodJournal}</span>
              </span>
              <PlusIcon className="size-4 shrink-0 text-[#77786f] transition-transform group-hover:scale-110" />
            </Link> : null}
          </div>
        </section>
      </main>

      <StoryTabbar current="create" {...tabs} className="border-t border-[#e8e2d8] !bg-white" contentClassName="!max-w-md" />
    </div>
  );
}

function CreateActionCard({
  href,
  icon,
  iconTone,
  title,
  body,
}: {
  href: string;
  icon: ReactNode;
  iconTone: "sage" | "sand";
  title: string;
  body: string;
}) {
  return (
    <Link
      href={href}
      className="group flex min-h-40 flex-col justify-between gap-4 rounded-2xl border border-[#e5dfd3] bg-white p-4 transition-colors hover:bg-[#f5f7f1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]"
    >
      <span className={`flex size-10 items-center justify-center rounded-full ${iconTone === "sage" ? "bg-[#e8eddf] text-[#526447]" : "bg-[#f3e8d7] text-[#705a42]"}`}>
        {icon}
      </span>
      <span>
        <span className="block text-sm font-semibold leading-5 text-[#2f352d]">{title}</span>
        <span className="mt-1 block text-xs leading-5 text-[#686f64]">{body}</span>
      </span>
    </Link>
  );
}

function CameraIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7.5h3l1.4-2h7.2l1.4 2h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

function LetterIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="m4.5 7 7.5 6 7.5-6" />
    </svg>
  );
}

function PolaroidIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 3.5h12a1.5 1.5 0 0 1 1.5 1.5v14H4.5V5A1.5 1.5 0 0 1 6 3.5Z" />
      <path d="M4.5 15h15M8 18h8" />
      <circle cx="12" cy="9" r="3" />
    </svg>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

function GrowthIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 text-[#526447]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5h16M5 17V6" />
      <path d="m7 15 3.5-3.5 2.7 2.2L19 8" />
      <path d="M15.5 8H19v3.5" />
    </svg>
  );
}

function MoodNoteIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 text-[#705a42]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7" />
      <path d="M8 8h5M8 12h4" />
      <path d="m15 16 4.5-4.5 2 2L17 18h-2z" />
    </svg>
  );
}

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
