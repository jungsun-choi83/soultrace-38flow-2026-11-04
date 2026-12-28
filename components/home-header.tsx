"use client";

import Link from "next/link";

import { useLocale } from "@/components/locale-provider";
import { PetContextSelector } from "@/components/pet-context-selector";
import { useWithBack } from "@/components/storybook/story-back";
import { petHomeHref } from "@/lib/entry-branch";
import type { HomePet } from "@/lib/pet-first-archive-data";

const COPY = {
  ko: { living: "함께 지내는 아이", memorial: "구름 위의 아이", unspecified: "상태 미설정", current: "현재 아이", choose: "아이 선택", manage: "반려동물 관리", settings: "계정 및 설정" },
  en: { living: "Living", memorial: "Memorial", unspecified: "Status not set", current: "Current pet", choose: "Choose a pet", manage: "Manage pets", settings: "Account & Settings" },
} as const;

/** The header of both Homes: title, pet switcher, Settings. The pet's theme colors it. */
export function HomeHeader({ pets, petId, homeHref, settingsHref, signedIn }: {
  pets: HomePet[];
  petId: string | null;
  homeHref: string;
  settingsHref: string;
  signedIn: boolean;
}) {
  const { lang } = useLocale();
  const copy = COPY[lang === "en" ? "en" : "ko"];
  const withBack = useWithBack();
  return (
    <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2">
        <Link href={homeHref} className="st-headline inline-flex min-h-11 shrink-0 items-center text-xl tracking-tight text-[#2F352D]">SoulTrace</Link>
        <div className="flex min-w-0 items-center gap-1">
          <div className="min-w-0">
            <PetContextSelector
              variant="header"
              pets={pets}
              selectedPetId={petId}
              statusLabels={copy}
              selectedLabel={copy.current}
              emptyLabel={copy.choose}
              manageLabel={copy.manage}
              manageHref={petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets"}
              hrefFor={(pet) => petHomeHref(pet.petId, pet.lifeStatus)}
            />
          </div>
          {signedIn ? (
            <Link href={withBack(settingsHref)} aria-label={copy.settings} className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[#5E6058] hover:bg-[#F3EFE6] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#526447]">
              <SettingsIcon />
            </Link>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function SettingsIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1 1.7-1.7 2.9-2-.5a7.8 7.8 0 0 1-1.5.9l-.4 2h-3.4l-.4-2a7.8 7.8 0 0 1-1.5-.9l-2 .5-1.7-2.9 1-1.7a7.5 7.5 0 0 1 0-1.8l-1-1.7 1.7-2.9 2 .5a7.8 7.8 0 0 1 1.5-.9l.4-2h3.4l.4 2a7.8 7.8 0 0 1 1.5.9l2-.5 1.7 2.9-1 1.7a7.5 7.5 0 0 1 0 1.8Z" transform="translate(-1 -1) scale(1.08)" /></svg>;
}
