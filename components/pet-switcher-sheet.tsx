"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type MouseEvent } from "react";

import { useLocale } from "@/components/locale-provider";
import { PetFace, type PetContextOption } from "@/components/pet-context-selector";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { FAMILY_COPY } from "@/lib/pet-family";

/**
 * Pet switcher over the current screen. A native modal dialog: Escape, focus and
 * blocking the screen behind are the browser's. Choosing a pet is a plain link and
 * never touches the "Remember my choice" setting.
 */
export function PetSwitcherSheet({ pets, selectedPetId, statusLabels, manageLabel, manageHref, hrefFor, onNavigate, onClose }: {
  pets: PetContextOption[];
  selectedPetId: string | null;
  statusLabels: Record<LifeStatus, string>;
  manageLabel: string;
  manageHref: string;
  hrefFor: (pet: PetContextOption) => string;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
  onClose: () => void;
}) {
  const { lang } = useLocale();
  const en = lang === "en";
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    element?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Closing through the dialog returns focus to the button that opened it.
  const close = () => dialog.current?.close();

  function choose(event: MouseEvent<HTMLAnchorElement>, pet: PetContextOption) {
    close();
    if (pet.petId === selectedPetId) event.preventDefault();
    else onNavigate?.(event, hrefFor(pet));
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className={`fixed inset-x-0 bottom-0 top-auto mx-auto max-h-[min(80dvh,34rem)] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#E5DFD3] bg-[#F8F5EE] text-left text-[#2F352D] shadow-[0_-18px_50px_-20px_rgba(47,53,45,0.45)] transition-transform duration-200 backdrop:bg-[#2F352D]/45 open:flex starting:open:translate-y-full motion-reduce:transition-none ${en ? "" : "break-keep"}`}
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5DFD3] py-2 pl-5 pr-2">
        <h2 id={titleId} className="st-headline text-lg">{en ? "Switch pet" : "아이 전환"}</h2>
        <button type="button" onClick={close} aria-label={en ? "Close" : "닫기"} className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-2xl leading-none text-[#5E6058] hover:bg-[#EEE9DF] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#526447]">×</button>
      </div>
      <ul className="grid min-h-0 flex-1 content-start gap-1 overflow-y-auto overscroll-contain p-2">
        {pets.map((pet) => {
          const current = pet.petId === selectedPetId;
          return (
            <li key={pet.petId} className="min-w-0">
              <Link href={hrefFor(pet)} prefetch={false} onClick={(event) => choose(event, pet)} aria-current={current ? "true" : undefined} className={`flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#526447] ${current ? "bg-[#EEF1E8]" : "hover:bg-white"}`}>
                <PetFace pet={pet} className="size-11" fallback="paw" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{pet.petName}</span>
                  <span className={`mt-0.5 block text-xs ${pet.lifeStatus === "memorial" ? "text-[#71618D]" : "text-[#526447]"}`}>
                    {statusLabels[pet.lifeStatus]}
                    {pet.access === "family" ? <span className="text-[#5E6058]"> · {FAMILY_COPY[en ? "en" : "ko"].shared}</span> : null}
                  </span>
                </span>
                {current ? <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0 text-[#526447]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg> : null}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="shrink-0 border-t border-[#E5DFD3] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
        <Link href={manageHref} onClick={close} className="flex min-h-11 items-center justify-between rounded-xl px-3 text-sm font-semibold text-[#526447] hover:bg-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#526447]">{manageLabel}<span aria-hidden="true" className="text-[#77786F]">›</span></Link>
      </div>
    </dialog>
  );
}
