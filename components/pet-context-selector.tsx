"use client";

import { useState, type MouseEvent } from "react";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { POSE_ART } from "@/lib/pose-art";
import { PetSwitcherSheet } from "@/components/pet-switcher-sheet";
import { useWithBack } from "@/components/storybook/story-back";

export type PetContextOption = {
  petId: string;
  petName: string;
  lifeStatus: LifeStatus;
  species?: string | null;
  avatarUrl?: string | null;
  access?: "owner" | "family";
};

export function PetContextSelector({
  pets,
  selectedPetId,
  statusLabels,
  selectedLabel,
  manageLabel,
  manageHref,
  hrefFor,
  onNavigate,
  variant = "standard",
  emptyLabel,
}: {
  pets: PetContextOption[];
  selectedPetId: string | null;
  statusLabels: Record<LifeStatus, string>;
  selectedLabel: string;
  manageLabel: string;
  manageHref: string;
  hrefFor: (pet: PetContextOption) => string;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
  variant?: "standard" | "header";
  emptyLabel?: string;
}) {
  const withBack = useWithBack();
  const [open, setOpen] = useState(false);
  const openSheet = () => setOpen(true);
  const selected = pets.find((pet) => pet.petId === selectedPetId);
  const sheet = open ? (
    <PetSwitcherSheet
      pets={pets}
      selectedPetId={selected?.petId ?? null}
      statusLabels={statusLabels}
      manageLabel={manageLabel}
      manageHref={withBack(/[?&]manage=1/.test(manageHref) ? manageHref : `${manageHref}${manageHref.includes("?") ? "&" : "?"}manage=1`)}
      hrefFor={hrefFor}
      onNavigate={onNavigate}
      onClose={() => setOpen(false)}
    />
  ) : null;
  if (!selected && variant === "header" && emptyLabel && pets.length > 0) {
    return <><button type="button" onClick={openSheet} aria-haspopup="dialog" aria-label={emptyLabel} className="flex min-h-11 w-fit max-w-full items-center gap-1.5 rounded-full border border-[#e5dfd3] bg-white py-1 pl-1 pr-2 text-left shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#647b62]">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#f0eee7] text-[#85907e]" aria-hidden="true"><PawIcon /></span>
          <span className="max-w-[8rem] truncate text-xs font-medium text-[#2f352d]">{emptyLabel}</span>
          <Chevron />
    </button>{sheet}</>;
  }
  if (!selected) return null;

  if (variant === "header") {
    return <><button type="button" onClick={openSheet} aria-haspopup="dialog" aria-label={`${selectedLabel}: ${selected.petName}`} className="flex min-h-11 w-fit max-w-full items-center gap-1.5 rounded-full border border-[#e5dfd3] bg-white py-1 pl-1 pr-2 text-left shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#647b62]">
          <PetFace pet={selected} className="size-6" fallback="paw" />
          <span className="max-w-[8rem] truncate text-xs font-medium text-[#2f352d]">{selected.petName}</span>
          <Chevron />
    </button>{sheet}</>;
  }

  const identity = (
    <>
      <PetFace pet={selected} />
      <span className="min-w-0 flex-1 text-left">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-[#1e4d3a]">{selected.petName}</span>
          {pets.length > 1 ? <Chevron /> : null}
        </span>
        <span className="mt-0.5 block truncate text-xs text-[#3e6274]">{statusLabels[selected.lifeStatus]}</span>
      </span>
    </>
  );

  if (pets.length < 2) {
    return <div className="flex min-h-12 items-center gap-2 border-b border-[#b4ccc5]/50 py-2">{identity}</div>;
  }

  return (
    <div className="border-b border-[#b4ccc5]/50 py-2">
      <button type="button" onClick={openSheet} aria-haspopup="dialog" aria-label={`${selected.petName}. ${statusLabels[selected.lifeStatus]}. ${selectedLabel}`} className="flex min-h-12 w-full items-center gap-2 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55603a]">
        {identity}
      </button>
      {sheet}
    </div>
  );
}

export function PetFace({ pet, className = "size-9", fallback = "pose" }: { pet: Pick<PetContextOption, "avatarUrl">; className?: string; fallback?: "pose" | "paw" }) {
  return pet.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={pet.avatarUrl} alt="" className={`${className} shrink-0 rounded-full border border-white object-cover`} />
  ) : (
    fallback === "paw" ? (
      <span className={`${className} flex shrink-0 items-center justify-center rounded-full bg-[#f0eee7] text-[#85907e]`} aria-hidden="true">
        <PawIcon />
      </span>
    ) : (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={POSE_ART.shibaSpring} alt="" className={`${className} shrink-0 rounded-full border border-white bg-[#e7f0f4] object-contain`} />
    )
  );
}

function PawIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="currentColor">
      <ellipse cx="12" cy="15.5" rx="4.4" ry="3.5" />
      <ellipse cx="6.7" cy="9" rx="1.7" ry="2.2" />
      <ellipse cx="10.5" cy="6.8" rx="1.6" ry="2" />
      <ellipse cx="14.5" cy="6.8" rx="1.6" ry="2" />
      <ellipse cx="18" cy="9" rx="1.7" ry="2.2" />
    </svg>
  );
}

function Chevron() {
  return <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0 text-[#60715a]" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m3.5 6 4.5 4 4.5-4" /></svg>;
}
