"use client";

import { LanguageToggle } from "@/components/language-toggle";
import { useLocale } from "@/components/locale-provider";
import { POSE_ART } from "@/lib/pose-art";
import Image from "next/image";
import Link from "next/link";

const COPY = {
  ko: {
    eyebrow: "Your Pet's Eternal Presence.",
    title: "반려동물의 마음을",
    titleSecond: "평생의 기억으로 남기세요",
    body: "사진 한 장과 이름이면 충분해요. 회원가입이나 결제 없이도 우리 아이의 첫 폴라로이드를 바로 만들어 볼 수 있습니다.",
    start: "우리 아이 첫 폴라로이드 만들기",
    guestNote: "회원가입 없이 먼저 체험해 보세요",
    login: "로그인",
    existingLogin: "이미 계정이 있어요 · 로그인",
    skip: "소개 건너뛰기",
    artworkLabel: "Goya · Spring Story",
    artworkAlt: "벚꽃이 핀 정원 길을 걷는 시바견의 따뜻한 일러스트",
  },
  en: {
    eyebrow: "Your Pet's Eternal Presence.",
    title: "Keep your pet close",
    titleSecond: "in memories that last a lifetime",
    body: "A photo and a name are all you need. Make your pet's first Polaroid without signing up or paying.",
    start: "Make your pet's first Polaroid",
    guestNote: "Try it as a guest, with no account needed",
    login: "Sign in",
    existingLogin: "Already have an account? Sign in",
    skip: "Skip introduction",
    artworkLabel: "Goya · Spring Story",
    artworkAlt: "A warm illustration of a Shiba Inu walking along a cherry blossom garden path",
  },
} as const;

const SIGN_IN_HREF = "/auth?returnTo=%2Fdashboard&mode=signin";

export function FreeTrialStart() {
  const { lang } = useLocale();
  const copy = COPY[lang === "en" ? "en" : "ko"];

  return (
    <main
      className="min-h-[100svh] bg-[#F8F5EE] text-[#2F352D]"
      style={{ fontFamily: "var(--font-noto-sans-kr), sans-serif" }}
    >
      <div className="mx-auto flex min-h-[100svh] w-full max-w-[1200px] flex-col px-5 py-5 sm:px-6 sm:py-6 md:px-8 md:py-8">
        <header className="flex items-center justify-between gap-3">
          <Link
            href="/"
            aria-label="SoulTrace"
            className="text-[1.55rem] font-semibold tracking-[-0.04em] text-[#2F352D] sm:text-[1.75rem]"
            style={{ fontFamily: "var(--font-cormorant), Georgia, serif" }}
          >
            SoulTrace
          </Link>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <LanguageToggle tone="paper" />
            <Link
              href={SIGN_IN_HREF}
              className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-[#5E6058] transition-colors hover:text-[#2F352D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] sm:px-4"
            >
              {copy.login}
            </Link>
          </div>
        </header>

        <section className="flex flex-1 flex-col justify-center gap-7 py-8 sm:gap-8 sm:py-10 md:grid md:grid-cols-12 md:items-center md:gap-8 md:py-12 lg:gap-12">
          <div className="w-full md:col-span-6">
            <figure className="rounded-[24px] border border-[#E5DFD3] bg-white p-2.5 shadow-[0_4px_16px_rgba(28,28,25,0.04)] sm:rounded-[28px] sm:p-3">
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[17px] bg-[#F3EFE6] sm:rounded-[20px]">
                <Image
                  src={POSE_ART.shibaSpring}
                  alt={copy.artworkAlt}
                  fill
                  priority
                  sizes="(max-width: 767px) 100vw, 50vw"
                  className="object-cover object-[center_40%]"
                />
              </div>
              <figcaption className="flex items-center justify-between gap-3 px-2 pb-1 pt-3 sm:px-3">
                <span
                  className="text-base font-medium text-[#2F352D] sm:text-lg"
                  style={{ fontFamily: "var(--font-cormorant), Georgia, serif" }}
                >
                  {copy.artworkLabel}
                </span>
                <span
                  className="text-xs tabular-nums text-[#5E6058]"
                  style={{ fontFamily: "var(--font-courier-prime), monospace" }}
                >
                  2026
                </span>
              </figcaption>
            </figure>
          </div>

          <div className="flex flex-col gap-5 md:col-span-6 md:gap-6">
            <div className="flex flex-col gap-2.5 sm:gap-3">
              <p
                className="text-lg font-medium text-[#526447] sm:text-xl"
                style={{ fontFamily: "var(--font-cormorant), Georgia, serif" }}
              >
                {copy.eyebrow}
              </p>
              <h1 className="text-[26px] font-semibold leading-[1.32] tracking-[-0.025em] text-[#2F352D] text-balance sm:text-[30px] md:text-[34px] lg:text-[40px]">
                {copy.title}
                <br />
                {copy.titleSecond}
              </h1>
              <p className="max-w-prose text-[15px] leading-[1.75] text-[#5E6058] sm:text-base">
                {copy.body}
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <Link
                href="/try"
                className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-[#526447] px-5 py-3.5 text-center text-sm font-semibold leading-5 text-white transition-colors hover:bg-[#43543A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] sm:text-base"
              >
                <span aria-hidden="true" className="text-lg leading-none">✦</span>
                <span>{copy.start}</span>
              </Link>
              <p className="text-center text-sm leading-6 text-[#5E6058]">
                {copy.guestNote}
              </p>
            </div>
          </div>
        </section>

        <footer className="flex items-center justify-between gap-3 border-t border-[#E5DFD3] pt-4 sm:gap-4">
          <Link
            href={SIGN_IN_HREF}
            className="text-sm font-medium text-[#705A42] underline-offset-4 transition-colors hover:text-[#526447] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]"
          >
            {copy.existingLogin}
          </Link>
          <Link
            href="/try"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[#5E6058] transition-colors hover:text-[#2F352D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]"
          >
            <span>{copy.skip}</span>
            <svg viewBox="0 0 24 24" className="size-4" fill="none" aria-hidden="true">
              <path d="M5 12h13M13 6l6 6-6 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        </footer>
      </div>
    </main>
  );
}
