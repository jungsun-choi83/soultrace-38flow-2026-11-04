"use client";

import { BackFromUrlLink, useWithBack } from "@/components/storybook/story-back";
import { useLocale } from "@/components/locale-provider";
import { PetThemeController } from "@/components/pet-theme-controller";
import {
  BEAM_PLACES,
  createBeamSceneDraft,
  memoriesMonthHref,
  type BeamPlace,
  type MemoryLibraryItem,
} from "@/lib/memory-library";
import type { PetProfile } from "@/lib/pet-first-archive-data";
import { GUEST_PREVIEW_PET_ID, isUuid } from "@/lib/pet-first-archive";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

type BeamStage = "intro" | "layers" | "preview";
type BeamPetChoice = { petId: string; petName: string; lifeStatus: string; avatarUrl: string | null };
type BeamPhoto = { entryId: string; assetId: string; url: string; title: string; happenedOn: string | null };

const PLACE_ART: Record<BeamPlace, string> = {
  home: "/images/design/livingroom.jpg",
  park: "/images/design/monthly-meadow.jpg",
  travel: "/images/art/corgi-autumn.png",
  other: "/images/design/sunroom.jpg",
};

export function BeamScenePreview({
  profile,
  initialEntryId,
  initialAssetId,
  initialStage = "intro",
  initialPlace = "home",
  initialBackgroundAssetId = null,
  initialBackgroundSource = "place",
  initialTitle = "",
  allowFirstPhoto = true,
  petChoices = [],
  petPhotoUrl = null,
}: {
  profile: PetProfile;
  initialEntryId?: string | null;
  initialAssetId?: string | null;
  initialStage?: BeamStage;
  initialPlace?: BeamPlace;
  initialBackgroundAssetId?: string | null;
  initialBackgroundSource?: "place" | "photo";
  initialTitle?: string | null;
  allowFirstPhoto?: boolean;
  petChoices?: BeamPetChoice[];
  petPhotoUrl?: string | null;
}) {
  const { lang } = useLocale();
  const en = lang === "en";
  const petId = profile.petId;
  const fallbackHref = memoriesMonthHref(petId, null, profile.lifeStatus === "memorial" ? "memorial" : "living");
  const withBack = useWithBack();
  const [stage, setStage] = useState<BeamStage>(initialStage);
  const [timeline, setTimeline] = useState<MemoryLibraryItem[]>([]);
  const [title, setTitle] = useState(initialTitle ?? "");
  const [place, setPlace] = useState<BeamPlace>(initialPlace);
  const [backgroundAssetId, setBackgroundAssetId] = useState(initialBackgroundAssetId ?? "");
  const [backgroundSource, setBackgroundSource] = useState<"place" | "photo">(initialBackgroundSource === "photo" && initialBackgroundAssetId ? "photo" : "place");
  const [entryId, setEntryId] = useState(initialEntryId ?? "");
  const [assetId, setAssetId] = useState(initialAssetId ?? "");
  const [demoConnected, setDemoConnected] = useState(false);
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [demoDeviceSelected, setDemoDeviceSelected] = useState(true);
  const [notice, setNotice] = useState<"saved" | "unavailable" | "error" | "demo" | null>(null);
  const [saving, setSaving] = useState(false);

  const photos = useMemo<BeamPhoto[]>(() => timeline.flatMap((item) => item.assets
    .filter((asset) => asset.contentType.startsWith("image/") && isUuid(asset.assetId))
    .map((asset) => ({
      entryId: item.entryId,
      assetId: asset.assetId,
      url: asset.url,
      title: item.title || profile.petName,
      happenedOn: item.happenedOn ?? item.createdAt.slice(0, 10),
    }))), [profile.petName, timeline]);

  const load = useCallback(async () => {
    if (profile.petId === GUEST_PREVIEW_PET_ID) return;
    const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/memories`);
    if (!response.ok) return;
    const body = await response.json() as { timeline?: MemoryLibraryItem[] };
    const imageEntries = (body.timeline ?? []).filter((item) => item.assets.some((asset) => asset.contentType.startsWith("image/")));
    setTimeline(imageEntries);
    if (allowFirstPhoto) {
      setEntryId((current) => current || imageEntries[0]?.entryId || "");
      setAssetId((current) => current || imageEntries[0]?.assets.find((asset) => asset.contentType.startsWith("image/") && isUuid(asset.assetId))?.assetId || "");
    }
  }, [allowFirstPhoto, petId, profile.petId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const onPopState = () => {
      const value = new URL(window.location.href).searchParams.get("stage");
      setStage(value === "layers" || value === "preview" ? value : "intro");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const moveTo = (next: BeamStage) => {
    const url = new URL(window.location.href);
    url.searchParams.set("stage", next);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
    setStage(next);
  };
  const selected = photos.find((photo) => photo.entryId === entryId && photo.assetId === assetId)
    ?? photos.find((photo) => photo.entryId === entryId)
    ?? (allowFirstPhoto ? photos[0] : null)
    ?? null;
  const selectedBackgroundPhoto = photos.find((photo) => photo.assetId === backgroundAssetId) ?? null;
  const draft = createBeamSceneDraft({
    petId,
    entryId: selected?.entryId ?? null,
    assetId: selected?.assetId ?? null,
    title: title || selected?.title || profile.petName,
    happenedOn: selected?.happenedOn ?? null,
    place,
    originalUrl: selected?.url ?? null,
    derivativeUrl: null,
  });
  const choosePhoto = (photo: BeamPhoto) => {
    setEntryId(photo.entryId);
    setAssetId(photo.assetId);
    const url = new URL(window.location.href);
    url.searchParams.set("entry", photo.entryId);
    url.searchParams.set("asset", photo.assetId);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };

  const choosePlace = (value: BeamPlace) => {
    setPlace(value);
    const url = new URL(window.location.href);
    url.searchParams.set("place", value);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };

  const chooseBackgroundSource = (value: "place" | "photo") => {
    setBackgroundSource(value);
    const url = new URL(window.location.href);
    url.searchParams.set("backgroundSource", value);
    if (value === "place") url.searchParams.delete("backgroundAsset");
    else if (backgroundAssetId) url.searchParams.set("backgroundAsset", backgroundAssetId);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };

  const chooseBackgroundPhoto = (photo: BeamPhoto) => {
    setBackgroundSource("photo");
    setBackgroundAssetId(photo.assetId);
    const url = new URL(window.location.href);
    url.searchParams.set("backgroundSource", "photo");
    url.searchParams.set("backgroundAsset", photo.assetId);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };

  async function applyScene() {
    setSaving(true);
    setNotice(null);
    if (petId === GUEST_PREVIEW_PET_ID) {
      setSaving(false);
      setNotice("demo");
      return;
    }
    const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/beam-scenes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: draft.title,
        place: draft.place,
        happenedOn: draft.happenedOn,
        originalAssetId: draft.assetId,
        backgroundAssetId: backgroundSource === "photo" ? selectedBackgroundPhoto?.assetId ?? null : null,
        backgroundSource,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response) setNotice("error");
    else if (!response.ok) setNotice("error");
    else {
      const body = await response.json().catch(() => ({})) as { persisted?: boolean };
      setNotice(body.persisted === false ? "unavailable" : "saved");
    }
  }

  const pickPetHref = (id: string) => withBack(`/beam-scene?pet=${encodeURIComponent(id)}&stage=intro`);
  return <div className="st-paper st-body !bg-[#F8F5EE] !bg-none flex min-h-[100svh] flex-col overflow-x-clip text-[#2F352D]">
    <PetThemeController petId={profile.petId} lifeStatus={profile.lifeStatus} />
    <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
      <div className="mx-auto grid w-full max-w-md grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2">
        {stage === "intro" ? <BackFromUrlLink fallback={fallbackHref} ariaLabel={en ? "Back" : "뒤로"} className="inline-flex size-10 items-center justify-center rounded-full text-xl">←</BackFromUrlLink> : <button type="button" onClick={() => moveTo(stage === "preview" ? "layers" : "intro")} aria-label={en ? "Back" : "뒤로"} className="inline-flex size-10 items-center justify-center rounded-full text-xl">←</button>}
        <h1 className="st-headline truncate text-center text-lg">{stage === "layers" ? (en ? "Choose Memory Layers" : "추억 레이어 선택") : stage === "preview" ? (en ? "Eternal Beam Preview" : "Eternal Beam 미리보기") : "Eternal Beam"}</h1>
        <span aria-hidden="true" className="size-10" />
      </div>
    </header>

    <main className="mx-auto w-full max-w-md flex-1 px-5 pb-28 pt-4">
      {stage === "intro" ? <>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4 text-center">
          <span className="inline-flex rounded-full border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-1 text-[11px] font-medium text-[#5E6058]">{en ? "Demo preview · physical sync unavailable" : "데모 미리보기 · 실제 기기 동기화 미지원"}</span>
          <div className="mx-auto mt-4 flex h-44 w-36 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#E5DFD3] bg-[#F3EFE6] p-2">
            <div className="relative flex size-full items-center justify-center overflow-hidden rounded-xl bg-[#E5DFD3]">
              {PLACE_ART.home ? <img src={PLACE_ART.home} alt="" className="absolute inset-0 size-full object-cover opacity-70" /> : null}
              {petPhotoUrl ? <img src={petPhotoUrl} alt={en ? `${profile.petName} Beam preview` : `${profile.petName} Beam 미리보기`} className="relative z-10 size-20 rounded-full border-2 border-white object-cover shadow-md" /> : <span className="relative z-10 grid size-20 place-items-center rounded-full border-2 border-white bg-[#526447] text-2xl font-semibold text-white">{profile.petName.slice(0, 1)}</span>}
            </div>
          </div>
          <h2 className="st-headline mt-4 text-lg">{en ? `${profile.petName}’s Eternal Presence` : `${profile.petName}의 영원한 모습`}</h2>
          <p className="mt-2 text-sm leading-5 text-[#5E6058]">{en ? "Choose a pet photo and a memory place to create a layered Beam scene." : "아이의 사진과 추억의 장소를 골라 Beam 장면을 구성해보세요."}</p>
        </section>

        <section className="mt-3 rounded-2xl border border-[#E5DFD3] bg-white p-4">
          <h2 className="text-xs font-semibold text-[#77786F]">{en ? "Connection status" : "연결 상태"}</h2>
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#EEE9DF] pt-3 text-sm"><span>{en ? "Eternal Beam device" : "Eternal Beam 기기"}</span><span className="rounded-full bg-[#F3EFE6] px-2.5 py-1 text-xs font-medium text-[#8C7042]">{demoConnected ? (en ? "Demo connected · no hardware" : "데모 연결됨 · 실제 기기 아님") : (en ? "Demo mode · not connected" : "데모 모드 · 연결되지 않음")}</span></div>
          <p className="mt-2 text-xs leading-5 text-[#77786F]">{en ? "Device pairing and physical playback are not available here. You can still save and preview scenes in the app." : "이 화면에서는 기기 페어링과 실제 재생을 지원하지 않아요. 앱에서 장면을 저장하고 미리 볼 수 있어요."}</p>
          {demoConnected ? <button type="button" onClick={() => setDemoConnected(false)} className="mt-3 min-h-10 rounded-full border border-[#E5DFD3] bg-[#F8F5EE] px-4 text-xs font-semibold">{en ? "Disconnect demo" : "데모 연결 해제"}</button> : <button type="button" onClick={() => setDemoModalOpen(true)} className="mt-3 min-h-10 rounded-full bg-[#526447] px-4 text-xs font-semibold text-white">{en ? "Connect in Demo Mode" : "데모 모드로 연결"}</button>}
        </section>

        <section className="mt-3 rounded-2xl border border-[#E5DFD3] bg-white p-4">
          <h2 className="text-xs font-semibold text-[#77786F]">{en ? "Choose a pet" : "아이 선택"}</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {(petChoices.length ? petChoices : [{ petId, petName: profile.petName, lifeStatus: profile.lifeStatus, avatarUrl: petPhotoUrl }]).map((pet) => <Link key={pet.petId} href={pickPetHref(pet.petId)} aria-current={pet.petId === petId ? "true" : undefined} className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-xs font-semibold ${pet.petId === petId ? "border-[#526447] bg-[#EEF1E8] text-[#526447]" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`}>{pet.avatarUrl ? <img src={pet.avatarUrl} alt="" className="size-6 rounded-full object-cover" /> : null}{pet.petName}{pet.petId === petId ? <span aria-hidden="true">✓</span> : null}</Link>)}
          </div>
        </section>
        <Link href={withBack(`/beam/scenes?pet=${encodeURIComponent(petId)}&branch=${profile.lifeStatus}`)} className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[#E5DFD3] bg-white text-sm font-semibold">{en ? "Saved scenes" : "저장된 장면"}</Link>
      </> : null}

      {stage === "layers" ? <div className="flex flex-col gap-3">
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4">
          <div className="flex items-center justify-between"><h2 className="st-headline text-base">{en ? "Layer 01 · Pet foreground" : "레이어 01 · 아이 전경"}</h2><span className="text-[11px] font-semibold text-[#526447]">{selected ? (en ? "Selected" : "선택됨") : (en ? "Choose a photo" : "사진을 선택하세요")}</span></div>
          {photos.length ? <div className="mt-3 grid grid-cols-4 gap-2">{photos.map((photo) => <button key={`${photo.entryId}:${photo.assetId}`} type="button" aria-label={`${en ? "Select" : "선택"} ${photo.title}`} aria-pressed={selected?.assetId === photo.assetId} onClick={() => choosePhoto(photo)} className={`aspect-square overflow-hidden rounded-xl border-2 bg-[#EEE9DF] ${selected?.assetId === photo.assetId ? "border-[#526447]" : "border-transparent"}`}><img src={photo.url} alt="" className="size-full object-cover" /></button>)}</div> : <p className="mt-3 rounded-xl bg-[#F8F5EE] p-3 text-sm text-[#77786F]">{en ? "No saved photo memories are available for this pet yet." : "이 아이에게 저장된 사진 추억이 아직 없어요."}</p>}
          <p className="mt-2 text-[11px] leading-4 text-[#77786F]">{en ? "Beam currently uses the selected original photo; transparent background cutout is not available in this flow." : "현재 Beam은 선택한 원본 사진을 사용해요. 이 흐름에서는 배경 제거 컷아웃을 지원하지 않아요."}</p>
        </section>

        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4">
          <div className="flex items-center justify-between"><h2 className="st-headline text-base">{en ? "Layer 02 · Background / place" : "레이어 02 · 배경 / 장소"}</h2><span className="text-[11px] font-semibold text-[#526447]">{en ? "Selected" : "선택됨"}</span></div>
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-full bg-[#F3EFE6] p-1"><button type="button" aria-pressed={backgroundSource === "place"} onClick={() => chooseBackgroundSource("place")} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${backgroundSource === "place" ? "bg-white text-[#526447] shadow-sm" : "text-[#5E6058]"}`}>{en ? "Memory place" : "추억의 장소"}</button><button type="button" aria-pressed={backgroundSource === "photo"} onClick={() => chooseBackgroundSource("photo")} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${backgroundSource === "photo" ? "bg-white text-[#526447] shadow-sm" : "text-[#5E6058]"}`}>{en ? "Saved photo" : "저장된 사진"}</button></div>
          {backgroundSource === "place" ? <div className="mt-3 grid grid-cols-2 gap-2">{BEAM_PLACES.map((value) => <button key={value} type="button" aria-pressed={place === value} onClick={() => choosePlace(value)} className={`overflow-hidden rounded-xl border-2 text-left ${place === value ? "border-[#526447]" : "border-transparent"}`}><img src={PLACE_ART[value]} alt="" className="aspect-[4/3] w-full object-cover" /><span className="flex items-center justify-between gap-2 px-2 py-2 text-xs font-semibold"><span>{placeLabel(en, value)}</span>{place === value ? <span aria-hidden="true" className="text-[#526447]">✓</span> : null}</span></button>)}</div> : photos.length ? <div className="mt-3 grid grid-cols-4 gap-2">{photos.map((photo) => <button key={`background:${photo.entryId}:${photo.assetId}`} type="button" aria-label={`${en ? "Select background" : "배경 선택"} ${photo.title}`} aria-pressed={selectedBackgroundPhoto?.assetId === photo.assetId} onClick={() => chooseBackgroundPhoto(photo)} className={`relative aspect-square overflow-hidden rounded-xl border-2 bg-[#EEE9DF] ${selectedBackgroundPhoto?.assetId === photo.assetId ? "border-[#526447]" : "border-transparent"}`}><img src={photo.url} alt="" className="size-full object-cover" />{selectedBackgroundPhoto?.assetId === photo.assetId ? <span aria-hidden="true" className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-[#526447] text-[10px] text-white">✓</span> : null}</button>)}</div> : <p className="mt-3 rounded-xl bg-[#F8F5EE] p-3 text-sm text-[#77786F]">{en ? "No saved background photos are available yet." : "저장된 배경 사진이 아직 없어요."}</p>}
          <label className="mt-3 block text-xs font-medium text-[#5E6058]">{en ? "Scene name" : "장면 이름"}<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={80} className="mt-1.5 w-full rounded-xl border border-[#E5DFD3] bg-[#F8F5EE] px-3 py-2.5 text-sm text-[#2F352D] outline-none focus:border-[#526447]" placeholder={profile.petName} /></label>
        </section>
      </div> : null}

      {stage === "preview" ? <div className="flex flex-col gap-3">
        <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4">
          <div className="flex items-center justify-between"><h2 className="st-headline text-base">{en ? "Eternal Beam preview" : "Eternal Beam 미리보기"}</h2><span className="rounded-full bg-[#F3EFE6] px-2.5 py-1 text-[10px] font-semibold text-[#8C7042]">{en ? "Demo preview" : "데모 미리보기"}</span></div>
          <div className="relative mx-auto mt-3 flex aspect-[4/5] w-full max-w-[280px] items-center justify-center overflow-hidden rounded-2xl border-[10px] border-[#E5DFD3] bg-[#F3EFE6] p-2 shadow-sm">
            <img src={backgroundSource === "photo" && selectedBackgroundPhoto ? selectedBackgroundPhoto.url : PLACE_ART[place]} alt="" className="absolute inset-2 size-[calc(100%-1rem)] rounded-xl object-cover" />
            {selected ? <img src={selected.url} alt={selected.title} className="relative z-10 max-h-[76%] max-w-[76%] rounded-full border-4 border-white object-contain shadow-xl" /> : <div className="relative z-10 grid size-24 place-items-center rounded-full border-4 border-white bg-[#526447] text-3xl font-semibold text-white">{profile.petName.slice(0, 1)}</div>}
          </div>
          <h3 className="st-headline mt-3 text-center text-lg">{draft.title}</h3>
          <p className="mt-1 text-center text-xs text-[#77786F]">{backgroundSource === "photo" && selectedBackgroundPhoto ? selectedBackgroundPhoto.title : placeLabel(en, place)}{draft.happenedOn ? ` · ${draft.happenedOn}` : ""}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-left"><div className="rounded-xl bg-[#F3EFE6] p-2.5"><p className="text-[10px] font-semibold text-[#526447]">{en ? "Layer 01 · Foreground" : "레이어 01 · 전경"}</p>{selected ? <><img src={selected.url} alt="" className="mt-2 aspect-square w-full rounded-lg object-cover" /><p className="mt-1 truncate text-[11px] font-medium">{selected.title}</p></> : <p className="mt-2 text-xs text-[#77786F]">{en ? "No photo selected" : "선택된 사진 없음"}</p>}</div><div className="rounded-xl bg-[#F3EFE6] p-2.5"><p className="text-[10px] font-semibold text-[#526447]">{en ? "Layer 02 · Background" : "레이어 02 · 배경"}</p>{backgroundSource === "photo" && selectedBackgroundPhoto ? <><img src={selectedBackgroundPhoto.url} alt="" className="mt-2 aspect-square w-full rounded-lg object-cover" /><p className="mt-1 truncate text-[11px] font-medium">{selectedBackgroundPhoto.title}</p></> : <><img src={PLACE_ART[place]} alt="" className="mt-2 aspect-square w-full rounded-lg object-cover" /><p className="mt-1 truncate text-[11px] font-medium">{placeLabel(en, place)}</p></>}</div></div>
          <p className="mt-3 rounded-xl bg-[#F8F5EE] p-3 text-xs leading-5 text-[#5E6058]">{en ? "This is an in-app layered preview. Eternal Beam hardware playback and synchronization are not connected." : "앱 안에서 구성한 레이어 미리보기예요. Eternal Beam 기기 재생과 동기화는 아직 연결되어 있지 않아요."}</p>
        </section>
        <section className="rounded-2xl border border-[#E5DFD3] bg-white px-4">
          <StatusRow label={en ? "Scene saved in app" : "앱에 장면 저장"} value={notice === "saved" ? (en ? "Saved" : "저장됨") : notice === "demo" ? (en ? "Demo only" : "데모 전용") : notice === "unavailable" ? (en ? "Unavailable" : "사용할 수 없음") : (en ? "Ready to save" : "저장 준비됨")} />
          <StatusRow label={en ? "Device status" : "기기 상태"} value={demoConnected ? (en ? "Demo connected · no hardware" : "데모 연결됨 · 실제 기기 아님") : (en ? "Demo mode · not connected" : "데모 모드 · 연결되지 않음")} />
          <StatusRow label={en ? "Applied to Eternal Beam" : "Eternal Beam에 적용"} value={en ? "Not synchronized" : "동기화되지 않음"} />
        </section>
        {notice ? <p role="status" className={`rounded-xl border p-3 text-sm ${notice === "error" ? "border-[#E8C8BE] bg-[#FBF1EE] text-[#8E5143]" : notice === "demo" ? "border-[#E7D7B7] bg-[#F8F3E9] text-[#725B31]" : "border-[#C9D8BF] bg-[#F1F3ED] text-[#43543A]"}`}>{notice === "saved" ? (en ? "Scene saved in the app. No device sync was reported." : "장면을 앱에 저장했어요. 기기 동기화는 수행되지 않았어요.") : notice === "unavailable" ? (en ? "Scene preview is ready, but saved-scene storage is unavailable." : "미리보기는 준비됐지만 저장된 장면 저장소를 사용할 수 없어요.") : notice === "demo" ? (en ? "Demo preview only. Sign in to save this scene to your account." : "데모 미리보기예요. 계정에 장면을 저장하려면 로그인해주세요.") : (en ? "The scene could not be saved. Please try again." : "장면을 저장하지 못했어요. 다시 시도해주세요.")}</p> : null}
        <div className="grid grid-cols-2 gap-2"><Link href={withBack(`/beam/scenes?pet=${encodeURIComponent(petId)}&branch=${profile.lifeStatus}`)} className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#E5DFD3] bg-white px-3 text-center text-xs font-semibold">{en ? "Saved Scenes" : "저장된 장면"}</Link><button type="button" onClick={() => moveTo("layers")} className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#E5DFD3] bg-white px-3 text-xs font-semibold">{en ? "Change Layers" : "레이어 변경"}</button></div>
      </div> : null}

      {stage === "layers" && petId !== GUEST_PREVIEW_PET_ID ? <Link href={withBack(`/my/pets/${encodeURIComponent(petId)}/memories/record`)} className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-dashed border-[#B9C5AF] bg-white text-sm font-semibold text-[#526447]">{en ? "Upload or take a photo · Add to Memories" : "사진 업로드 또는 촬영 · 추억에 추가"}</Link> : null}
    </main>

    {demoModalOpen ? <div className="fixed inset-0 z-50 grid place-items-center bg-[#2F352D]/35 px-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDemoModalOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="beam-demo-title" className="w-full max-w-sm rounded-2xl border border-[#E5DFD3] bg-[#F8F5EE] p-4 shadow-xl"><div className="flex items-start gap-3"><span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#E5DFD3] bg-white text-[#526447]">⌁</span><div><h2 id="beam-demo-title" className="st-headline text-base">{en ? "Demo device picker" : "데모 기기 선택"}</h2><p className="mt-1 text-xs leading-5 text-[#5E6058]">{en ? "This only changes the in-app demo state. It does not pair physical hardware." : "앱의 데모 상태만 바뀌며 실제 기기와 페어링되지 않아요."}</p></div></div><button type="button" aria-pressed={demoDeviceSelected} onClick={() => setDemoDeviceSelected((value) => !value)} className={`mt-4 flex min-h-14 w-full items-center justify-between rounded-xl border px-3 text-left ${demoDeviceSelected ? "border-2 border-[#526447] bg-white" : "border-[#E5DFD3] bg-white"}`}><span><span className="block text-sm font-semibold">Eternal Beam</span><span className="block text-xs text-[#77786F]">{en ? "Demo device · no hardware" : "데모 기기 · 실제 하드웨어 없음"}</span></span><span aria-hidden="true" className="text-[#526447]">{demoDeviceSelected ? "✓" : "○"}</span></button><div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={() => setDemoModalOpen(false)} className="min-h-11 rounded-full border border-[#E5DFD3] bg-white text-sm font-semibold">{en ? "Cancel" : "취소"}</button><button type="button" disabled={!demoDeviceSelected} onClick={() => { setDemoConnected(true); setDemoModalOpen(false); }} className="min-h-11 rounded-full bg-[#526447] text-sm font-semibold text-white disabled:opacity-50">{en ? "Connect demo" : "데모 연결"}</button></div></section></div> : null}

    <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur"><div className="mx-auto w-full max-w-md">
      {stage === "intro" ? <button type="button" onClick={() => moveTo("layers")} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 text-sm font-semibold text-white">{en ? "Choose Memories" : "추억 선택하기"}</button> : stage === "layers" ? <button type="button" disabled={!selected || (backgroundSource === "photo" && !selectedBackgroundPhoto)} onClick={() => moveTo("preview")} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 text-sm font-semibold text-white disabled:opacity-50">{en ? "Preview Eternal Beam" : "Eternal Beam 미리보기"}</button> : <button type="button" disabled={saving || !selected || (backgroundSource === "photo" && !selectedBackgroundPhoto)} onClick={() => void applyScene()} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 text-sm font-semibold text-white disabled:opacity-50">{saving ? (en ? "Saving…" : "저장 중…") : en ? "Apply to Eternal Beam" : "Eternal Beam에 적용하기"}</button>}
    </div></footer>
  </div>;
}

function placeLabel(en: boolean, place: BeamPlace) {
  const labels: Record<BeamPlace, [string, string]> = {
    home: ["At Home", "집"],
    park: ["Park", "공원"],
    travel: ["A Favorite Trip", "좋아하는 여행"],
    other: ["Other Memory Place", "다른 추억의 장소"],
  };
  return labels[place][en ? 0 : 1];
}

function StatusRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3 border-b border-[#EEE9DF] py-3 text-xs last:border-0"><span className="text-[#77786F]">{label}</span><span className="text-right font-semibold text-[#5E6058]">{value}</span></div>;
}
