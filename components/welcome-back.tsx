"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { LanguageToggle } from "@/components/language-toggle";
import { useLocale } from "@/components/locale-provider";
import { showNotice } from "@/components/notice-toast";
import { CLEAN_ART, cleanArtSize } from "@/lib/design-art";
import { petHomeHref } from "@/lib/entry-branch";
import type { HomePet } from "@/lib/pet-first-archive-data";

export type WelcomePet = Pick<HomePet, "petId" | "petName" | "lifeStatus" | "avatarUrl" | "avatarFullUrl">;

const PORTRAIT_CLASS = "aspect-[4/5] w-full shrink-0 object-cover";
/** Cards on the first phone screen; later ones load as they scroll near. */
const FIRST_SCREEN_CARDS = 4;

/** The small display copy first, then the original in case only the copy is broken. */
export function portraitSources(pet: Pick<WelcomePet, "avatarUrl" | "avatarFullUrl">): string[] {
  return [...new Set([pet.avatarUrl, pet.avatarFullUrl].filter((url): url is string => Boolean(url)))];
}

function PetPortrait({ pet, eager }: { pet: WelcomePet; eager: boolean }) {
  const sources = portraitSources(pet);
  const [index, setIndex] = useState(0);
  const src = sources[index];
  if (!src) {
    const art = pet.lifeStatus === "memorial" ? CLEAN_ART.memorialHero : CLEAN_ART.livingHero;
    return <Image src={art} alt="" {...cleanArtSize(art)} sizes="(max-width: 512px) 50vw, 234px" loading={eager ? "eager" : "lazy"} className={PORTRAIT_CLASS} />;
  }
  const showNext = () => setIndex(index + 1);
  return (
    // Signed, expiring storage links are shown directly, like the app's other pet photos.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={src}
      // An image that failed before hydration never calls onError, so check it on mount.
      ref={(node) => { if (node?.complete && node.naturalWidth === 0) showNext(); }}
      src={src}
      alt=""
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={showNext}
      className={PORTRAIT_CLASS}
    />
  );
}

/** Changes made on this screen, so the browser's Back button (same cached props) shows them. */
const changedSinceLoad = new WeakMap<WelcomePet[], boolean>();
let lastRequest: Promise<unknown> = Promise.resolve();

/** Sent in order, and kept going while the next page opens. True only when the server confirmed it. */
function sendPreference(method: "PUT" | "DELETE", petId?: string): Promise<boolean> {
  const request = lastRequest
    .then(() => fetch("/api/account/remembered-pet", {
      method,
      cache: "no-store",
      keepalive: true,
      signal: AbortSignal.timeout(10_000),
      ...(petId ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ petId }) } : {}),
    }))
    .then((response) => response.ok, () => false);
  lastRequest = request;
  return request;
}

export function WelcomeBack({ pets, displayName, remembered = false }: { pets: WelcomePet[]; displayName?: string | null; remembered?: boolean }) {
  const { lang } = useLocale();
  const [saved, setSaved] = useState(() => changedSinceLoad.get(pets) ?? remembered);
  const [remember, setRemember] = useState(saved);
  const [clearFailed, setClearFailed] = useState(false);

  /** Ticking waits for a pet; unticking a saved choice clears it now. */
  async function toggleRemember(next: boolean) {
    setRemember(next);
    setClearFailed(false);
    if (next || !saved) return;
    if (await sendPreference("DELETE")) {
      changedSinceLoad.set(pets, false);
      setSaved(false);
    } else {
      setRemember(true);
      setClearFailed(true);
    }
  }

  /** Never holds up opening the pet. A failed save keeps the earlier choice and says so on the page now open. */
  async function savePet(petId: string) {
    if (await sendPreference("PUT", petId)) changedSinceLoad.set(pets, true);
    else showNotice({ ko: "선택을 저장하지 못했어요. 다시 시도해 주세요.", en: "Couldn't save your choice. Try again later." });
  }

  const ko = lang !== "en";
  const name = displayName?.trim();
  return (
    <div className="st-paper st-body min-h-[100svh] !bg-[#F8F5EE] !bg-none text-[#2F352D]">
      <header className="mx-auto flex w-full max-w-lg items-center justify-between gap-3 px-4 py-4">
        <span className="st-headline text-xl tracking-wide">SoulTrace</span>
        <LanguageToggle tone="paper" compact touch />
      </header>
      <main className="mx-auto w-full max-w-lg px-4 pb-10 pt-6 sm:pt-10">
        <div className="mb-5 text-center">
          <h1 className="st-headline break-words text-[28px] leading-tight [overflow-wrap:anywhere]">
            {ko ? (name ? `${name}님, 다시 만나 반가워요` : "다시 만나 반가워요") : (name ? `Welcome back, ${name}` : "Welcome back")}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#5E6058]">{ko ? "오늘은 어떤 아이를 만나러 갈까요?" : "Who would you like to visit today?"}</p>
          <label className="mx-auto mt-3 flex min-h-11 w-fit max-w-full cursor-pointer items-center gap-3 px-2 py-1 text-left">
            <input type="checkbox" checked={remember} onChange={(event) => void toggleRemember(event.target.checked)} aria-describedby="remember-choice-hint" className="size-5 shrink-0 cursor-pointer accent-[#526447]" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[#526447]">{ko ? "선택한 아이 기억하기" : "Remember my choice"}</span>
              <span id="remember-choice-hint" className="block text-xs leading-relaxed text-[#5E6058]">{ko ? "이 기기에서 다음부터 바로 만나러 가요" : "Go straight to this pet next time on this device"}</span>
            </span>
          </label>
          {clearFailed ? <p role="alert" className="mt-1 text-xs text-[#9b5b42]">{ko ? "기억한 선택을 지우지 못했어요. 다시 시도해 주세요." : "Your choice couldn't be cleared. Please try again."}</p> : null}
        </div>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-4" aria-label={ko ? "아이 선택" : "Choose a pet"}>
          {pets.map((pet, index) => {
            const memorial = pet.lifeStatus === "memorial";
            const status = memorial ? (ko ? "마음속에 함께" : "In memory") : pet.lifeStatus === "living" ? (ko ? "함께하는 중" : "Together") : (ko ? "상태 확인 필요" : "Status needed");
            return <li key={pet.petId} className="min-w-0">
              <Link href={petHomeHref(pet.petId, pet.lifeStatus)} onClick={() => { if (remember) void savePet(pet.petId); }} className="flex h-full flex-col overflow-hidden rounded-[22px] border border-[#E5DFD3] bg-white shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#526447]">
                <PetPortrait key={portraitSources(pet).join(" ")} pet={pet} eager={index < FIRST_SCREEN_CARDS} />
                <div className="flex flex-1 flex-col items-center px-2 py-3 text-center">
                  {/* Names (40 characters at most) show in full; cards in a row share one height and status line. */}
                  <h2 className="st-headline mb-2 w-full text-balance break-words text-xl leading-tight [overflow-wrap:anywhere]">{pet.petName}</h2>
                  <span className={`mt-auto inline-block max-w-full rounded-full px-2.5 py-1 text-xs ${memorial ? "bg-[#F3F0F8] text-[#71618D]" : "bg-[#EEF1E8] text-[#526447]"}`}>{status}</span>
                </div>
              </Link>
            </li>;
          })}
        </ul>
        <Link href="/my/pets/new" className="mt-7 flex min-h-12 items-center justify-center gap-2 rounded-full border border-[#9BAA8D] px-4 py-3 text-center text-sm font-semibold text-[#526447] hover:bg-[#EEF1E8] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#526447]">
          <span aria-hidden="true">＋</span>{ko ? "다른 아이 등록하기" : "Add another pet"}
        </Link>
      </main>
    </div>
  );
}
