"use client";

/* eslint-disable @next/next/no-img-element -- Signed archive URLs and local blob previews are rendered directly. */

import { BackNavLink } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { storyTabProps } from "@/lib/story-tabs";
import { petFirstCopy } from "@/lib/pet-first-archive";
import { memoriesCategoryHref } from "@/lib/memory-library";
import { useLocale } from "@/components/locale-provider";
import { useWithBack } from "@/components/storybook/story-back";

export type PolaroidArchivePhoto = {
  entryId: string;
  assetId: string;
  url: string;
  thumbUrl?: string;
  title: string | null;
  happenedOn: string | null;
};

export function PolaroidPhotoPicker({
  petId,
  petName,
  lifeStatus,
  photos,
  loading,
  loadError,
  petLoading,
  petError,
  photoLoading,
  selectedPhotoId,
  selectedPhotoUrl,
  photoError,
  backHref,
  confirmLeave,
  onSelectPhoto,
  onSelectDevice,
  onContinue,
}: {
  petId: string;
  petName: string;
  lifeStatus: "living" | "memorial" | "unspecified";
  photos: PolaroidArchivePhoto[];
  loading: boolean;
  loadError: boolean;
  petLoading: boolean;
  petError: boolean;
  photoLoading: boolean;
  selectedPhotoId: string | null;
  selectedPhotoUrl: string | null;
  photoError: string | null;
  backHref: string;
  confirmLeave: () => boolean;
  onSelectPhoto: (photo: PolaroidArchivePhoto) => void;
  onSelectDevice: (file: File) => void;
  onContinue: () => void;
}) {
  const { lang } = useLocale();
  const en = lang === "en";
  const withBack = useWithBack();
  const memorial = lifeStatus === "memorial";
  const visiblePhotos = photos.slice(0, 3);
  const selectedIsArchive = selectedPhotoId?.startsWith("memory-") ?? false;
  const viewAllHref = withBack(memoriesCategoryHref(petId, "photo", memorial ? "memorial" : "living"));
  const archiveCopy = en ? {
    title: "Choose a photo for your Polaroid",
    intro: `Choose one saved photo of ${petName}, or select one from your device.`,
    selected: "Selected photo",
    loading: "Loading saved photos…",
    failed: "Saved photos could not be loaded. You can still choose a photo from your device.",
    empty: "No saved photos yet. Choose a photo from your device to continue.",
    recent: "Recent photos",
    viewAll: "View All Photos",
    device: "Choose from device",
    deviceSelected: "Photo from device",
    selectedBadge: "Selected",
    change: "Choose another",
    continue: "Customize This Photo",
    close: "Back",
  } : {
    title: "폴라로이드에 사용할 사진 선택",
    intro: `${petName}의 저장된 사진 한 장을 고르거나 기기에서 선택해 주세요.`,
    selected: "선택한 사진",
    loading: "저장된 사진을 불러오는 중…",
    failed: "저장된 사진을 불러오지 못했어요. 기기에서 사진을 선택할 수 있어요.",
    empty: "저장된 사진이 아직 없어요. 기기에서 사진을 선택해 주세요.",
    recent: "최근 사진",
    viewAll: "사진 모두 보기",
    device: "기기에서 선택",
    deviceSelected: "기기에서 선택한 사진",
    selectedBadge: "선택됨",
    change: "다른 사진 선택",
    continue: "이 사진 꾸미기",
    close: "뒤로",
  };

  return <main className="flex min-h-[100svh] flex-col overflow-x-hidden bg-[#F8F5EE] pb-24 text-[#2F352D]">
    <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
        <BackNavLink href={backHref} confirmLeave={confirmLeave} aria-label={archiveCopy.close} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xl text-[#2F352D]">←</BackNavLink>
        <h1 className="min-w-0 flex-1 text-center text-base font-semibold">{en ? "Create a Polaroid" : "폴라로이드 만들기"}</h1>
        <span className="max-w-[34%] truncate rounded-full border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-1.5 text-xs font-medium">{petName}</span>
      </div>
    </header>

    <section className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-5 pb-6 pt-5">
      <div>
        <h2 className="text-lg font-semibold">{archiveCopy.title}</h2>
        <p className="mt-1 text-sm leading-6 text-[#5E6058]">{archiveCopy.intro}</p>
      </div>

      {petLoading ? <p role="status" className="rounded-xl border border-[#D8D0C3] bg-white p-3 text-sm text-[#5E6058]">{en ? "Loading pet details…" : "반려동물 정보를 불러오는 중…"}</p> : null}
      {petError ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{en ? "Pet details could not be loaded. Please return and try again." : "반려동물 정보를 불러오지 못했어요. 돌아가서 다시 시도해 주세요."}</p> : null}

      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{archiveCopy.recent}</h3>
        {photos.length > visiblePhotos.length ? <a href={viewAllHref} className="shrink-0 text-xs font-semibold text-[#526447] underline underline-offset-4">{archiveCopy.viewAll}</a> : null}
      </div>

      <div className="grid grid-cols-2 gap-3" aria-label={archiveCopy.recent}>
        {loading ? <p role="status" className="col-span-2 rounded-xl border border-dashed border-[#D8D0C3] bg-white p-4 text-sm text-[#5E6058]">{archiveCopy.loading}</p> : null}
        {!loading && loadError ? <p role="status" className="col-span-2 rounded-xl border border-dashed border-[#D8D0C3] bg-white p-4 text-sm text-[#5E6058]">{archiveCopy.failed}</p> : null}
        {!loading && !loadError && photos.length === 0 ? <p className="col-span-2 rounded-xl border border-dashed border-[#D8D0C3] bg-white p-4 text-sm text-[#5E6058]">{archiveCopy.empty}</p> : null}
        {visiblePhotos.map((photo) => {
          const selected = selectedPhotoId === `memory-${photo.assetId}`;
          return <button key={`${photo.entryId}:${photo.assetId}`} type="button" aria-pressed={selected} aria-label={`${selected ? `${archiveCopy.selectedBadge}: ` : ""}${photo.title?.trim() || (en ? "Saved photo" : "저장된 사진")}`} onClick={() => onSelectPhoto(photo)} className={`relative aspect-square overflow-hidden rounded-xl bg-[#F3EFE6] text-left ${selected ? "border-2 border-[#526447]" : "border border-[#E5DFD3] hover:border-[#526447]"}`}>
            <img src={photo.thumbUrl ?? photo.url} alt="" loading="lazy" className="size-full object-cover" />
            {selected ? <span className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-[#526447] text-sm font-bold text-white" aria-hidden="true">✓</span> : null}
            {photo.title ? <span className="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-white/90 px-2 py-1 text-[10px] font-medium">{photo.title}</span> : null}
          </button>;
        })}

        <label className={`relative flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-[#F3EFE6] px-3 text-center transition hover:bg-[#E9E3D7] ${selectedPhotoId && !selectedIsArchive ? "border-2 border-[#526447]" : "border-[#C6D0B8]"}`}>
          {selectedPhotoUrl && !selectedIsArchive ? <img src={selectedPhotoUrl} alt="" className="absolute inset-0 size-full rounded-xl object-cover" /> : null}
          <span className={`relative z-[1] flex size-9 items-center justify-center rounded-full ${selectedPhotoUrl && !selectedIsArchive ? "bg-white/90 text-[#526447]" : "bg-white text-[#526447]"}`} aria-hidden="true">{selectedPhotoUrl && !selectedIsArchive ? "✓" : "+"}</span>
          <span className={`relative z-[1] rounded-full px-2 py-1 text-xs font-semibold ${selectedPhotoUrl && !selectedIsArchive ? "bg-white/90 text-[#2F352D]" : "text-[#2F352D]"}`}>{selectedPhotoUrl && !selectedIsArchive ? archiveCopy.deviceSelected : archiveCopy.device}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) onSelectDevice(file); event.currentTarget.value = ""; }} />
        </label>
      </div>

      {photoError ? <p role="alert" className="text-sm text-red-700">{photoError}</p> : null}
      <div className="mt-auto pt-2">
        <button type="button" onClick={onContinue} disabled={!selectedPhotoId || petLoading || petError || photoLoading} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#7D906E] disabled:cursor-not-allowed disabled:opacity-45">{archiveCopy.continue}</button>
      </div>
    </section>
    <StoryTabbar current={memorial ? "memories" : "create"} {...storyTabProps(petFirstCopy(lang), petId, true, lifeStatus)} className="border-t border-[#E5DFD3] !bg-white" contentClassName="!max-w-md" />
  </main>;
}
