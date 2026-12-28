"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useBackHref, useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { storyTabProps } from "@/components/pet-first-home";
import { useLocale } from "@/components/locale-provider";
import { petFirstCopy } from "@/lib/storybook-copy";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { safeBackPath } from "@/lib/back-link";
import { PetThemeController } from "@/components/pet-theme-controller";

export type SubscriptionScreen = "usage" | "premium" | "plans" | "checkout" | "result" | "subscription";

/** `lifeStatus` is the selected pet's, for the screens with a tab bar. */
export function SubscriptionExperienceBoundary({ screen, lifeStatus = null }: { screen: SubscriptionScreen; lifeStatus?: LifeStatus | null }) {
  return <Suspense fallback={<div className="min-h-[100svh] bg-[#F8F5EE]"/>}><SubscriptionExperience screen={screen} lifeStatus={lifeStatus}/></Suspense>;
}

const title: Record<SubscriptionScreen, { en: string; ko: string }> = {
  usage: { en: "Free Usage", ko: "무료 이용 현황" },
  premium: { en: "Premium Features", ko: "프리미엄 기능" },
  plans: { en: "Compare Plans", ko: "요금제 비교" },
  checkout: { en: "Checkout", ko: "결제 확인" },
  result: { en: "Payment Result", ko: "결제 결과" },
  subscription: { en: "Subscription & Usage", ko: "구독 및 이용" },
};

function route(screen: SubscriptionScreen, petId: string | null, extra: Record<string, string> = {}) {
  const path = ({ usage: "/usage", premium: "/premium", plans: "/plans", checkout: "/checkout", result: "/orders", subscription: "/subscription" })[screen];
  const params = new URLSearchParams(extra);
  if (petId) params.set("pet", petId);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function SubscriptionExperience({ screen, lifeStatus = null }: { screen: SubscriptionScreen; lifeStatus?: LifeStatus | null }) {
  const { lang } = useLocale();
  const ko = lang === "ko";
  const copy = petFirstCopy(lang);
  const search = useSearchParams();
  const rawPet = search.get("pet");
  const petId = rawPet && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawPet) ? rawPet : null;
  const withBack = useWithBack();
  const fallback = petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets";
  const back = useBackHref(fallback);
  const returnTo = safeBackPath(search.get("returnTo")) ?? back;
  const selectedPlan: "premium" | "credits" = search.get("plan") === "credits" ? "credits" : "premium";
  const createReturn = returnTo.startsWith("/try")
    ? "/try?resume=1"
    : returnTo.startsWith("/polaroid")
      ? (petId ? `/polaroid?pet=${encodeURIComponent(petId)}&resumeDraft=1` : "/polaroid?resumeDraft=1")
      : returnTo;

  const link = (target: SubscriptionScreen, extra?: Record<string, string>) => withBack(route(target, petId, extra));
  const notice = ko
    ? "현재 결제 제공업체, 유료 요금, 크레딧 구매 및 구독 상태 연동이 설정되어 있지 않습니다. 무료 이용과 저장된 기록은 기존 규칙대로 유지됩니다."
    : "A payment provider, paid prices, credit purchases and subscription-status integration are not configured. Existing free access and saved records continue under their current rules.";

  return <div className={`st-paper st-body flex min-h-[100svh] flex-col !bg-[#F8F5EE] !bg-none text-[#2F352D] ${ko ? "break-keep" : ""}`}>
    {screen !== "subscription" && screen !== "usage" ? <PetThemeController petId={petId} /> : null}
    <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto flex w-full max-w-xl items-center gap-3">
        <Link href={back} aria-label={ko ? "뒤로" : "Back"} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xl hover:bg-[#F3EFE6]">‹</Link>
        <h1 className="st-headline min-w-0 flex-1 truncate text-base font-semibold">{title[screen][lang === "ko" ? "ko" : "en"]}</h1>
        {screen === "subscription" || screen === "usage" ? <Link href={link("usage")} className="text-xs font-semibold text-[#526447] underline underline-offset-4">{ko ? "이용" : "Usage"}</Link> : null}
      </div>
    </header>

    <main className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 pb-10 pt-5 sm:pt-7">
      {screen === "subscription" ? <>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#77786F]">{ko ? "현재 이용" : "CURRENT ACCESS"}</p>
          <h2 className="st-headline mt-2 text-xl">{ko ? "기존 무료 이용" : "Existing free access"}</h2>
          <p className="mt-2 text-sm leading-6 text-[#5E6058]">{ko ? "유료 구독이 설정되거나 확인된 기록이 없습니다. 현재 무료 생성 규칙과 저장된 결과는 그대로 적용됩니다." : "No paid subscription is configured or recorded. Existing free creation rules and saved results remain in effect."}</p>
          <div className="mt-4 divide-y divide-[#E5DFD3] rounded-xl bg-[#F3EFE6] px-4"><div className="flex items-center justify-between gap-3 py-3"><span className="text-sm">{ko ? "자동 갱신" : "Renewal"}</span><span className="text-sm text-[#77786F]">{ko ? "해당 없음" : "Not applicable"}</span></div><div className="flex items-center justify-between gap-3 py-3"><span className="text-sm">{ko ? "변경 및 해지" : "Plan changes & cancellation"}</span><span className="text-right text-xs text-[#77786F]">{ko ? "유료 구독 미설정" : "No paid subscription"}</span></div></div>
        </section>
        <section className="grid gap-3 sm:grid-cols-2">
          <Link href={link("usage")} className="rounded-2xl border border-[#E5DFD3] bg-white p-4"><span className="text-sm font-semibold">{ko ? "무료 이용 현황" : "Free Usage"}</span><span className="mt-1 block text-xs leading-5 text-[#77786F]">{ko ? "무료 규칙과 이용 기록 안내" : "Free rules and available usage information"}</span></Link>
          <Link href={link("plans")} className="rounded-2xl border border-[#E5DFD3] bg-white p-4"><span className="text-sm font-semibold">{ko ? "요금제 비교" : "Compare Plans"}</span><span className="mt-1 block text-xs leading-5 text-[#77786F]">{ko ? "현재 설정된 요금 확인" : "Review currently configured plans"}</span></Link>
        </section>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4"><h2 className="text-sm font-semibold">{ko ? "결제 내역" : "Payment history"}</h2><p className="mt-2 text-sm text-[#77786F]">{ko ? "확인된 결제 내역이 없습니다." : "There are no verified payment records."}</p></section>
        <p className="rounded-xl bg-[#F3EFE6] p-4 text-xs leading-5 text-[#5E6058]">{notice}</p>
      </> : null}

      {screen === "usage" ? <>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#77786F]">{ko ? "현재 이용" : "CURRENT ACCESS"}</p>
          <div className="mt-2 flex items-center justify-between gap-3"><h2 className="st-headline text-xl">{ko ? "무료 이용" : "Free access"}<span className="ml-2 rounded-full bg-[#EEF1E8] px-2.5 py-1 align-middle text-[11px] font-medium text-[#526447]">{ko ? "현재" : "Current"}</span></h2><Link href={link("plans")} className="shrink-0 text-xs font-semibold text-[#526447] underline underline-offset-4">{ko ? "요금제 보기" : "View plans"}</Link></div>
        </section>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5"><h2 className="text-sm font-semibold">{ko ? "생성 이용 규칙" : "Creation allowances"}</h2>
          <div className="mt-3 divide-y divide-[#E5DFD3]">
            <UsageRow label={ko ? "AI 편지" : "AI Letters"} value={ko ? "설정된 무료 한도 없음" : "No free quota configured"} detail={ko ? "저장된 편지는 반려동물 기록에 보관됩니다." : "Saved letters remain in your pet records."}/>
            <UsageRow label={ko ? "폴라로이드" : "Polaroids"} value={ko ? "반려동물별 무료 체험 1회" : "One free trial per pet"} detail={ko ? "잔여 여부는 기존 체험 흐름에서 확인합니다." : "Availability is checked by the existing trial flow."}/>
            <UsageRow label={ko ? "추가 크레딧" : "Additional credits"} value={ko ? "구매 기능 미설정" : "Purchases not configured"} detail={ko ? "크레딧 잔액을 표시할 수 없습니다." : "A credit balance is not available."}/>
          </div>
        </section>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5"><h2 className="text-sm font-semibold">{ko ? "이용 내역" : "Usage history"}</h2><p className="mt-2 text-sm leading-6 text-[#77786F]">{ko ? "현재 앱에는 요금제별 이용량 원장이 없습니다. 저장된 편지와 폴라로이드는 각 반려동물의 기록에서 확인할 수 있습니다." : "The app has no plan-based usage ledger. Saved letters and Polaroids remain available in each pet’s records."}</p><div className="mt-3 flex flex-wrap gap-2"><Link href={withBack(petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets")} className="rounded-full border border-[#E5DFD3] px-3 py-2 text-xs font-medium">{ko ? "내 아이 기록" : "Pet records"}</Link><Link href={withBack(petId ? `/my-polaroids?petId=${encodeURIComponent(petId)}` : "/my-polaroids")} className="rounded-full border border-[#E5DFD3] px-3 py-2 text-xs font-medium">{ko ? "폴라로이드" : "Polaroids"}</Link></div></section>
        <p className="rounded-xl bg-[#F3EFE6] p-4 text-xs leading-5 text-[#5E6058]">{notice}</p>
      </> : null}

      {screen === "premium" ? <>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5"><span className="inline-flex rounded-full bg-[#EEF1E8] px-3 py-1 text-xs font-semibold text-[#526447]">SoulTrace</span><h2 className="st-headline mt-3 text-xl">{ko ? "더 이어서 만들고 싶으신가요?" : "Would you like to create more?"}</h2><p className="mt-2 text-sm leading-6 text-[#5E6058]">{ko ? "기존 무료 한도에 도달했습니다. 유료 이용은 아직 설정되지 않았어요. 입력 중인 작업과 저장된 결과는 현재 규칙에 따라 보존됩니다." : "You’ve reached an existing free limit. Paid access is not configured yet. Your in-progress draft and saved results remain under the current app rules."}</p></section>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4"><h3 className="text-sm font-semibold">{ko ? "다음 단계" : "Next steps"}</h3><div className="mt-3 grid gap-2"><Link href={link("plans")} className="rounded-full bg-[#526447] px-4 py-3 text-center text-sm font-semibold text-white">{ko ? "요금제 비교" : "Compare plans"}</Link><Link href={withBack(createReturn)} className="rounded-full border border-[#E5DFD3] bg-white px-4 py-3 text-center text-sm font-semibold">{ko ? "작업으로 돌아가기" : "Return to your creation"}</Link></div></section>
        <p className="rounded-xl bg-[#F3EFE6] p-4 text-xs leading-5 text-[#5E6058]">{notice}</p>
      </> : null}

      {screen === "plans" ? <>
        <p className="text-sm leading-6 text-[#5E6058]">{ko ? "표시할 수 있는 가격과 유료 혜택이 아직 설정되지 않았습니다." : "Paid prices and benefits have not been configured."}</p>
        <PlanCard title={ko ? "무료 이용" : "Free"} current body={ko ? "현재 앱에 마련된 무료 생성 흐름을 이용합니다." : "Use the free creation flows currently available in the app."} ko={ko} />
        <PlanCard title="Premium" current={false} body={ko ? "구독 가격과 혜택 미설정" : "Subscription price and benefits unavailable"} unavailable ko={ko} />
        <PlanCard title={ko ? "추가 크레딧" : "Additional credits"} current={false} body={ko ? "크레딧 팩과 가격 미설정" : "Credit packs and prices unavailable"} unavailable ko={ko} />
        <Link href={withBack(petId ? `/create?pet=${encodeURIComponent(petId)}` : "/create")} className="block rounded-full bg-[#526447] px-4 py-3.5 text-center text-sm font-semibold text-white">{ko ? "무료 이용으로 계속하기" : "Continue with free access"}</Link>
        <p className="text-center text-xs leading-5 text-[#77786F]">{ko ? "결제는 시작되지 않습니다. 요금이 설정되면 이 화면에서 확인할 수 있습니다." : "No payment will start. Configured prices will be shown here when available."}</p>
      </> : null}

      {screen === "checkout" ? <>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#77786F]">{ko ? "선택 항목" : "SELECTED ITEM"}</p><h2 className="st-headline mt-2 text-xl">{selectedPlan === "credits" ? (ko ? "추가 크레딧" : "Additional credits") : "Premium"}</h2><div className="mt-4 flex items-center justify-between border-t border-[#E5DFD3] pt-4"><span className="text-sm">{ko ? "결제 금액" : "Amount due"}</span><span className="text-sm font-semibold">{ko ? "미설정" : "Not configured"}</span></div></section>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-5"><h3 className="text-sm font-semibold">{ko ? "결제 수단" : "Payment method"}</h3><p className="mt-2 text-sm leading-6 text-[#77786F]">{ko ? "결제 제공업체가 연결되지 않았습니다." : "No payment provider is connected."}</p><label className="mt-4 flex items-start gap-3 border-t border-[#E5DFD3] pt-4 text-xs leading-5 text-[#5E6058]"><input type="checkbox" disabled className="mt-0.5 accent-[#526447]"/><span>{ko ? "필수 동의 항목은 결제 기능 준비 후 표시됩니다." : "Required consent will be presented when checkout is available."}</span></label></section>
        <button type="button" disabled className="w-full cursor-not-allowed rounded-full bg-[#526447]/50 px-4 py-3.5 text-sm font-semibold text-white">{ko ? "결제 기능 준비 중" : "Payment unavailable"}</button>
        <div className="grid gap-2 sm:grid-cols-2"><Link href={link("plans")} className="rounded-full border border-[#E5DFD3] px-4 py-3 text-center text-sm font-semibold">{ko ? "요금제 다시 보기" : "Review plans"}</Link><Link href={withBack(createReturn)} className="rounded-full border border-[#E5DFD3] px-4 py-3 text-center text-sm font-semibold">{ko ? "만들기로 돌아가기" : "Return to creation"}</Link></div>
        <p className="rounded-xl bg-[#F3EFE6] p-4 text-xs leading-5 text-[#5E6058]">{notice}</p>
      </> : null}

      {screen === "result" ? <>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-6 text-center"><span aria-hidden="true" className="mx-auto grid size-12 place-items-center rounded-full bg-[#F3EFE6] text-xl text-[#77786F]">—</span><h2 className="st-headline mt-4 text-xl">{ko ? "확인된 결제 결과가 없습니다" : "No verified payment result"}</h2><p className="mt-2 text-sm leading-6 text-[#5E6058]">{ko ? "결제가 시작되지 않았거나 서버에서 확인된 주문이 없습니다. 성공, 대기 또는 실패 상태를 임의로 표시하지 않습니다." : "No payment was started or no server-confirmed order exists. A success, pending or failure state cannot be shown without a verified transaction."}</p></section>
        <div className="grid gap-2 sm:grid-cols-2"><Link href={link("plans")} className="rounded-full border border-[#E5DFD3] bg-white px-4 py-3 text-center text-sm font-semibold">{ko ? "요금제 확인" : "Review plans"}</Link><Link href={withBack(createReturn)} className="rounded-full bg-[#526447] px-4 py-3 text-center text-sm font-semibold text-white">{ko ? "만들기로 돌아가기" : "Return to creation"}</Link></div>
      </> : null}
    </main>
    {(screen === "subscription" || screen === "usage") ? <StoryTabbar current="pet" {...storyTabProps(copy, petId, true, lifeStatus)} /> : null}
  </div>;
}

function UsageRow({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="py-3 first:pt-0 last:pb-0"><div className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm font-medium">{label}</span><span className="text-xs font-semibold text-[#526447]">{value}</span></div><p className="mt-1 text-xs leading-5 text-[#77786F]">{detail}</p></div>;
}

function PlanCard({ title, body, current, unavailable = false, ko }: { title: string; body: string; current: boolean; unavailable?: boolean; ko: boolean }) {
  return <section className={`rounded-2xl border bg-white p-4 ${current ? "border-[#9BAA8D] ring-1 ring-[#9BAA8D]" : "border-[#E5DFD3]"}`}><div className="flex items-center justify-between gap-3"><h2 className="st-headline text-lg">{title}</h2>{current ? <span className="rounded-full bg-[#EEF1E8] px-2.5 py-1 text-[11px] font-semibold text-[#526447]">{ko ? "현재" : "Current"}</span> : unavailable ? <span className="text-[11px] text-[#77786F]">{ko ? "이용 불가" : "Unavailable"}</span> : null}</div><p className="mt-2 text-sm leading-5 text-[#77786F]">{body}</p>{current ? null : <button type="button" disabled className="mt-3 rounded-full border border-[#E5DFD3] px-3 py-1.5 text-xs text-[#77786F]">{ko ? "선택 불가" : "Not selectable"}</button>}</section>;
}
