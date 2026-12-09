"use client";

import { StoryBackArrow } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { useLocale } from "@/components/locale-provider";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";
import type { LifeStatus } from "@/lib/pet-first-archive";
import Link from "next/link";
import type { ReactNode } from "react";

export function FlowNote({
  title,
  body,
  links,
  art,
  lifeStatus = "unspecified",
  tab = "home",
  signedIn = false,
  showTabs = true,
  petId = null,
  backHref,
  children,
}: {
  title: string;
  body: string;
  links: { href: string; label: string }[];
  art?: string;
  lifeStatus?: LifeStatus;
  tab?: "home" | "memories" | "create" | "pet";
  signedIn?: boolean;
  showTabs?: boolean;
  /** Selected pet, so the tab bar keeps it. */
  petId?: string | null;
  /** Screen content shown between the body text and the links. */
  children?: ReactNode;
  /** Shows the existing small back arrow: the screen that opened this one, else this fallback. */
  backHref?: string;
}) {
  const { lang, t } = useLocale();
  const copy = petFirstCopy(lang);
  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${lang === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-5 pb-8 pt-8">
        {backHref ? <div className="-mt-4 mb-2"><StoryBackArrow fallback={backHref} label={t("landing.navBack")} /></div> : null}
        {art ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={art} alt="" className="mb-5 aspect-[4/3] w-full rounded-[22px] bg-[#f6ebe3] object-contain object-center" />
        ) : null}
        <h1 className="st-headline text-[1.7rem] leading-snug text-[#163e2e]">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-[#3e6274]">{body}</p>
        {children}
        <div className="mt-6 grid gap-3">
          {links.map((link) => (
            <Link key={`${link.href}-${link.label}`} href={link.href} className="st-btn st-btn-primary w-full">
              {link.label}
            </Link>
          ))}
        </div>
      </main>
      {showTabs ? <StoryTabbar current={tab} {...storyTabProps(copy, petId, signedIn, lifeStatus)} /> : null}
    </div>
  );
}
