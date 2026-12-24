"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  groupLibraryByMonthAndDay,
  groupLibraryIntoYearFolders,
  sortLibraryItems,
  type MemoryLibraryItem,
} from "@/lib/memory-library";
import { timelineDay } from "@/lib/pet-first-archive";

const BATCH_SIZE = 120;

export function MemorialPhotoGallery({
  timeline,
  petName,
  lang,
}: {
  timeline: MemoryLibraryItem[];
  petName: string;
  lang: string;
}) {
  const ko = lang === "ko";
  const copy = ko
    ? { scenes: "함께한 장면들", years: "함께한 시간", album: "사진 모아보기", all: "전체 사진", back: "추모관으로 돌아가기", empty: "아직 이곳에 사진이 없어요.", previous: "이전 사진", next: "다음 사진", close: "사진 닫기", month: (month: string) => { const [y, m] = month.split("-"); return `${y}년 ${Number(m)}월`; } }
    : { scenes: "Scenes we shared", years: "Through the years", album: "Photo album", all: "View all", back: "Return to Memorial Hall", empty: "There are no photos here yet.", previous: "Previous photo", next: "Next photo", close: "Close photo", month: (month: string) => new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`)) };
  const photoItems = useMemo(() => sortLibraryItems(timeline
    .filter((item) => item.kind === "photo")
    .map((item) => ({ ...item, assets: item.assets.filter((asset) => asset.contentType.startsWith("image/")) }))
    .filter((item) => item.assets.length > 0)), [timeline]);
  const years = useMemo(() => groupLibraryIntoYearFolders(photoItems), [photoItems]);
  const months = useMemo(() => groupLibraryByMonthAndDay(photoItems), [photoItems]);
  const photos = useMemo(() => photoItems.flatMap((item) => item.assets.map((asset) => ({ item, asset }))), [photoItems]);
  const [view, setView] = useState<"closed" | "all" | string>("closed");
  const [visibleCount, setVisibleCount] = useState(BATCH_SIZE);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const albumRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const touchStartX = useRef<number | null>(null);

  const activePhotos = useMemo(() => view === "closed" ? [] : view === "all"
    ? photos
    : photos.filter(({ item }) => timelineDay(item).startsWith(`${view}-`)), [photos, view]);
  const selectedIndex = activePhotos.findIndex(({ asset }) => asset.assetId === selectedAssetId);
  const selected = selectedIndex >= 0 ? activePhotos[selectedIndex] : null;

  useEffect(() => {
    if (view === "closed") return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [view]);

  useEffect(() => {
    if (view === "closed" || visibleCount >= activePhotos.length || selectedAssetId) return;
    const root = albumRef.current;
    const target = sentinelRef.current;
    if (!root || !target) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisibleCount((count) => Math.min(count + BATCH_SIZE, activePhotos.length));
    }, { root, rootMargin: "500px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [activePhotos.length, selectedAssetId, view, visibleCount]);

  useEffect(() => {
    if (view === "closed") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (selectedAssetId) setSelectedAssetId(null);
        else setView("closed");
      } else if (selectedAssetId && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        const index = activePhotos.findIndex(({ asset }) => asset.assetId === selectedAssetId);
        const next = index + (event.key === "ArrowLeft" ? -1 : 1);
        if (next >= 0 && next < activePhotos.length) setSelectedAssetId(activePhotos[next].asset.assetId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function openGallery(nextView: "all" | string) {
    setView(nextView);
    setVisibleCount(BATCH_SIZE);
    setSelectedAssetId(null);
  }

  function closeGallery() {
    setSelectedAssetId(null);
    setView("closed");
  }

  return (
    <>
      <section className="mt-8" aria-labelledby="memorial-scenes">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id="memorial-scenes" className="st-headline text-xl text-[#163e2e]">{copy.scenes}</h2>
          {photos.length > 0 ? <button type="button" onClick={() => openGallery("all")} className="text-xs font-medium text-[#3e6274] underline underline-offset-2">{copy.all}</button> : null}
        </div>
        {photos.length ? (
          <div className={`grid gap-1.5 overflow-hidden rounded-xl ${scenesLayout(photos.length)}`}>
            {photos.slice(0, 6).map(({ item, asset }, index) => (
              <button key={asset.assetId} type="button" onClick={() => { openGallery("all"); setSelectedAssetId(asset.assetId); }} className={`group relative min-h-0 overflow-hidden rounded-lg bg-[#dce8e5] ${sceneTile(index, photos.length)}`} aria-label={item.title || petName}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {asset.thumbUrl ? <img src={asset.thumbUrl} alt={item.title || petName} loading={index < 2 ? "eager" : "lazy"} decoding="async" className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]" /> : null}
              </button>
            ))}
          </div>
        ) : <p className="rounded-xl bg-[#eff3eb] px-4 py-4 text-sm text-[color:var(--st-text-soft)]">{copy.empty}</p>}
      </section>

      {years.length ? (
        <section className="mt-8" aria-labelledby="memorial-years">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 id="memorial-years" className="st-headline text-xl text-[#163e2e]">{copy.years}</h2>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
            {years.map((year) => {
              const yearPhotos = year.months.flatMap((month) => month.days.flatMap((day) => day.items.flatMap((item) => item.assets.map((asset) => ({ item, asset })))));
              const covers = yearPhotos.slice(0, 4);
              return (
                <button key={year.year} type="button" onClick={() => openGallery(year.year)} className="group min-w-0 text-left">
                  <span className={`grid aspect-square grid-cols-2 grid-rows-2 gap-1 overflow-hidden rounded-xl bg-[#dce8e5] ${covers.length === 1 ? "grid-cols-1 grid-rows-1" : ""}`}>
                    {covers.map(({ item, asset }) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      asset.thumbUrl ? <img key={asset.assetId} src={asset.thumbUrl} alt={item.title || petName} loading="lazy" decoding="async" className="h-full w-full min-h-0 min-w-0 object-cover" /> : <span key={asset.assetId} className="min-h-0 min-w-0 bg-[#dce8e5]" />
                    ))}
                  </span>
                  <span className="mt-2 block text-sm font-medium text-[#315c4d]">{year.year}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {view !== "closed" ? (
        <div className="fixed inset-0 z-[90] flex flex-col bg-[#f2f3ed] text-[#234d43]" role="dialog" aria-modal="true" aria-label={view === "all" ? copy.album : `${view}`}>
          <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[#d7dfd9] px-4 py-3 sm:px-8">
            <button type="button" onClick={closeGallery} className="min-h-11 rounded-full px-3 text-sm text-[#465f53] hover:bg-[#e6ece5]">‹ <span className="hidden sm:inline">{copy.back}</span><span className="sm:hidden">{copy.close}</span></button>
            <div className="min-w-0 text-center"><h2 className="st-headline truncate text-xl">{view === "all" ? copy.album : view}</h2></div>
            <span className="w-10" />
          </header>
          <div ref={albumRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-8 pt-3 sm:px-6">
            {activePhotos.length ? months.filter((month) => view === "all" || month.key.startsWith(`${view}-`)).map((month) => {
              const monthPhotos = month.days.flatMap((day) => day.items.flatMap((item) => item.assets.map((asset) => ({ item, asset }))));
              const monthStart = activePhotos.findIndex(({ asset }) => asset.assetId === monthPhotos[0]?.asset.assetId);
              const localLimit = Math.max(0, Math.min(monthPhotos.length, visibleCount - monthStart));
              if (!localLimit) return null;
              return (
                <section key={month.key} className="mb-5">
                  <h3 className="mb-2 px-1 text-sm font-medium text-[#546b60]">{copy.month(month.key)}</h3>
                  <div className="grid grid-cols-4 gap-0.5 sm:grid-cols-6 sm:gap-1">
                    {monthPhotos.slice(0, localLimit).map(({ item, asset }) => (
                      <button key={asset.assetId} type="button" data-asset-id={asset.assetId} onClick={() => setSelectedAssetId(asset.assetId)} className="relative aspect-square overflow-hidden bg-[#dce8e5] focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#839b75]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {asset.thumbUrl ? <img src={asset.thumbUrl} alt={item.title || petName} loading="lazy" decoding="async" className="h-full w-full object-cover" /> : null}
                      </button>
                    ))}
                  </div>
                </section>
              );
            }) : <p className="mx-auto mt-12 max-w-sm px-6 text-center text-sm text-[color:var(--st-text-soft)]">{copy.empty}</p>}
            {visibleCount < activePhotos.length ? <div ref={sentinelRef} className="h-8" aria-hidden="true" /> : null}
          </div>
          {selected ? (
            <div className="fixed inset-0 z-[95] flex items-center justify-center bg-[#101713]/95 p-2 sm:p-8" onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null; }} onTouchEnd={(event) => { const end = event.changedTouches[0]?.clientX; if (touchStartX.current !== null && end !== undefined && Math.abs(end - touchStartX.current) > 45) { const next = selectedIndex + (end < touchStartX.current ? 1 : -1); if (next >= 0 && next < activePhotos.length) setSelectedAssetId(activePhotos[next].asset.assetId); } touchStartX.current = null; }}>
              <button type="button" onClick={() => setSelectedAssetId(null)} className="absolute right-3 top-3 z-10 min-h-11 rounded-full bg-black/35 px-4 text-sm text-white sm:right-6 sm:top-6">{copy.close} ×</button>
              <button type="button" disabled={selectedIndex === 0} onClick={() => { if (selectedIndex > 0) setSelectedAssetId(activePhotos[selectedIndex - 1].asset.assetId); }} aria-label={copy.previous} className="absolute left-1 z-10 min-h-12 rounded-full bg-black/35 px-3 text-3xl text-white disabled:opacity-25 sm:left-5 sm:px-4">‹</button>
              {/* Full-size signed media is used only after a photo is opened. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={selected.asset.url} alt={selected.item.title || petName} className="max-h-[88dvh] max-w-[90vw] select-none object-contain" draggable={false} />
              <button type="button" disabled={selectedIndex === activePhotos.length - 1} onClick={() => { if (selectedIndex < activePhotos.length - 1) setSelectedAssetId(activePhotos[selectedIndex + 1].asset.assetId); }} aria-label={copy.next} className="absolute right-1 z-10 min-h-12 rounded-full bg-black/35 px-3 text-3xl text-white disabled:opacity-25 sm:right-5 sm:px-4">›</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function scenesLayout(count: number) {
  if (count === 1) return "aspect-square grid-cols-1";
  if (count === 2) return "aspect-[2/1] grid-cols-2";
  if (count === 3) return "aspect-square grid-cols-2 grid-rows-2";
  return "aspect-square grid-cols-3 grid-rows-3";
}

function sceneTile(index: number, count: number) {
  if (count === 3) return index === 0 ? "row-span-2" : "";
  if (count >= 4) {
    if (index === 0) return "col-span-2 row-span-2";
    if (count === 4 && index === 3) return "col-span-3";
    if (count === 5 && index === 3) return "col-start-1 row-start-3";
    if (count === 5 && index === 4) return "col-start-2 col-span-2 row-start-3";
    if (count === 6) return ["", "col-start-3 row-start-1", "col-start-3 row-start-2", "col-start-1 row-start-3", "col-start-2 row-start-3", "col-start-3 row-start-3"][index];
  }
  return "";
}
