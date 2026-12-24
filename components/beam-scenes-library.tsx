"use client";

import { useLocale } from "@/components/locale-provider";
import { PetThemeController } from "@/components/pet-theme-controller";
import { BackFromUrlLink, useWithBack } from "@/components/storybook/story-back";
import type { MemoryLibraryItem } from "@/lib/memory-library";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

type SavedScene = {
  scene_id: string;
  title: string | null;
  happened_on: string | null;
  place_kind: "home" | "park" | "travel" | "other";
  original_asset_id: string | null;
  derivative_asset_id: string | null;
  dual_display: unknown;
  playback_ready: boolean;
  created_at: string;
};
type SceneImage = { entryId: string; url: string; title: string };
type BeamLibraryCopy = { petId: string; petName: string; lifeStatus: LifeStatus; avatarUrl: string | null };

const PLACE_ART = { home: "/images/design/livingroom.jpg", park: "/images/design/monthly-meadow.jpg", travel: "/images/art/corgi-autumn.png", other: "/images/design/sunroom.jpg" } as const;

export function BeamScenesLibrary({ petId, petName, lifeStatus, avatarUrl }: BeamLibraryCopy) {
  const { lang } = useLocale();
  const en = lang === "en";
  const withBack = useWithBack();
  const [scenes, setScenes] = useState<SavedScene[]>([]);
  const [images, setImages] = useState<Map<string, SceneImage>>(new Map());
  const [state, setState] = useState<"loading" | "ready" | "unavailable">("loading");

  useEffect(() => {
    let live = true;
    void Promise.all([
      fetch(`/api/my/pets/${encodeURIComponent(petId)}/beam-scenes`).then(async (response) => response.ok ? await response.json() as { scenes?: SavedScene[]; persistAvailable?: boolean } : null).catch(() => null),
      fetch(`/api/my/pets/${encodeURIComponent(petId)}/memories`).then(async (response) => response.ok ? await response.json() as { timeline?: MemoryLibraryItem[] } : null).catch(() => null),
    ]).then(([sceneBody, memoriesBody]) => {
      if (!live) return;
      if (!sceneBody) { setState("unavailable"); return; }
      if (sceneBody.persistAvailable === false) { setState("unavailable"); return; }
      setScenes(sceneBody.scenes ?? []);
      const map = new Map<string, SceneImage>();
      for (const item of memoriesBody?.timeline ?? []) for (const asset of item.assets) if (asset.contentType.startsWith("image/")) map.set(asset.assetId, { entryId: item.entryId, url: asset.url, title: item.title || petName });
      setImages(map);
      setState("ready");
    });
    return () => { live = false; };
  }, [petId, petName]);

  const statusText = en ? "Saved scenes stay in the app. Eternal Beam playback is not connected." : "저장된 장면은 앱에 보관돼요. Eternal Beam 실제 재생은 연결되지 않았어요.";
  const sortedScenes = useMemo(() => [...scenes].sort((a, b) => b.created_at.localeCompare(a.created_at)), [scenes]);

  return <div className={`st-paper st-body !bg-[#F8F5EE] !bg-none min-h-[100svh] text-[#2F352D] ${en ? "" : "break-keep"}`}>
    <PetThemeController petId={petId} lifeStatus={lifeStatus} />
    <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur"><div className="mx-auto grid max-w-md grid-cols-[2.5rem_1fr_auto] items-center gap-2"><BackFromUrlLink fallback={`/beam-scene?pet=${encodeURIComponent(petId)}&stage=intro`} ariaLabel={en ? "Back" : "뒤로"} className="inline-flex size-10 items-center justify-center rounded-full text-xl">←</BackFromUrlLink><h1 className="st-headline truncate text-center text-lg">{en ? "Saved Beam Scenes" : "저장된 Beam 장면"}</h1>{avatarUrl ? <img src={avatarUrl} alt="" className="size-8 rounded-full border border-[#E5DFD3] object-cover" /> : <span className="max-w-20 truncate text-right text-xs font-semibold">{petName}</span>}</div></header>
    <main className="mx-auto w-full max-w-md space-y-3 px-5 pb-8 pt-4">
      <div className="rounded-2xl border border-[#E5DFD3] bg-white p-4"><p className="text-sm font-semibold">{petName}</p><p className="mt-1 text-xs leading-5 text-[#77786F]">{statusText}</p></div>
      {state === "loading" ? <p role="status" className="rounded-2xl border border-[#E5DFD3] bg-white p-4 text-sm text-[#77786F]">{en ? "Loading saved scenes…" : "저장된 장면을 불러오는 중…"}</p> : null}
      {state === "unavailable" ? <p role="alert" className="rounded-2xl border border-[#E5DFD3] bg-white p-4 text-sm text-[#77786F]">{en ? "Saved scenes are temporarily unavailable." : "저장된 장면을 불러오지 못했어요."}</p> : null}
      {state === "ready" && !sortedScenes.length ? <div className="rounded-2xl border border-[#E5DFD3] bg-white p-6 text-center"><span aria-hidden="true" className="text-2xl text-[#526447]">◌</span><h2 className="st-headline mt-2 text-base">{en ? "No saved scenes yet" : "아직 저장된 장면이 없어요"}</h2><p className="mt-1 text-xs leading-5 text-[#77786F]">{en ? "Choose memories to create your first Beam scene." : "추억을 골라 첫 Beam 장면을 만들어보세요."}</p></div> : null}
      {sortedScenes.map((scene) => {
        const sceneLayers = scene.dual_display && typeof scene.dual_display === "object" ? scene.dual_display as { left?: { assetId?: unknown } } : {};
        const backgroundId = typeof sceneLayers.left?.assetId === "string" ? sceneLayers.left.assetId : null;
        const foreground = scene.original_asset_id ? images.get(scene.original_asset_id) : undefined;
        const background = backgroundId ? images.get(backgroundId) : undefined;
        const query = new URLSearchParams({ pet: petId, stage: "preview", place: scene.place_kind, savedScene: scene.scene_id, title: scene.title || petName });
        if (foreground) { query.set("entry", foreground.entryId); query.set("asset", scene.original_asset_id!); }
        if (background) { query.set("backgroundSource", "photo"); query.set("backgroundAsset", backgroundId!); }
        const previewHref = withBack(`/beam-scene?${query.toString()}`);
        const dateValue = scene.happened_on ? new Date(`${scene.happened_on}T12:00:00+09:00`) : new Date(scene.created_at);
        const date = Number.isNaN(dateValue.getTime()) ? "" : new Intl.DateTimeFormat(en ? "en-US" : "ko-KR", { dateStyle: "medium", timeZone: "Asia/Seoul" }).format(dateValue);
        return <Link key={scene.scene_id} href={previewHref} className="block rounded-2xl border border-[#E5DFD3] bg-white p-3 transition hover:border-[#B9C5AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]">
          <div className="flex items-center gap-3"><div className="relative aspect-[4/3] w-28 shrink-0 overflow-hidden rounded-xl bg-[#F3EFE6]"><img src={background?.url ?? PLACE_ART[scene.place_kind]} alt="" className="absolute inset-0 size-full object-cover" />{foreground ? <img src={foreground.url} alt="" className="absolute inset-x-[18%] bottom-[8%] top-[14%] size-[64%] rounded-full border-2 border-white object-cover" /> : null}</div><div className="min-w-0 flex-1"><h2 className="truncate text-sm font-semibold">{scene.title || petName}</h2><p className="mt-1 text-xs text-[#77786F]">{date}</p><p className="mt-2 text-[11px] font-medium text-[#526447]">{en ? "Saved in app · not synchronized" : "앱에 저장됨 · 기기 미동기화"}</p></div><span aria-hidden="true" className="text-lg text-[#77786F]">›</span></div>
        </Link>;
      })}
      <Link href={withBack(`/beam-scene?pet=${encodeURIComponent(petId)}&stage=intro`)} className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[#526447] px-4 text-sm font-semibold text-white">{en ? "Create a Beam scene" : "Beam 장면 만들기"}</Link>
    </main>
  </div>;
}
