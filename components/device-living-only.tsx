"use client";

import { useLocale } from "@/components/locale-provider";
import { StoryState } from "@/components/storybook/story-state";
import { PetThemeController } from "@/components/pet-theme-controller";
import { petHomeHref } from "@/lib/entry-branch";
import { petFirstCopy, type LifeStatus } from "@/lib/pet-first-archive";
import Link from "next/link";

export function DeviceLivingOnly({ petName, petId = null, lifeStatus = null }: { petName: string; petId?: string | null; lifeStatus?: LifeStatus | null }) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  return (
    <div className={`st-paper st-grain st-body min-h-[100svh] ${lang === "ko" ? "break-keep" : ""}`}>
      <PetThemeController petId={petId} lifeStatus={lifeStatus} />
      <main className="mx-auto flex min-h-[100svh] max-w-xl items-center px-4 py-10">
        <StoryState
          kind="empty"
          scene="home"
          title={`${petName} · ${copy.deviceLivingOnly}`}
          action={<Link href={petHomeHref(petId, lifeStatus)} className="st-btn st-btn-quiet">{copy.tabs.home}</Link>}
        />
      </main>
    </div>
  );
}
