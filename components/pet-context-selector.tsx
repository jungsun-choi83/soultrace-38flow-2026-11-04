import Link from "next/link";
import type { MouseEvent } from "react";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { POSE_ART } from "@/lib/pose-art";
import { useWithBack } from "@/components/storybook/story-back";

export type PetContextOption = {
  petId: string;
  petName: string;
  lifeStatus: LifeStatus;
  species?: string | null;
  avatarUrl?: string | null;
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
  const selectionHref = withBack(`${manageHref}${manageHref.includes("?") ? "&" : "?"}manage=1`);
  const selected = pets.find((pet) => pet.petId === selectedPetId);
  if (!selected && variant === "header" && emptyLabel && pets.length > 0) {
    return <Link href={selectionHref} aria-label={emptyLabel} className="flex min-h-10 w-fit max-w-full items-center gap-1.5 rounded-full border border-[#e5dfd3] bg-white py-1 pl-1 pr-2 text-left shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#647b62]">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#f0eee7] text-[#85907e]" aria-hidden="true"><PawIcon /></span>
          <span className="max-w-[8rem] truncate text-xs font-medium text-[#2f352d]">{emptyLabel}</span>
          <Chevron />
    </Link>;
  }
  if (!selected) return null;

  if (variant === "header") {
    return <Link href={selectionHref} aria-label={`${selectedLabel}: ${selected.petName}`} className="flex min-h-10 w-fit max-w-full items-center gap-1.5 rounded-full border border-[#e5dfd3] bg-white py-1 pl-1 pr-2 text-left shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#647b62]">
          <PetFace pet={selected} className="size-6" fallback="paw" />
          <span className="max-w-[8rem] truncate text-xs font-medium text-[#2f352d]">{selected.petName}</span>
          <Chevron />
    </Link>;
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
    <details className="group relative z-20 border-b border-[#b4ccc5]/50 py-2">
      <summary aria-label={`${selected.petName}. ${statusLabels[selected.lifeStatus]}. ${selectedLabel}`} className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55603a] [&::-webkit-details-marker]:hidden">
        {identity}
      </summary>
      <ul className="absolute inset-x-0 top-full z-50 mt-2 max-h-[min(60svh,25rem)] overflow-y-auto rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] p-2 shadow-[0_18px_40px_-18px_rgba(30,77,58,0.55)]">
        {pets.map((pet) => {
          const current = pet.petId === selected.petId;
          return (
            <li key={pet.petId}>
              <Link href={hrefFor(pet)} onClick={(event) => { closePetSelector(event); onNavigate?.(event, hrefFor(pet)); }} aria-current={current ? "page" : undefined} className={`flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 text-[#1e4d3a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55603a] ${current ? "bg-[#e4eadb]" : "hover:bg-white/60"}`}>
                <PetFace pet={pet} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{pet.petName}</span>
                  <span className="block truncate text-xs text-[#3e6274]">{statusLabels[pet.lifeStatus]}</span>
                </span>
                {current ? <span className="shrink-0 rounded-full bg-[#55603a] px-2.5 py-1 text-xs font-semibold text-[#f6ebe3]">{selectedLabel}</span> : null}
              </Link>
            </li>
          );
        })}
        <li className="mt-1 border-t border-[#d9c2b0] pt-1">
          <Link href={manageHref} onClick={closePetSelector} className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-[#55603a] underline decoration-[#9BAA8D] underline-offset-2 hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55603a]">{manageLabel}</Link>
        </li>
      </ul>
    </details>
  );
}

function closePetSelector(event: MouseEvent<HTMLAnchorElement>) {
  const disclosure = event.currentTarget.closest("details");
  if (disclosure) disclosure.open = false;
}

function PetFace({ pet, className = "size-9", fallback = "pose" }: { pet: Pick<PetContextOption, "avatarUrl">; className?: string; fallback?: "pose" | "paw" }) {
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
  return <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0 text-[#60715a] transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m3.5 6 4.5 4 4.5-4" /></svg>;
}
