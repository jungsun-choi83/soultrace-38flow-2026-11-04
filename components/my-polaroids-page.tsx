"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LuChevronLeft, LuDownload, LuHeart, LuMail, LuShare2 } from "@/components/icons";
import { archiveItems, resolveArtwork, type Creation, type SavedLetter } from "@/lib/artwork-archive";
import { artworkHref, memoriesTimelineHref } from "@/lib/memory-library";
import { withBack } from "@/lib/back-link";
import { fetchMyPolaroids, myPolaroidImageUrl, type SavedSeasonalPolaroid } from "@/lib/my-polaroids-client";
import { storyTabProps } from "@/lib/story-tabs";
import { petFirstCopy } from "@/lib/storybook-copy";
import { useLocale } from "./locale-provider";
import type { MemoriesPet } from "./memories-archive";
import { PetContextSelector } from "./pet-context-selector";
import { SavedPolaroid, sceneTitle, sendArchiveFile, type FileAction } from "./saved-polaroid";
import { BackFromUrlLink } from "./storybook/story-back";
import { StoryTabbar } from "./storybook/story-tabbar";

async function fetchLetters(petId: string, signal: AbortSignal): Promise<SavedLetter[]> {
  const response = await fetch("/api/my/pets/" + encodeURIComponent(petId) + "/memories?scope=meta&only=letters",
    { signal, cache: "no-store" });
  if (!response.ok) throw new Error("letters_unavailable");
  const body = await response.json();
  if (!Array.isArray(body.letters)) throw new Error("letters_invalid");
  return body.letters;
}

function readFavorites(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter(value => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function Thumbnail({ item }: { item: SavedSeasonalPolaroid }) {
  const { t } = useLocale();
  const [broken, setBroken] = useState(false);
  return broken ? <span className="grid size-20 shrink-0 place-items-center rounded-xl bg-[#F8F5EE] p-1 text-center text-xs">{t("myPolaroids.imageUnavailable")}</span>
    // Private image reads need the viewer’s session cookies.
    // eslint-disable-next-line @next/next/no-img-element
    : <img alt="" loading="lazy" className="size-20 shrink-0 rounded-xl object-cover"
        src={myPolaroidImageUrl(item.resultId, item.source)} onError={() => setBroken(true)} />;
}

export function MyPolaroidsPage({ pet, pets, viewerKey }: {
  pet: MemoriesPet; pets: MemoriesPet[]; viewerKey: string;
}) {
  const { lang, t } = useLocale();
  const ko = lang === "ko";
  const params = useSearchParams();
  const memorial = pet.lifeStatus === "memorial";
  const branch = memorial ? "memorial" : "living";
  const accent = memorial ? "text-[#756580]" : "text-[#526447]";
  const selected = memorial ? "bg-[#82738E] text-white" : "bg-[#526447] text-white";
  const filters = {
    all: ko ? "전체" : "All", letter: ko ? "편지" : "Letters",
    polaroid: ko ? "폴라로이드" : "Polaroids", favorites: ko ? "즐겨찾기" : "Favorites",
  };
  const filter = params.get("filter") ?? (params.get("category") === "letter" ? "letter" : "all");
  const detail = params.get("artwork");
  const href = (petId: string, tab: string, id?: string) => {
    const back = params.get("back");
    return artworkHref(petId, id) + "&filter=" + encodeURIComponent(tab) + (back ? "&back=" + encodeURIComponent(back) : "");
  };
  const archiveHref = href(pet.petId, filter);
  const storageKey = "soultrace:archive:favorites:" + viewerKey + ":" + pet.petId;
  const [favorites, setFavorites] = useState(() => readFavorites(storageKey));
  const [localError, setLocalError] = useState(false);
  const [data, setData] = useState<{ items: Creation[]; partial: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [job, setJob] = useState<{ action: FileAction; item: SavedSeasonalPolaroid } | null>(null);
  const [fileError, setFileError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.allSettled([fetchLetters(pet.petId, signal), fetchMyPolaroids(signal, pet.petId)])
      .then(([letters, photos]) => {
        if (signal.aborted) return;
        setData({
          items: archiveItems(pet.petId, letters.status === "fulfilled" ? letters.value : [],
            photos.status === "fulfilled" ? photos.value : []),
          partial: letters.status === "rejected" || photos.status === "rejected",
        });
      });
    return () => controller.abort();
  }, [pet.petId, attempt]);

  function toggle(key: string) {
    const next = favorites.includes(key) ? favorites.filter(value => value !== key) : [...favorites, key];
    setFavorites(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { setLocalError(true); }
  }

  function deliver(entry: Creation, action: FileAction) {
    setFileError(false);
    if (entry.kind === "polaroid") return setJob({ action, item: entry.item });
    const text = [entry.item.title, entry.item.content].filter(Boolean).join("\n\n");
    void sendArchiveFile(new File([text], "soultrace-letter.txt", { type: "text/plain" }), action)
      .catch(() => setFileError(true));
  }

  const items = data?.items ?? [];
  const visible = items.filter(entry => filter === "favorites" ? favorites.includes(entry.key)
    : filter === "polaroid" || filter === "letter" ? entry.kind === filter : true);
  const current = detail && resolveArtwork(items, detail);
  if (current) return <SavedPolaroid key={detail + lang} item={current} memorial={memorial} archiveHref={archiveHref} />;

  return <div className="st-paper st-body flex h-dvh flex-col overflow-hidden !bg-[#F8F5EE] !bg-none text-[#2F352D]">
    <main className="mx-auto min-h-0 w-full max-w-md flex-1 overflow-y-auto pb-6">
      <header className="sticky top-0 z-20 space-y-4 bg-[#F8F5EE]/95 px-4 pt-5 pb-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <BackFromUrlLink fallback={memoriesTimelineHref(pet.petId, branch)} ariaLabel={ko ? "뒤로" : "Back"}
            className="grid size-10 shrink-0 place-items-center rounded-full border border-[#E5DFD3] bg-white">
            <LuChevronLeft className="size-5" />
          </BackFromUrlLink>
          <h1 className="st-headline min-w-0 flex-1 text-lg leading-tight">{ko ? "저장한 편지와 폴라로이드" : "Saved Letters & Polaroids"}</h1>
          <PetContextSelector variant="header" pets={pets} selectedPetId={pet.petId}
            statusLabels={{ living: ko ? "곁에 있어요" : "Living with me", memorial: ko ? "추억 속에 있어요" : "In memory", unspecified: ko ? "상태 확인 필요" : "Status not set" }}
            selectedLabel={ko ? "현재 아이" : "Current pet"} manageLabel={ko ? "모든 아이 관리" : "Manage all pets"}
            manageHref={"/my/pets?pet=" + pet.petId} hrefFor={target => href(target.petId, filter)} />
        </div>
        <nav className="flex gap-1.5 overflow-x-auto text-xs font-medium">
          {Object.entries(filters).map(([id, label]) => <Link key={id} prefetch={false} scroll={false}
            aria-current={id === filter ? "page" : undefined} href={href(pet.petId, id)}
            className={"flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 " + (id === filter ? selected : "border border-[#E5DFD3] bg-white")}>
            {id === "favorites" && <LuHeart aria-hidden />}{label}
          </Link>)}
        </nav>
      </header>
      <section className="space-y-4 px-4 pt-2">
        {!data ? <p role="status" className="p-8 text-center">{ko ? "불러오는 중…" : "Loading…"}</p>
          : data.partial || detail !== null ? <div role="alert" className="space-y-3 py-6 text-center">
            <p>{detail !== null ? t("myPolaroids.imageUnavailable") : t("myPolaroids.loadError")}</p>
            <button className={"underline " + accent} onClick={() => { setData(null); setAttempt(n => n + 1); }}>{ko ? "다시 시도" : "Retry"}</button>
            {detail !== null && <Link className={"block " + accent} href={archiveHref}>{ko ? "보관함 보기" : "View Archive"}</Link>}
          </div> : !visible.length && <p className="py-12 text-center text-sm">{ko ? "아직 저장된 항목이 없어요." : "Nothing saved here yet."}</p>}
        {localError && <p role="alert">{ko ? "즐겨찾기를 이 기기에 저장하지 못했어요." : "Favorites could not be saved on this device."}</p>}
        {fileError && <p role="alert">{t("myPolaroids.downloadError")}</p>}
        {detail === null && visible.map(entry => {
          const favorite = favorites.includes(entry.key);
          const created = new Date(entry.item.createdAt);
          const date = [created.getFullYear(), created.getMonth() + 1, created.getDate()].map(n => String(n).padStart(2, "0")).join(".");
          return <article key={entry.key} className="rounded-2xl border border-[#E5DFD3] bg-white p-4 shadow-sm">
            <div className="relative">
              <button aria-pressed={favorite} aria-label={ko ? "즐겨찾기" : "Favorite"} onClick={() => toggle(entry.key)}
                className={"absolute -top-2 -right-2 grid size-10 place-items-center " + (favorite ? accent : "text-[#86877E]")}>
                <LuHeart className="size-5" fill={favorite ? "currentColor" : "none"} />
              </button>
              {entry.kind === "polaroid" ? <Link href={href(pet.petId, filter, entry.key)} prefetch={false} className="flex items-center gap-4 pr-8">
                <Thumbnail item={entry.item} />
                <div>
                  <p className={"text-xs font-medium " + accent}>{ko ? "AI 폴라로이드" : "AI Polaroid"}</p>
                  <h2 className="st-headline my-1 text-base">{entry.item.petName}, {sceneTitle(entry.item, lang)}</h2>
                  <time dateTime={entry.item.createdAt} className="font-mono text-xs text-[#707268]">{date}</time>
                </div>
              </Link> : <>
                <p className={"flex items-center gap-2 text-xs font-medium " + accent}><LuMail />{ko ? "AI 상상 창작 편지" : "AI Letter"}</p>
                <h2 className="st-headline mt-2 pr-20 text-base">{entry.item.title || pet.petName}</h2>
                <time dateTime={entry.item.createdAt} className="font-mono text-xs text-[#707268]">{date}</time>
                {entry.item.letterId ? <Link href={withBack("/letter-result?letterId=" + encodeURIComponent(entry.item.letterId), archiveHref)}
                  className={"absolute top-6 right-0 rounded-full border border-current px-3 py-1 text-xs font-medium " + accent}>
                  {ko ? "읽기" : "Read"}
                </Link> : <details className="peer group mt-2 text-sm leading-6">
                  <summary className={"absolute top-6 right-0 cursor-pointer list-none rounded-full border border-current px-3 py-1 text-xs font-medium " + accent}>
                    <span className="group-open:hidden">{ko ? "읽기" : "Read"}</span>
                    <span className="hidden group-open:inline">{ko ? "접기" : "Close"}</span>
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap break-words">{entry.item.content}</p>
                </details>}
                <p className="mt-2 line-clamp-2 break-words text-sm leading-6 text-[#62645B] peer-open:hidden">{entry.item.content}</p>
              </>}
            </div>
            <footer className={"mt-3 flex items-center justify-end gap-2 border-t border-[#EEEAE1] pt-2 " + accent}>
              {entry.kind === "polaroid" && <Link prefetch={false} href={href(pet.petId, filter, entry.key)}
                className="mr-auto text-xs font-medium underline underline-offset-4">{ko ? "폴라로이드 보기" : "View Polaroid"}</Link>}
              <button disabled={!!job} aria-label={ko ? "다운로드" : "Download"} className="grid size-10 place-items-center" onClick={() => deliver(entry, "download")}><LuDownload className="size-5" /></button>
              <button disabled={!!job} aria-label={ko ? "공유" : "Share"} className="grid size-10 place-items-center" onClick={() => deliver(entry, "share")}><LuShare2 className="size-5" /></button>
            </footer>
          </article>;
        })}
      </section>
    </main>
    {job && <SavedPolaroid item={job.item} memorial={memorial} archiveHref={archiveHref}
      exportOnly={{ action: job.action, done: failed => { setFileError(failed); setJob(null); } }} />}
    <StoryTabbar className="shrink-0 !border-[#E5DFD3] !bg-white" contentClassName="!max-w-md" current={memorial ? "journey" : "memories"} {...storyTabProps(petFirstCopy(lang), pet.petId, true, pet.lifeStatus)} />
  </div>;
}
