"use client";

import { useLocale } from "@/components/locale-provider";
import { useWithBack } from "@/components/storybook/story-back";
import { storyHomeHref } from "@/lib/story-tabs";
import { StoryBrandHeader } from "@/components/storybook/story-chrome";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { PetContextSelector } from "@/components/pet-context-selector";
import {
  entryHomePath,
  petsOnBranch,
} from "@/lib/entry-branch";
import { recentMemoriesForPet } from "@/lib/home-memory-preview";
import { memorialSpaceHref, memoriesHref, memoriesMonthHref } from "@/lib/memory-library";
import type { HomePet, HomeRecent } from "@/lib/pet-first-archive-data";
import { CLEAN_ART } from "@/lib/design-art";
import { POSE_ART } from "@/lib/pose-art";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";
import Link from "next/link";
import { settingsPagePath } from "@/lib/pet-family";

const COPY = {
  ko: {
    title: "우리 아이와 함께했던 소중한 순간들",
    lead: "소중했던 기억은 언제나 이곳에 있어요.",
    import: "우리 아이 추억 사진 가져오기",
    scenes: "언제든 다시 꺼내는 추억",
    more: "추억 더 보기",
    hallTitle: "추모관 들어가기",
    hallBody: "보고 싶을 때만 들어가요.",
    createTitle: "우리의 특별한 추억",
    createBody: "편지와 폴라로이드",
    monthTitle: "이번 달의 추억",
    monthBody: "사진을 날짜별로 살펴보세요.",
    other: "지금 함께 있는 아이",
    confirm: "상태 확인이 필요한 아이",
    pick: "프로필에서 확인",
  },
  en: {
    title: "The moments we shared",
    lead: "The memories you keep are here whenever you want them.",
    import: "Bring in photos of our pet",
    scenes: "Memories to open again",
    more: "See more",
    hallTitle: "Open the memorial space",
    hallBody: "Open only when you want to.",
    createTitle: "Our special memories",
    createBody: "Letter and polaroid",
    monthTitle: "This month",
    monthBody: "Look through photos by date.",
    other: "Pets who are here now",
    confirm: "Pets waiting for a status",
    pick: "Confirm on the profile",
  },
} as const;

const FALLBACK_SCENES = [CLEAN_ART.memorialHero, POSE_ART.shibaAutumn, POSE_ART.corgiHome];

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
  const copy = COPY[lang === "en" ? "en" : "ko"];
  const tabs = petFirstCopy(lang);
  const here = petsOnBranch(pets, "memorial", selectedPetId);
  const selected = here.find((pet) => pet.petId === selectedPetId) ?? here.find((pet) => pet.lifeStatus === "memorial") ?? null;
  const petId = selected?.petId ?? null;
  // An unset pet shown here keeps its own status for Home: never assumed memorial.
  const homeStatus = selected?.lifeStatus === "unspecified" ? "unspecified" : "memorial";
  const withBack = useWithBack();
  const memorialPetId = selected?.lifeStatus === "memorial" ? selected.petId : (here.find((pet) => pet.lifeStatus === "memorial")?.petId ?? null);
  const memories = recentMemoriesForPet(recent, petId);
  const photos = memories.filter((item) => item.kind === "photo" && item.imageUrl).slice(0, 3);
  const hero = photos[0]?.imageUrl ?? CLEAN_ART.memorialHero;
  const scenes = photos.length > 0 ? photos.map((item) => item.imageUrl as string) : FALLBACK_SCENES;
  const recordHref = withBack(petId ? `/my/pets/${encodeURIComponent(petId)}/memories/record` : "/my/pets/new?status=memorial");
  // A pet shared with this user: memories are view-only in the Memories tab;
  // recording, the memorial hall and letters/Polaroids stay the owner's.
  const shared = selected?.access === "family";
  // The pet's Memories (view-only for a shared pet); its back arrow returns here.
  const albumHref = petId ? withBack(memoriesMonthHref(petId, null, "memorial")) : memoriesHref(null, "memorial");
  const importHref = signedIn ? recordHref : memoriesHref(petId, "memorial");
  const monthlyHref = memoriesMonthHref(petId, null, "memorial");
  const createHref = petId ? `/create?pet=${encodeURIComponent(petId)}&branch=memorial` : "/create?branch=memorial";
  const hallHref = withBack(memorialPetId ? memorialSpaceHref(memorialPetId) : "/memorial-space");

  return (
    <div data-testid="memorial-home" className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${lang === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-5 pb-8 pt-4">
        <StoryBrandHeader homeHref={storyHomeHref(petId, signedIn, homeStatus)} settingsHref={settingsPagePath(petId)} settingsLabel={tabs.settingsTitle} />
        <PetContextSelector pets={pets} selectedPetId={petId} statusLabels={{ living: tabs.living, memorial: tabs.memorial, unspecified: tabs.unspecified }} selectedLabel={lang === "en" ? "Current pet" : "현재 아이"} manageLabel={lang === "en" ? "Manage all pets" : "모든 아이 관리"} manageHref={petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets"} hrefFor={(pet) => entryHomePath(pet.lifeStatus === "memorial" ? "memorial" : "living", pet.petId)} />

        <section className="relative mt-4 overflow-hidden rounded-[22px] bg-[#1d2430]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={hero} alt="" className="aspect-[16/10] w-full object-cover object-[center_42%]" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#1c2430] via-[#1c2430]/75 to-transparent px-4 pb-4 pt-16 text-white">
            <h1 className="st-headline text-[clamp(1.25rem,5.4vw,1.55rem)] leading-snug !tracking-[-0.03em]">{copy.title}</h1>
            <p className="mt-1 text-sm leading-5 text-white/85">{copy.lead}</p>
          </div>
        </section>

        {shared ? null : <Link href={importHref} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-full bg-[#31402c] px-4 text-center text-sm font-semibold text-[#f7f1e4]">
          {copy.import}
        </Link>}

        <section className="mt-6" aria-labelledby="memorial-scenes">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="memorial-scenes" className="st-headline text-lg text-[#1e4d3a]">{copy.scenes}</h2>
            <Link href={albumHref} className="shrink-0 text-sm text-[#3e6274]">{copy.more}</Link>
          </div>
          <ul className="mt-3 grid grid-cols-3 gap-2">
            {scenes.slice(0, 3).map((src, index) => (
              <li key={`${src}-${index}`}>
                <Link href={albumHref} className="block overflow-hidden rounded-[16px] bg-[#efe6d6]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt="" className="aspect-square w-full object-cover object-center" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-4 grid gap-3">
          {shared ? null : <ActionRow href={hallHref} title={copy.hallTitle} body={copy.hallBody} mark="hall" />}
          {shared ? null : <ActionRow href={createHref} title={copy.createTitle} body={copy.createBody} mark="create" />}
          <ActionRow href={monthlyHref} title={copy.monthTitle} body={copy.monthBody} mark="month" />
        </div>

        {signedIn && pets.length === 0 ? <EmptyPets /> : null}
        {signedIn && pets.length > 0 && !selected ? <NoPetOnBranch /> : null}
      </main>
      <StoryTabbar current="home" {...storyTabProps(tabs, petId, signedIn, homeStatus)} />
    </div>
  );
}

function ActionRow({
  href,
  title,
  body,
  mark,
}: {
  href: string;
  title: string;
  body: string;
  mark: "hall" | "create" | "month";
}) {
  return (
    <Link href={href} className="flex min-h-[72px] items-center gap-3 rounded-[20px] border border-[#eadfce] bg-[#f8f1ea] px-3 py-3 text-[#1e4d3a]">
      <span className={`inline-flex size-10 shrink-0 items-center justify-center rounded-full ${mark === "create" ? "bg-[#e7efe2] text-[#31402c]" : "bg-[#ece7f3] text-[#5c5478]"}`} aria-hidden="true">
        {mark === "hall" ? "＋" : mark === "create" ? "✧" : "▣"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold leading-snug">{title}</span>
        <span className="mt-0.5 block text-sm leading-5 text-[#3e6274]">{body}</span>
      </span>
      <span aria-hidden="true" className="text-[#b7a894]">›</span>
    </Link>
  );
}

function EmptyPets() {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const withBack = useWithBack();
  return (
    <section className="st-card mt-4 px-4 py-4">
      <p className="text-sm leading-6 text-[#1e4d3a]">{copy.emptyPets}</p>
      <Link href={withBack("/my/pets/new")} className="st-btn st-btn-forest mt-3 w-full">{copy.createPet}</Link>
    </section>
  );
}

function NoPetOnBranch() {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const withBack = useWithBack();
  const body = lang === "en"
    ? "There isn’t a pet in this space yet. Add one to make this personal space yours."
    : "이 공간에 등록된 아이가 아직 없어요. 아이를 추가해 이 공간을 만들어 보세요.";
  return (
    <section className="st-card mt-4 px-4 py-4">
      <p className="text-sm leading-6 text-[#1e4d3a]">{body}</p>
      <Link href={withBack("/my/pets/new?status=memorial")} className="st-btn st-btn-forest mt-3 w-full">{copy.createPet}</Link>
      <Link href="/my/pets" className="st-link mt-2 inline-flex min-h-10 w-full items-center justify-center text-sm">{copy.myPets}</Link>
    </section>
  );
}

