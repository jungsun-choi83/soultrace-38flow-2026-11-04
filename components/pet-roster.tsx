"use client";

import { useLocale } from "@/components/locale-provider";
import { statusLabel, storyTabProps } from "@/components/pet-first-home";
import { storyHomeHref } from "@/lib/story-tabs";
import { useWithBack } from "@/components/storybook/story-back";
import { StatusPill, StoryBrandHeader } from "@/components/storybook/story-chrome";
import { StoryScene } from "@/components/storybook/story-scene";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { letterPathForLifeStatus } from "@/lib/pet-first-archive";
import { splitCurrentAndUnclassifiedPets } from "@/lib/pet-review";
import type { HomePet } from "@/lib/pet-first-archive-data";
import { petFirstCopy } from "@/lib/storybook-copy";
import { FAMILY_COPY, settingsPagePath } from "@/lib/pet-family";
import { POSE_ART } from "@/lib/pose-art";
import Link from "next/link";

export function PetRoster({ pets, activePetId = null }: { pets: HomePet[]; activePetId?: string | null }) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const family = FAMILY_COPY[lang === "en" ? "en" : "ko"];
  const split = splitCurrentAndUnclassifiedPets(pets);
  // Status review is the owner's: a shared pet without a status is listed as it
  // is and never counted in the review prompt.
  const unclassified = split.unclassified.filter((pet) => pet.access !== "family");
  const current = [...split.current, ...split.unclassified.filter((pet) => pet.access === "family")];
  const active = current.find((pet) => pet.petId === activePetId) ?? current[0] ?? null;
  const activeShared = active?.access === "family";
  const contextPetId = active?.petId ?? null;
  const manageHref = contextPetId ? `/my/pets?pet=${encodeURIComponent(contextPetId)}` : "/my/pets";
  const addHref = `/my/pets/new?${new URLSearchParams({ continueTo: manageHref }).toString()}`;
  const withBack = useWithBack();

  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${lang === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-8 pt-5 sm:pt-8">
        <StoryBrandHeader backHref={storyHomeHref(contextPetId, true, active?.lifeStatus ?? null)} homeHref={storyHomeHref(contextPetId, true, active?.lifeStatus ?? null)} settingsHref={settingsPagePath(contextPetId)} settingsLabel={copy.settingsTitle} />
        <h1 className="st-headline mt-4 text-[1.7rem] leading-snug text-[#1e4d3a]">{copy.myPets}</h1>

        {!pets.length ? (
          <section className="st-card mt-6 px-5 py-6">
            <StoryScene scene="portrait" className="rounded-[15px]" />
            <p className="mt-4 text-sm text-[color:var(--st-text-soft)]">{copy.emptyPets}</p>
            <Link href={addHref} className="st-btn st-btn-forest mt-5 w-full">{copy.createPet}</Link>
          </section>
        ) : (
          <>
            <p className="mt-6 text-sm text-[color:var(--st-text-soft)]">{copy.petsList}</p>
            <ul className="mt-3 grid gap-2">
              {pets.map((pet) => {
                const selected = pet.petId === contextPetId;
                const profileHref = `/my/pets/${encodeURIComponent(pet.petId)}?pet=${encodeURIComponent(pet.petId)}`;
                return (
                  <li key={pet.petId}>
                    <Link href={withBack(profileHref)} aria-current={selected ? "page" : undefined} className="st-card flex min-h-16 items-center gap-3 px-4 py-3">
                      {pet.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={pet.avatarUrl} alt="" className="size-14 rounded-full object-cover" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={POSE_ART.shibaSpring} alt="" className="size-14 rounded-full bg-[#f6ebe3] object-contain object-center" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{pet.petName}</span>
                        <StatusPill tone={pet.lifeStatus === "living" ? "living" : "quiet"}>{statusLabel(copy, pet.lifeStatus)}</StatusPill>
                        {pet.access === "family" ? <> <StatusPill tone="quiet">{family.shared}</StatusPill></> : null}
                      </span>
                      <span aria-hidden="true" className="text-[#cbb58e]">›</span>
                    </Link>
                  </li>
                );
              })}
            </ul>

            {unclassified.length > 0 ? (
              <Link href={withBack("/my/pets/review")} className="st-card mt-4 block px-5 py-4" data-testid="pet-roster-review-link">
                <p className="font-medium">{lang === "en" ? "Review profiles without a status" : "상태 확인이 필요한 프로필"}</p>
                <p className="mt-1 text-sm text-[color:var(--st-text-soft)]">
                  {lang === "en"
                    ? `${unclassified.length} existing profile${unclassified.length === 1 ? "" : "s"} need review. Their IDs and saved records stay linked.`
                    : `기존 프로필 ${unclassified.length}개를 확인해 주세요. Pet ID와 저장된 기록은 그대로 연결됩니다.`}
                </p>
              </Link>
            ) : null}

            <Link href={addHref} className="st-btn st-btn-forest mt-5 w-full">{copy.addAnother}</Link>

            {active && activeShared ? (
              // A shared pet: its space only. Letters, Polaroids, Beam scenes and the
              // collar stay with the owner; walks are under the Home's Activity card.
              <nav className="mt-5 grid gap-3">
                <RosterLink href={withBack(`/my/pets/${encodeURIComponent(active.petId)}?pet=${encodeURIComponent(active.petId)}`)} title={copy.timelineCardTitle} body={copy.timelineCardBody} />
                <RosterLink href={withBack(settingsPagePath(active.petId))} title={copy.settingsTitle} body={copy.settingsBody} />
              </nav>
            ) : active ? (
              <nav className="mt-5 grid gap-3">
                <RosterLink href={withBack(`/my/pets/${encodeURIComponent(active.petId)}?pet=${encodeURIComponent(active.petId)}`)} title={copy.timelineCardTitle} body={copy.timelineCardBody} />
                <RosterLink href={withBack(letterPathForLifeStatus(active.lifeStatus, active.petId))} title={copy.quickLetter} body={copy.letterCardBody} />
                <RosterLink href={withBack(`/polaroid?petId=${encodeURIComponent(active.petId)}`)} title={copy.quickPolaroid} body={copy.polaroidCardBody} />
                <RosterLink href={withBack(`/beam-scene?pet=${encodeURIComponent(active.petId)}`)} title={copy.makeBeamScene} body={copy.beamSceneBody} />
                {active.lifeStatus === "living" ? <RosterLink href={withBack(`/my/device?pet=${encodeURIComponent(active.petId)}`)} title={copy.collarCardTitle} body={copy.collarCardBody} /> : null}
                {active.lifeStatus === "memorial" ? <RosterLink href={withBack(`/memorial-space?pet=${encodeURIComponent(active.petId)}`)} title={copy.openMemorialSpace} body={copy.memorialSpaceBody} /> : null}
                <RosterLink href={withBack(settingsPagePath(active.petId))} title={copy.settingsTitle} body={copy.settingsBody} />
              </nav>
            ) : null}
          </>
        )}
      </main>
      <StoryTabbar current="pet" {...storyTabProps(copy, contextPetId, true, active?.lifeStatus ?? null)} />
    </div>
  );
}

function RosterLink({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <Link href={href} className="st-card block px-5 py-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--st-focus)]">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-[color:var(--st-text-soft)]">{body}</p>
    </Link>
  );
}
