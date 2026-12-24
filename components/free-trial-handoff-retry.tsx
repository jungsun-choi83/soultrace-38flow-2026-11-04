"use client";

import Link from "next/link";
import { useLocale } from "@/components/locale-provider";

export function FreeTrialHandoffRetry() {
  const { lang } = useLocale();
  const isEnglish = lang === "en";
  return (
    <main className="grid min-h-[100svh] place-items-center bg-[#F8F5EE] px-5 text-[#2F352D]">
      <section className="w-full max-w-md rounded-3xl border border-[#E5DFD3] bg-white p-7 text-center shadow-sm">
        <h1 className="text-xl font-semibold">{isEnglish ? "Your Polaroid is still here" : "폴라로이드가 아직 이 브라우저에 있어요"}</h1>
        <p className="mt-3 text-sm leading-6 text-[#5E6058]">
          {isEnglish
            ? "The account handoff could not be completed. Your guest result has not been deleted or attached to another account. Retry the handoff, or reopen the browser copy."
            : "계정으로 결과를 옮기지 못했어요. 게스트 결과는 삭제되거나 다른 계정에 연결되지 않았어요. 다시 시도하거나 이 브라우저에 보관된 결과를 열어 주세요."}
        </p>
        <div className="mt-6 grid gap-3">
          <Link href="/try/save" className="rounded-full bg-[#526447] px-5 py-3 text-sm font-semibold text-white">
            {isEnglish ? "Retry account handoff" : "계정 연결 다시 시도"}
          </Link>
          <Link href="/try?resume=1" className="rounded-full border border-[#E5DFD3] px-5 py-3 text-sm font-medium">
            {isEnglish ? "Reopen this browser's Polaroid" : "이 브라우저의 폴라로이드 다시 열기"}
          </Link>
        </div>
      </section>
    </main>
  );
}
