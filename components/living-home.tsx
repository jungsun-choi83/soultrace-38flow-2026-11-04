"use client";

import { useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { useLocale } from "@/components/locale-provider";
import { petHomeHref, petsOnBranch } from "@/lib/entry-branch";
import { letterHrefForPet, memoriesMonthHref, memoriesTimelineHref, memoryRecordHref, polaroidHrefFromArchive } from "@/lib/memory-library";
import { daysTogether, seoulToday } from "@/lib/pet-first-archive";
import type { HomePet, HomeRecent } from "@/lib/pet-first-archive-data";
import { nextAdoptionAnniversary } from "@/lib/living-anniversary";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyHomeHref, storyTabProps } from "@/lib/story-tabs";
import { viewerPhotoHref } from "@/lib/back-link";
import { PetContextSelector } from "@/components/pet-context-selector";
import Link from "next/link";

const COPY = {
  en: {
    brand: "SoulTrace",
    currentPet: "Current pet",
    choosePet: "Choose a pet",
    managePets: "Manage pets",
    together: (count: number) => `Together for ${count.toLocaleString("en-US")} days`,
    daysMissing: "Add an adoption date to see your days together.",
    dateNotReached: "The adoption date is in the future, so the count has not started.",
    living: "Living",
    unspecified: "Status not set",
    greeting: (name: string) => `What memory will you make with ${name} today?`,
    record: "Record today's memory",
    viewMemories: "View memories",
    anniversary: (years: number, days: number) => days === 0
      ? years === 0 ? "Today is the adoption date" : `${years} year${years === 1 ? "" : "s"} together · Your adoption anniversary is today`
      : `${years} year${years === 1 ? "" : "s"} together · Adoption anniversary in ${days} day${days === 1 ? "" : "s"}`,
    addAdoptionDate: "Add an adoption date to see the anniversary countdown.",
    editPet: "Add date",
    make: "Create",
    recent: (name: string) => `Recent memories with ${name}`,
    seeAll: "See all",
    noMemories: "No memories recorded yet.",
    noTitle: { photo: "Photo memory", video: "Video memory", text: "Written memory" },
    noPhoto: "No photo",
    unknownDate: "Date not set",
    letter: "Imaginary Letter",
    polaroid: "Polaroid",
    emptyPets: "Add a pet to make this space your own.",
    addPet: "Add a pet",
    noLivingPets: "There are no living pets to show here yet.",
    backToPets: "View pets",
    familyReadOnly: "You can view shared memories. Pet creation tools are available to the owner.",
  },
  ko: {
    brand: "SoulTrace",
    currentPet: "현재 반려동물",
    choosePet: "반려동물 선택",
    managePets: "반려동물 관리",
    together: (count: number) => `함께한 지 ${count.toLocaleString("ko-KR")}일`,
    daysMissing: "입양일을 추가하면 함께한 날짜를 볼 수 있어요.",
    dateNotReached: "입양일이 지나면 함께한 날짜를 확인할 수 있어요.",
    living: "함께 지내는 반려동물",
    unspecified: "상태 미설정",
    greeting: (name: string) => `오늘 ${name}와 어떤 추억을 만들어 볼까요?`,
    record: "오늘의 추억 기록하기",
    viewMemories: "추억 보기",
    anniversary: (years: number, days: number) => days === 0
      ? years === 0 ? "오늘은 입양한 날이에요" : `${years}주년 · 오늘은 입양 기념일이에요`
      : `${years}주년까지 ${days}일 · 입양 기념일`,
    addAdoptionDate: "입양일을 추가하면 기념일을 확인할 수 있어요.",
    editPet: "날짜 추가",
    make: "만들기",
    recent: (name: string) => `${name}의 최근 추억`,
    seeAll: "모두 보기",
    noMemories: "아직 기록된 추억이 없어요.",
    noTitle: { photo: "사진 추억", video: "영상 추억", text: "글로 남긴 추억" },
    noPhoto: "사진 없음",
    unknownDate: "날짜 미설정",
    letter: "상상 편지",
    polaroid: "폴라로이드",
    emptyPets: "반려동물을 등록하고 우리만의 공간을 시작해 보세요.",
    addPet: "반려동물 등록하기",
    noLivingPets: "아직 이곳에 표시할 함께 지내는 반려동물이 없어요.",
    backToPets: "반려동물 보기",
    familyReadOnly: "공유된 추억을 볼 수 있어요. 반려동물 생성 기능은 소유자에게 제공돼요.",
  },
} as const;

export function LivingHome({
  signedIn,
  pets,
  recent,
  selectedPetId = null,
}: {
  signedIn: boolean;
  /** Kept in the component contract for the existing dashboard loader. */
  accountId?: string | null;
  pets: HomePet[];
  recent: HomeRecent[];
  selectedPetId?: string | null;
}) {
  const { lang } = useLocale();
  const copy = COPY[lang === "en" ? "en" : "ko"];
  const tabCopy = petFirstCopy(lang);
  const here = petsOnBranch(pets, "living", selectedPetId);
  const selected = here.find((pet) => pet.petId === selectedPetId) ?? here.find((pet) => pet.lifeStatus === "living") ?? null;
  const petId = selected?.petId ?? null;
  const homeStatus = selected?.lifeStatus === "unspecified" ? "unspecified" : "living";
  const shared = selected?.access === "family";
  const withBack = useWithBack();
  const today = seoulToday();
  const days = daysTogether(selected?.adoptedOn ?? null, today);
  const anniversary = nextAdoptionAnniversary(selected?.adoptedOn, today);
  const memoryHref = petId ? memoriesTimelineHref(petId, "living") : "/memories?view=timeline&branch=living";
  const recordHref = petId ? withBack(memoryRecordHref(petId)) : "/my/pets/new";
  const letterHref = petId && selected ? letterHrefForPet(selected.lifeStatus, petId) : "/living";
  const polaroidHref = petId ? polaroidHrefFromArchive(petId) : "/polaroid";
  const selectedMemories = recent
    .filter((item) => item.petId === petId && !item.entryId.startsWith("polaroid:"))
    .sort((left, right) => memoryTimestamp(right) - memoryTimestamp(left))
    .slice(0, 2);
  const tabs = storyTabProps(tabCopy, petId, signedIn, homeStatus);

  return (
    <div data-testid="living-home" className="st-paper st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] !bg-none text-[#242720]">
      <header className="sticky top-0 z-20 border-b border-[#e8e2d8] bg-[#f8f6f1]/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3">
          <Link href={storyHomeHref(petId, signedIn, homeStatus)} className="st-headline text-xl tracking-tight text-[#283b30]">{copy.brand}</Link>
          <div className="min-w-0 max-w-[68%] shrink-0">
            <PetContextSelector
              variant="header"
              pets={pets}
              selectedPetId={petId}
              statusLabels={{ living: statusLabel("living", lang), memorial: statusLabel("memorial", lang), unspecified: statusLabel("unspecified", lang) }}
              selectedLabel={copy.currentPet}
              emptyLabel={copy.choosePet}
              manageLabel={copy.managePets}
              manageHref={petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets"}
              hrefFor={(pet) => petHomeHref(pet.petId, pet.lifeStatus)}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pb-8 pt-4">
        {signedIn && pets.length === 0 ? <EmptyPets copy={copy} /> : null}
        {!selected && (pets.length > 0 || !signedIn) ? <NoLivingPets copy={copy} /> : null}

        {selected ? <>
          <section className="rounded-3xl border border-[#e8e2d8] bg-white p-4 shadow-[0_8px_28px_-20px_rgba(39,55,43,.4)]">
            <div className="flex items-center gap-4">
              <PetAvatar pet={selected} className="size-16 shrink-0 rounded-2xl border border-[#e8e2d8]" large />
              <div className="min-w-0">
                {days === null ? (
                  <p className="text-xs font-medium text-[#5e765f]">{selected.adoptedOn ? copy.dateNotReached : copy.daysMissing}</p>
                ) : (
                  <p className="text-xs font-medium tabular-nums text-[#5e765f]">{copy.together(days)}</p>
                )}
                <div className="mt-1 flex items-center gap-2">
                  <h1 className="st-headline truncate text-xl leading-tight text-[#283b30]">{selected.petName}</h1>
                  <span className="shrink-0 rounded-full bg-[#edf2e9] px-2 py-1 text-[11px] font-medium text-[#526c52]">{selected.lifeStatus === "living" ? copy.living : copy.unspecified}</span>
                </div>
                <p className="mt-1 text-sm leading-snug text-[#555a52]">{copy.greeting(selected.petName)}</p>
              </div>
            </div>
            <Link href={shared ? memoryHref : recordHref} className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#526c52] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#405a43] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#283b30]">
              <CameraIcon />{shared ? copy.viewMemories : copy.record}
            </Link>
          </section>

          {anniversary && !shared ? (
            <Link href={tabs.hrefs.create} aria-label={copy.anniversary(anniversary.yearsTogether, anniversary.daysUntil)} className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-[#e8e2d8] bg-[#f0eee7] px-4 py-3 transition-colors hover:bg-[#e9e7df] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526c52]">
              <span className="flex min-w-0 items-center gap-2.5"><CalendarIcon /><span className="text-sm font-medium leading-snug text-[#454d43]">{copy.anniversary(anniversary.yearsTogether, anniversary.daysUntil)}</span></span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[#65795f]">{copy.make}<Chevron /></span>
            </Link>
          ) : (
            <section aria-label={lang === "en" ? "Adoption anniversary" : "입양 기념일"} className="flex min-h-12 items-center justify-between gap-3 rounded-2xl border border-[#e8e2d8] bg-[#f0eee7] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <CalendarIcon />
                <p className="text-sm font-medium leading-snug text-[#454d43]">{anniversary ? copy.anniversary(anniversary.yearsTogether, anniversary.daysUntil) : selected.adoptedOn ? copy.dateNotReached : copy.addAdoptionDate}</p>
              </div>
              {!selected.adoptedOn && !shared ? <Link href={`/my/pets/${encodeURIComponent(petId!)}/edit`} className="shrink-0 text-xs font-semibold text-[#526c52] underline underline-offset-2">{copy.editPet}</Link> : null}
            </section>
          )}

          <section aria-labelledby="living-recent-title">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 id="living-recent-title" className="st-headline text-lg text-[#283b30]">{copy.recent(selected.petName)}</h2>
              <Link href={memoriesMonthHref(petId, null, "living")} className="shrink-0 text-xs font-semibold text-[#526c52] underline underline-offset-2">{copy.seeAll}</Link>
            </div>
            {selectedMemories.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d9d4ca] bg-white/70 px-4 py-5 text-sm text-[#6e736b]">{copy.noMemories}</div>
            ) : (
              <ul className="space-y-2">
                {selectedMemories.map((item) => <RecentMemory key={item.entryId} item={item} petName={selected.petName} lang={lang} copy={copy} href={recentHref(item, memoryHref)} />)}
              </ul>
            )}
          </section>

          {!shared ? <section aria-label={lang === "en" ? "Create" : "만들기"} className="grid grid-cols-2 gap-3">
            <Shortcut href={letterHref} label={copy.letter} icon="letter" />
            <Shortcut href={polaroidHref} label={copy.polaroid} icon="polaroid" />
          </section> : <p className="rounded-2xl bg-white/70 px-4 py-3 text-xs leading-relaxed text-[#73766f]">{copy.familyReadOnly}</p>}
        </> : null}
      </main>

      <StoryTabbar current="home" {...tabs} className="!border-[#e8e2d8] !bg-white" contentClassName="!max-w-md" />
    </div>
  );
}

function RecentMemory({ item, petName, lang, copy, href }: { item: HomeRecent; petName: string; lang: "ko" | "en"; copy: (typeof COPY)["en"] | (typeof COPY)["ko"]; href: string }) {
  const day = item.happenedOn ?? (Number.isNaN(Date.parse(item.createdAt)) ? null : seoulToday(new Date(item.createdAt)));
  const date = formatMemoryDate(day, lang) ?? copy.unknownDate;
  const title = item.title?.trim() || copy.noTitle[item.kind];
  return (
    <li>
      <Link href={href} aria-label={`${title}, ${date}`} className="flex min-h-[76px] items-center gap-3 rounded-2xl border border-[#e8e2d8] bg-white p-2.5 transition-colors hover:bg-[#fbfaf7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526c52]">
        {item.imageUrl ? (
          // Signed private storage URLs must bypass the Next image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.imageUrl} alt={petName} className="size-14 shrink-0 rounded-xl bg-[#f2f0ea] object-cover" />
        ) : <span aria-label={copy.noPhoto} className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-[#f2f0ea] text-[#879080]"><PhotoIcon /></span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-[#343a33]">{title}</span>
          <time dateTime={day ?? undefined} className="mt-1 block text-xs tabular-nums text-[#777b72]">{date}</time>
        </span>
        <Chevron />
      </Link>
    </li>
  );
}

function Shortcut({ href, label, icon }: { href: string; label: string; icon: "letter" | "polaroid" }) {
  return <Link href={href} className="flex min-h-14 items-center gap-2.5 rounded-2xl border border-[#e8e2d8] bg-white px-3 text-sm font-medium text-[#3f4d40] transition-colors hover:bg-[#fbfaf7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526c52]">
    {icon === "letter" ? <LetterIcon /> : <PolaroidIcon />}{label}<Chevron />
  </Link>;
}

function PetAvatar({ pet, className, large = false }: { pet: HomePet | null; className: string; large?: boolean }) {
  if (pet?.avatarUrl) {
    // The loader supplies a signed URL from this pet's private archive.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={pet.avatarUrl} alt={pet.petName} className={`${className} bg-[#f2f0ea] object-cover`} />;
  }
  return <span aria-label={pet?.petName ?? ""} className={`${className} flex items-center justify-center bg-[#f0eee7] text-[#85907e]`}><PawIcon large={large} /></span>;
}

function EmptyPets({ copy }: { copy: (typeof COPY)["en"] | (typeof COPY)["ko"] }) {
  return <section className="rounded-3xl border border-[#e8e2d8] bg-white p-5 text-center">
    <p className="text-sm text-[#555a52]">{copy.emptyPets}</p>
    <Link href="/my/pets/new" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-[#526c52] px-5 text-sm font-semibold text-white">{copy.addPet}</Link>
  </section>;
}

function NoLivingPets({ copy }: { copy: (typeof COPY)["en"] | (typeof COPY)["ko"] }) {
  return <section className="rounded-3xl border border-[#e8e2d8] bg-white p-5 text-center">
    <p className="text-sm text-[#555a52]">{copy.noLivingPets}</p>
    <Link href="/my/pets" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-full border border-[#c9d2c4] px-5 text-sm font-semibold text-[#526c52]">{copy.backToPets}</Link>
  </section>;
}

function statusLabel(status: HomePet["lifeStatus"], lang: "ko" | "en") {
  if (lang === "en") return status === "memorial" ? "Memorial" : status === "living" ? "Living" : "Status not set";
  return status === "memorial" ? "구름 위의 아이" : status === "living" ? "함께 지내는 아이" : "상태 미설정";
}

function memoryTimestamp(item: HomeRecent) {
  const value = Date.parse(item.happenedOn ? `${item.happenedOn}T00:00:00Z` : item.createdAt);
  return Number.isFinite(value) ? value : 0;
}

function formatMemoryDate(value: string | null, lang: "ko" | "en") {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ko-KR", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

function recentHref(item: HomeRecent, fallback: string) {
  if (!item.imageAssetId) return fallback;
  return viewerPhotoHref(fallback, item.imageAssetId);
}

function Icon({ children, className = "size-5" }: { children: React.ReactNode; className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
}

function Chevron() { return <Icon className="size-4 text-[#858a81]"><path d="m9 18 6-6-6-6" /></Icon>; }
function CameraIcon() { return <Icon><path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4z" /><circle cx="12" cy="13.5" r="3.2" /></Icon>; }
function CalendarIcon() { return <Icon className="size-5 text-[#65795f]"><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M8 3.5v4M16 3.5v4M4 9.5h16" /></Icon>; }
function PhotoIcon() { return <Icon><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.4" /><path d="m5 17 5-4 3 2 3-3 3 5" /></Icon>; }
function LetterIcon() { return <Icon className="size-5 text-[#697d62]"><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="m4.5 7 7.5 6 7.5-6" /></Icon>; }
function PolaroidIcon() { return <Icon className="size-5 text-[#697d62]"><path d="M5 3.5h14v17H5z" /><path d="M7.5 6h9v8h-9z" /></Icon>; }
function PawIcon({ large = false }: { large?: boolean }) { return <Icon className={large ? "size-8" : "size-5"}><ellipse cx="12" cy="15.5" rx="4.4" ry="3.5" /><ellipse cx="6.7" cy="9" rx="1.7" ry="2.2" /><ellipse cx="10.5" cy="6.8" rx="1.6" ry="2" /><ellipse cx="14.5" cy="6.8" rx="1.6" ry="2" /><ellipse cx="18" cy="9" rx="1.7" ry="2.2" /></Icon>; }
