"use client";

/* eslint-disable @next/next/no-img-element -- The composition preview uses a local blob URL and existing public theme art. */

import { PetThemeController } from "@/components/pet-theme-controller";
import { useLocale } from "@/components/locale-provider";
import { isEverydayPolaroidArtStyle, polaroidThemeCatalogEntry, type PolaroidOccasionItem, type PolaroidThemeCatalogEntry, type PolaroidArtStyleId } from "@/lib/polaroid-theme-catalog";
import { trialPlateSrc, type TrialThemeId } from "@/components/trial-theme-scene";

const FREE_TRIAL_STYLE_THUMBNAILS: Record<string, string> = {
  "crayon-diary": "/images/polaroid/style-pastel-vintage.jpg",
  "gouache-story": "/images/polaroid/style-gouache.jpg",
  "felt-doll": "/images/polaroid/style-felt.jpg",
};

export function PolaroidComposeScreen({
  petId,
  petName,
  lifeStatus,
  photoUrl,
  zoom,
  positionX,
  positionY,
  themeId,
  occasionId,
  backgrounds,
  artStyles,
  error,
  notice,
  onBack,
  onZoomChange,
  onPositionChange,
  onThemeChange,
  onOccasionChange,
  onGenerate,
}: {
  petId: string;
  petName: string;
  lifeStatus: "living" | "memorial" | "unspecified";
  photoUrl: string;
  zoom: number;
  positionX: number;
  positionY: number;
  themeId: string;
  occasionId: string;
  backgrounds: PolaroidOccasionItem[];
  artStyles: PolaroidThemeCatalogEntry[];
  error: string | null;
  notice: string | null;
  onBack: () => void;
  onZoomChange: (value: number) => void;
  onPositionChange: (axis: "x" | "y", value: number) => void;
  onThemeChange: (value: string) => void;
  onOccasionChange: (value: string) => void;
  onGenerate: () => void;
}) {
  const { lang } = useLocale();
  const en = lang === "en";
  const selectedBorder = "border-2 border-[#526447]";
  const themeForThumb = isEverydayPolaroidArtStyle(themeId) ? themeId : (artStyles[0]?.id ?? "gouache-story") as PolaroidArtStyleId;
  const styleLabel = en ? "Art style" : "그림 스타일";
  const text = en ? {
    back: "Back to photo selection",
    title: "Compose your Polaroid",
    zoom: "Photo size",
    horizontal: "Horizontal position",
    vertical: "Vertical position",
    backgrounds: "Background theme",
    styles: styleLabel,
    noStyles: "No additional art styles are currently available.",
    species: "Pet type",
    callName: `How should we address ${petName}?`,
    customName: "Name to use",
    customPlaceholder: "Enter a name",
    generate: "Generate Polaroid",
    generating: "Preparing your Polaroid…",
    selected: "Selected",
  } : {
    back: "사진 선택으로 돌아가기",
    title: "폴라로이드 구성하기",
    zoom: "사진 크기",
    horizontal: "가로 위치",
    vertical: "세로 위치",
    backgrounds: "배경 테마",
    styles: styleLabel,
    noStyles: "현재 선택할 수 있는 추가 그림 스타일이 없어요.",
    species: "반려동물 종류",
    callName: `${petName}을(를) 어떻게 부를까요?`,
    customName: "부를 이름",
    customPlaceholder: "이름을 입력해 주세요",
    generate: "폴라로이드 생성하기",
    generating: "폴라로이드를 준비하고 있어요…",
    selected: "선택됨",
  };

  function backgroundThumb(item: PolaroidOccasionItem) {
    if (item.id === "preserve-original-scene") return photoUrl;
    const scenePlate = trialPlateSrc(themeForThumb as Parameters<typeof trialPlateSrc>[0], item.id as TrialThemeId);
    return scenePlate ?? polaroidThemeCatalogEntry(item.id)?.thumb ?? photoUrl;
  }

  return <main className="min-h-[100svh] bg-[#F8F5EE] pb-[calc(6rem+env(safe-area-inset-bottom))] text-[#2F352D]">
    <PetThemeController petId={petId} lifeStatus={lifeStatus} />
    <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
        <button type="button" onClick={onBack} aria-label={text.back} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xl text-[#2F352D]">←</button>
        <h1 className="min-w-0 flex-1 text-center text-base font-semibold">{text.title}</h1>
        <span className="max-w-[30%] truncate rounded-full border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-1.5 text-xs font-medium">{petName}</span>
      </div>
    </header>

    <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 pt-4">
      <figure className="rounded-2xl border border-[#E5DFD3] bg-white p-2.5 shadow-sm">
        <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[#F3EFE6]">
          <img src={photoUrl} alt={en ? `${petName}'s selected photo` : `${petName}의 선택한 사진`} className="size-full object-cover transition-transform duration-150" style={{ objectPosition: `${positionX}% ${positionY}%`, transform: `scale(${zoom})` }} />
          <span className="absolute right-2 top-2 rounded-full border border-[#E5DFD3] bg-white/95 px-2.5 py-1 text-[10px] font-medium">{en ? "Drag the sliders to frame the photo" : "슬라이더로 사진 구도를 조절해 주세요"}</span>
        </div>
        <figcaption className="pt-2 text-center text-xs text-[#5E6058]">{petName} · {en ? "Selected photo" : "선택한 사진"}</figcaption>
      </figure>

      <section className="space-y-3 rounded-xl border border-[#E5DFD3] bg-white px-4 py-3" aria-label={en ? "Photo framing" : "사진 구도 조절"}>
        <label className="block text-xs font-semibold">{text.zoom}<span className="float-right tabular-nums">{Math.round(zoom * 100)}%</span><input type="range" min="100" max="140" step="5" value={Math.round(zoom * 100)} onChange={(event) => onZoomChange(Number(event.currentTarget.value) / 100)} className="mt-2 w-full accent-[#526447]" /></label>
        <label className="block text-xs font-semibold">{text.horizontal}<input type="range" min="0" max="100" value={positionX} onChange={(event) => onPositionChange("x", Number(event.currentTarget.value))} className="mt-2 w-full accent-[#526447]" /></label>
        <label className="block text-xs font-semibold">{text.vertical}<input type="range" min="0" max="100" value={positionY} onChange={(event) => onPositionChange("y", Number(event.currentTarget.value))} className="mt-2 w-full accent-[#526447]" /></label>
      </section>

      <section className="space-y-2" aria-label={text.backgrounds}>
        <h2 className="text-xs font-semibold text-[#5E6058]">{text.backgrounds}</h2>
        <div className="grid grid-cols-4 gap-2">
          {backgrounds.map((item) => {
            const selected = occasionId === item.id;
            return <button key={item.id} type="button" aria-pressed={selected} onClick={() => onOccasionChange(item.id)} className={`relative min-w-0 rounded-lg bg-white p-1 text-center ${selected ? selectedBorder : "border border-[#E5DFD3]"}`}>
              <img src={backgroundThumb(item)} alt="" className="aspect-square w-full rounded-md object-cover" />
              {selected ? <span className="absolute right-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-[#526447] text-[10px] font-bold text-white" aria-hidden="true">✓</span> : null}
              <span className="mt-1 block truncate px-0.5 text-[10px] font-medium">{en ? item.titleEn : item.titleKo}</span>
            </button>;
          })}
        </div>
      </section>

      <section className="space-y-2" aria-label={text.styles}>
        <h2 className="text-xs font-semibold text-[#5E6058]">{text.styles}</h2>
        {artStyles.length ? <div className="grid grid-cols-3 gap-2">{artStyles.map((item) => {
          const selected = themeId === item.id;
          const accent = lifeStatus === "memorial" ? "#82738E" : "#526447";
          return <button key={item.id} type="button" aria-pressed={selected} onClick={() => onThemeChange(item.id)} className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-full border bg-white px-2 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${selected ? "border-2 text-[#2F352D]" : "border-[#E5DFD3] text-[#5E6058] hover:bg-[#F3EFE6]"}`} style={{ borderColor: selected ? accent : undefined, outlineColor: accent }}>
            <img src={FREE_TRIAL_STYLE_THUMBNAILS[item.id] ?? item.thumb} alt="" className="size-5 shrink-0 rounded-full object-cover" />
            <span className="truncate">{en ? item.titleEn : item.titleKo}</span>
          </button>;
        })}</div> : <p className="rounded-lg border border-dashed border-[#D8D0C3] bg-white p-3 text-xs text-[#5E6058]">{text.noStyles}</p>}
      </section>

      {error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg border border-[#D8D0C3] bg-white px-3 py-2 text-sm text-[#5E6058]">{notice}</p> : null}
    </div>

    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 pt-3 backdrop-blur" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
      <button type="button" onClick={onGenerate} className="mx-auto flex min-h-12 w-full max-w-md items-center justify-center gap-2 rounded-full bg-[#526447] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#7D906E]"><span aria-hidden="true">✦</span>{text.generate}</button>
    </div>
  </main>;
}
