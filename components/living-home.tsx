"use client";

import { CollarProvider, useCollar } from "@/components/collar/collar-provider";
import { useWithBack } from "@/components/storybook/story-back";
import { storyHomeHref } from "@/lib/story-tabs";
import { FreePolaroidNotice } from "@/components/free-polaroid-notice";
import { useLocale } from "@/components/locale-provider";
import { StoryBrandHeader } from "@/components/storybook/story-chrome";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { PetContextSelector } from "@/components/pet-context-selector";
import {
  entryHomePath,
  petsOnBranch,
} from "@/lib/entry-branch";
import { memoriesMonthHref, memoryRecordHref } from "@/lib/memory-library";
import { daysTogether, seoulToday } from "@/lib/pet-first-archive";
import type { HomePet, HomeRecent } from "@/lib/pet-first-archive-data";
import { POSE_ART } from "@/lib/pose-art";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";
import { WALK_COPY, walkPagePath } from "@/lib/pet-walks";
import Link from "next/link";
import { settingsPagePath } from "@/lib/pet-family";

const COPY = {
  ko: {
    title: "우리 아이와 함께하는 오늘",
    ddayLabel: "생일부터",
    ddayEmpty: "생일을 등록하면 디데이가 시작돼요.",
    importTitle: "우리아이의 여정",
    importBody: "언제 어디서나",
    monthTitle: "우리아이의 추억",
    cover: "이번 달 대표",
    createTitle: "우리의 특별한 추억",
    createBody: "편지와 폴라로이드",
    deviceTitle: "우리아이의 목걸이",
    connect: "기기 연결",
    battery: "배터리",
    sync: "동기화",
    syncEmpty: "동기화 기록 없음",
    face: "화면 꾸미기",
    activity: "활동 기록",
    other: "구름 위에 있는 아이",
    confirm: "상태 확인이 필요한 아이",
    pick: "이 아이 보기",
  },
  en: {
    title: "Today with our pet",
    ddayLabel: "Since birthday",
    ddayEmpty: "Add a birthday to start the count.",
    importTitle: "Our pet's journey",
    importBody: "Anytime, anywhere",
    monthTitle: "Our pet's memories",
    cover: "Month's best shot",
    createTitle: "Our special memories",
    createBody: "Letter and polaroid",
    deviceTitle: "Our pet's collar",
    connect: "Connect a device",
    battery: "Battery",
    sync: "Sync",
    syncEmpty: "No sync record",
    face: "Design the screen",
    activity: "Activity",
    other: "Pets above the clouds",
    confirm: "Pets waiting for a status",
    pick: "View this pet",
  },
} as const;

export function LivingHome({
  signedIn,
  accountId,
  pets,
  recent,
  selectedPetId = null,
}: {
  signedIn: boolean;
  /** Undefined when not known: the Collar card then keeps nothing between screens. */
  accountId?: string | null;
  pets: HomePet[];
  recent: HomeRecent[];
  selectedPetId?: string | null;
}) {
  const { lang } = useLocale();
  const copy = COPY[lang === "en" ? "en" : "ko"];
  const tabs = petFirstCopy(lang);
  const here = petsOnBranch(pets, "living", selectedPetId);
  const selected = here.find((pet) => pet.petId === selectedPetId) ?? here.find((pet) => pet.lifeStatus === "living") ?? null;
  const petId = selected?.petId ?? null;
  // An unset pet shown here keeps its own status for Home: never assumed living.
  const homeStatus = selected?.lifeStatus === "unspecified" ? "unspecified" : "living";
  const withBack = useWithBack();
  // "Bring in photos" is "Keep today's memory" (owner); otherwise the pet's Memories.
  const importHref = petId
    ? signedIn && selected?.access !== "family" ? withBack(memoryRecordHref(petId)) : memoriesMonthHref(petId)
    : "/memories";
  const monthlyHref = memoriesMonthHref(petId);
  const createHref = petId ? `/create?pet=${encodeURIComponent(petId)}&branch=living` : "/create?branch=living";
  // A pet shared with this user: letters, Polaroids and the collar stay the owner's.
  const shared = selected?.access === "family";
  const walk = WALK_COPY[lang === "en" ? "en" : "ko"];
  const today = seoulToday();
  const monthKey = today.slice(0, 7);
  const monthNumber = Number(monthKey.slice(5));
  const monthPhoto = monthCover(recent, petId, monthKey);
  const birthdayDays = signedIn ? daysTogether(selected?.birthday ?? null, today) : null;

  return (
    <div data-testid="living-home" className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${lang === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-5 pb-8 pt-4">
        <StoryBrandHeader homeHref={storyHomeHref(petId, signedIn, homeStatus)} settingsHref={settingsPagePath(petId)} settingsLabel={tabs.settingsTitle} />
        <PetContextSelector pets={pets} selectedPetId={petId} statusLabels={{ living: tabs.living, memorial: tabs.memorial, unspecified: tabs.unspecified }} selectedLabel={lang === "en" ? "Current pet" : "현재 아이"} manageLabel={lang === "en" ? "Manage all pets" : "모든 아이 관리"} manageHref={petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets"} hrefFor={(pet) => entryHomePath(pet.lifeStatus === "memorial" ? "memorial" : "living", pet.petId)} />
        <section className="mt-4 overflow-hidden rounded-[22px] border border-[#ead6c4] bg-[#f6ebe3] px-4 pb-5 pt-4 shadow-[0_16px_32px_-18px_rgba(30,77,58,0.55)]">
          <h1 className="st-headline text-[clamp(1.25rem,5.4vw,1.55rem)] leading-snug !tracking-[-0.03em] text-[#1e4d3a]">{copy.title}</h1>
          <div className="mt-6 text-center">
            {birthdayDays !== null ? (
              <>
                <p className="text-sm font-medium text-[#1e4d3a]">{copy.ddayLabel}</p>
                <p className="mt-1 text-[clamp(3.4rem,16vw,4.6rem)] font-semibold leading-none tracking-[-0.06em] text-[#1e4d3a]">
                  D+{birthdayDays.toLocaleString(lang === "en" ? "en-US" : "ko-KR")}
                </p>
              </>
            ) : (
              <>
                <p className="text-[clamp(3.4rem,16vw,4.6rem)] font-semibold leading-none tracking-[-0.06em] text-[#1e4d3a]/35">D+</p>
                <p className="mt-3 text-sm leading-5 text-[#1e4d3a]">{copy.ddayEmpty}</p>
              </>
            )}
          </div>
          {signedIn && petId && !shared ? <div className="mt-4"><FreePolaroidNotice petId={petId} /></div> : null}
        </section>

        {signedIn && pets.length === 0 ? <EmptyPets /> : null}
        {signedIn && pets.length > 0 && !selected ? <NoPetOnBranch branch="living" /> : null}

        <div className="mt-4 grid grid-cols-2 gap-3">
          <Link href={importHref} className="st-card-sway col-span-2 flex min-h-[112px] items-center justify-between gap-3 rounded-[20px] border border-[#ead6c4] bg-[#f6ebe3] px-4 py-3 text-[#1e4d3a] shadow-[0_14px_28px_-16px_rgba(30,77,58,0.55)]">
            <span className="min-w-0">
              <span className="block text-[1.05rem] font-semibold leading-snug">{copy.importTitle}</span>
              <span className="mt-1 block text-sm leading-5 text-[#1e4d3a]">{copy.importBody}</span>
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/design/photo-stack.jpg" alt="" className="h-[88px] w-[104px] shrink-0 rounded-[16px] border border-[#1e4d3a] bg-[#e7f0f4] object-contain shadow-[0_8px_16px_-12px_rgba(30,77,58,0.8)]" />
          </Link>

          <Link href={monthlyHref} className="st-card-sway relative block aspect-[169/280] overflow-hidden rounded-[20px] border-[3px] border-[#f6ebe3] bg-[#ead6c4] text-[#1e4d3a] shadow-[0_16px_28px_-14px_rgba(30,77,58,0.6)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={monthPhoto ?? seasonPose(monthNumber)} alt="" className={monthPhoto?.includes("seasonal-polaroid") ? "absolute inset-0 h-full w-full bg-[#ead6c4] object-contain object-center" : "absolute inset-0 h-full w-full object-cover object-[center_30%]"} />
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#f6ebe3] via-[#f6ebe3]/90 to-transparent px-3 pb-3 pt-12 text-right">
              <span className="block text-sm font-medium text-[#1e4d3a]">{copy.monthTitle}</span>
              <span className="mt-0.5 block text-[2rem] font-semibold leading-none tracking-[-0.04em] text-[#55603a]">{monthNumber}월</span>
              {monthPhoto ? <span className="mt-1 block text-xs text-[#1e4d3a]">{copy.cover}</span> : null}
            </span>
          </Link>

          {shared ? null : <Link href={createHref} className="st-card-sway flex min-h-[176px] flex-col rounded-[20px] bg-[#55603a] p-3 text-[#f6ebe3] shadow-[0_16px_28px_-12px_rgba(30,77,58,0.7)] ring-1 ring-[#1e4d3a]">
            <span>
              <span className="block text-[1.02rem] font-semibold leading-snug">{copy.createTitle}</span>
              <span className="mt-0.5 block text-sm leading-5 text-[#e7f0f4]">{copy.createBody}</span>
            </span>
            <span className="mt-3 flex min-h-0 flex-1 items-stretch justify-center">
              <span className="flex w-full flex-col bg-[#f6ebe3] p-1.5 pb-4 shadow-[0_10px_18px_-14px_rgba(20,24,18,0.8)]">
                <span className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#e7f0f4]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/images/polaroid/style-gouache.jpg" alt="" className="max-h-full max-w-full object-contain" />
                </span>
              </span>
            </span>
          </Link>}

          {shared && petId ? (
            <Link href={withBack(walkPagePath(petId, "start"))} className="st-card-sway col-span-2 flex min-h-[112px] items-center justify-between gap-3 rounded-[20px] bg-[#1e4d3a] px-4 py-3 text-[#f6ebe3] shadow-[0_16px_28px_-12px_rgba(30,77,58,0.75)] ring-1 ring-[#55603a]">
              <span className="min-w-0">
                <span className="block text-[1.05rem] font-semibold leading-snug">{copy.activity}</span>
                <span className="mt-2 inline-flex min-h-9 items-center rounded-full bg-[#f6ebe3] px-3 text-sm font-semibold text-[#1e4d3a] shadow-[0_6px_12px_-8px_rgba(20,24,18,0.7)]">{walk.start}</span>
              </span>
            </Link>
          ) : <CollarProvider pet={petId ? { petId, petName: selected?.petName ?? "우리 아이", ownerUserId: accountId } : null}>
            <DeviceCard
              title={copy.deviceTitle}
              connect={copy.connect}
              batteryLabel={copy.battery}
              syncLabel={copy.sync}
              syncEmpty={copy.syncEmpty}
              faceLabel={copy.face}
              activityLabel={copy.activity}
            />
          </CollarProvider>}
        </div>
      </main>
      <StoryTabbar current="home" {...storyTabProps(tabs, petId, signedIn, homeStatus)} />
    </div>
  );
}

function DeviceCard({
  title,
  connect,
  batteryLabel,
  syncLabel,
  syncEmpty,
  faceLabel,
  activityLabel,
}: {
  title: string;
  connect: string;
  batteryLabel: string;
  syncLabel: string;
  syncEmpty: string;
  faceLabel: string;
  activityLabel: string;
}) {
  const collar = useCollar();
  const petId = collar.pet?.petId ?? null;
  const withBack = useWithBack();
  const deviceHref = withBack(petId ? `/my/device?pet=${encodeURIComponent(petId)}` : "/my/device");
  const faceHref = withBack(petId ? `/my/collar/face?pet=${encodeURIComponent(petId)}` : "/my/collar/face");
  const real = collar.device.link === "connected" && collar.device.simulated === false && collar.simulated === false;
  const battery = real && typeof collar.device.batteryPercent === "number" ? collar.device.batteryPercent : null;
  const synced = real && collar.lastSyncAt ? new Intl.DateTimeFormat("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(collar.lastSyncAt)) : null;

  const screen = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/images/collar/face-photo-240.png" alt="" className="h-[88px] w-[104px] shrink-0 rounded-[16px] border border-[#ead6c4] bg-[#e7f0f4] object-contain shadow-[0_8px_16px_-12px_rgba(20,24,18,0.85)]" />
  );

  if (!real) {
    return (
      <Link href={deviceHref} className="st-card-sway col-span-2 flex min-h-[112px] items-center justify-between gap-3 rounded-[20px] bg-[#1e4d3a] px-4 py-3 text-[#f6ebe3] shadow-[0_16px_28px_-12px_rgba(30,77,58,0.75)] ring-1 ring-[#55603a]">
        <span className="min-w-0">
          <span className="block text-[1.05rem] font-semibold leading-snug">{title}</span>
          <span className="mt-2 inline-flex min-h-9 items-center rounded-full bg-[#f6ebe3] px-3 text-sm font-semibold text-[#1e4d3a] shadow-[0_6px_12px_-8px_rgba(20,24,18,0.7)]">{connect}</span>
        </span>
        {screen}
      </Link>
    );
  }

  return (
    <section className="st-card-sway col-span-2 rounded-[20px] bg-[#1e4d3a] px-4 py-3 text-[#f6ebe3] shadow-[0_16px_28px_-12px_rgba(30,77,58,0.75)] ring-1 ring-[#55603a]">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[1.05rem] font-semibold leading-snug">{title}</p>
          <p className="mt-1 truncate text-sm">{collar.device.deviceId}</p>
          {battery !== null ? <p className="mt-1 text-sm">{batteryLabel} {battery}%</p> : null}
          <p className="mt-1 text-sm text-[#e7f0f4]">{syncLabel} {synced ?? syncEmpty}</p>
        </div>
        {screen}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Link href={faceHref} className="flex min-h-11 items-center justify-center rounded-[14px] bg-[#55603a] px-3 text-sm font-semibold text-[#f6ebe3]">{faceLabel}</Link>
        <Link href={withBack(walkPagePath(petId))} className="flex min-h-11 items-center justify-center rounded-[14px] border border-[#ead6c4] bg-[#f6ebe3] px-3 text-sm font-semibold text-[#1e4d3a]">{activityLabel}</Link>
      </div>
    </section>
  );
}

function monthCover(recent: HomeRecent[], petId: string | null, monthKey: string) {
  const shots = recent.filter((item) => {
    if (item.kind !== "photo" || !item.imageUrl) return false;
    if (petId && item.petId !== petId) return false;
    return (item.happenedOn ?? item.createdAt).slice(0, 7) === monthKey;
  });
  return (shots.find((item) => item.favorite) ?? shots[0])?.imageUrl ?? null;
}

function seasonPose(month: number) {
  if (month >= 3 && month <= 5) return POSE_ART.shibaSpring;
  if (month >= 9 && month <= 11) return POSE_ART.shibaAutumn;
  return POSE_ART.shibaHome;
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

function NoPetOnBranch({ branch }: { branch: "living" | "memorial" }) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const withBack = useWithBack();
  const body = lang === "en"
    ? "There isn’t a pet on this side yet. Add one to make this personal space yours."
    : "이 상태의 아이가 아직 등록되지 않았어요. 아이를 추가해 이 공간을 만들어 보세요."
  return (
    <section className="st-card mt-4 px-4 py-4">
      <p className="text-sm leading-6 text-[#1e4d3a]">{body}</p>
      <Link href={withBack(`/my/pets/new?status=${branch}`)} className="st-btn st-btn-forest mt-3 w-full">{copy.createPet}</Link>
      <Link href="/my/pets" className="st-link mt-2 inline-flex min-h-10 w-full items-center justify-center text-sm">{copy.myPets}</Link>
    </section>
  );
}

