"use client";

import { useLocale } from "@/components/locale-provider";
import { BackFromUrlLink } from "@/components/storybook/story-back";
import { PetThemeController } from "@/components/pet-theme-controller";
import { type LifeStatus } from "@/lib/pet-first-archive";
import { petFirstCopy } from "@/lib/storybook-copy";
import type { ReactNode } from "react";

export function StorybookShell({
  backHref,
  titleKey,
  petId = null,
  lifeStatus = null,
  children,
}: {
  backHref: string;
  titleKey: "createPet" | "editPet";
  petId?: string | null;
  lifeStatus?: LifeStatus | null;
  children: ReactNode;
}) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const creating = titleKey === "createPet";
  if (creating) {
    return (
      <div className="min-h-[100svh] bg-[#F8F5EE] text-[#2F352D]">
        <PetThemeController petId={petId} lifeStatus={lifeStatus} />
        <main className={`mx-auto min-h-[100svh] w-full max-w-md px-5 py-4 ${lang === "ko" ? "break-keep" : ""}`}>
          {children}
        </main>
      </div>
    );
  }
  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] !bg-none text-[#2F352D] ${lang === "ko" ? "break-keep" : ""}`}>
      <PetThemeController petId={petId} lifeStatus={lifeStatus} />
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur"><div className="mx-auto flex w-full max-w-xl items-center gap-3"><BackFromUrlLink fallback={backHref} ariaLabel={lang === "en" ? "Back" : "뒤로"} className="inline-flex size-10 shrink-0 items-center justify-center text-xl text-[#2F352D]">←</BackFromUrlLink><h1 className="st-headline text-xl">{copy.editPet}</h1></div></header>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-24 pt-4">
        {creating ? (
          <header className="mt-6">
            <p className="st-eyebrow">{copy.helloLittle}</p>
            <h1 className="st-headline mt-2 whitespace-pre-line text-[1.7rem] leading-snug text-[#163e2e]">{copy.setupTitle}</h1>
            <p className="mt-2 text-sm leading-6 text-[#3e6274]">{copy.setupBody}</p>
          </header>
        ) : null}
        <div className="mt-1">{children}</div>
      </main>
    </div>
  );
}
