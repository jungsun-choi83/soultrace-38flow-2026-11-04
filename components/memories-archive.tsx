"use client";

import { useLocale } from "@/components/locale-provider";
import { BackFromUrlLink, previousEntryPath, returnToEntryThenReplace, useHereHref, useWithBack } from "@/components/storybook/story-back";
import { backHrefFrom, backNavigationMode, collarPolaroidUseHref, collarUseHref, collarFaceHref, isCollarGallerySource, VIEWER_PHOTO_PARAM, viewerPhotoHref } from "@/lib/back-link";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { PetContextSelector } from "@/components/pet-context-selector";
import { authEntryPath } from "@/lib/auth-redirect";
import { entryHomePath } from "@/lib/entry-branch";
import {
  beamSceneHref,
  canOpenMemorialSpace,
  groupLibraryByMonthAndDay,
  isMoodJournalItem,
  memorialSpaceHref,
  memoriesCategoryHref,
  memoriesHref,
  memoriesMonthHref,
  memoriesTimelineHref,
  memoryDetailHref,
  memoryRecordHref,
  moodJournalHref,
  letterHrefForPet,
  type MemoryFolderCategory,
  polaroidHrefFromArchive,
  polaroidLibraryItems,
  type MemoryLibraryItem,
  type SavedPolaroidMemory,
} from "@/lib/memory-library";
import { fetchMyPolaroids, myPolaroidImageUrl } from "@/lib/my-polaroids-client";
import { describeMemoryDate, isSameDayLastYear, isUuid, MONTHLY_CARD_MIN_ENTRIES, seoulToday, timelineDay, timelineMonthKey, type LifeStatus } from "@/lib/pet-first-archive";
import { MonthlyCard } from "@/components/pet-first-memory";
import { familyPagePath } from "@/lib/pet-family";
import { POSE_ART } from "@/lib/pose-art";
import { fill, petFirstCopy, type PetFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";
import { captureVideoPoster } from "@/lib/video-poster-client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";

export type MemoriesPet = {
  petId: string;
  petName: string;
  lifeStatus: LifeStatus;
  species: string | null;
  avatarUrl: string | null;
  /** Full-resolution original, for the full-bleed hero background. */
  heroUrl?: string | null;
  /** "family" for a pet shared with the viewer: memories are view-only. */
  access?: "owner" | "family";
};

type JourneyLetter = {
  submissionId: string;
  letterId?: string | null;
  title?: string | null;
  content?: string | null;
  locale?: string | null;
  createdAt: string;
};

const CATEGORY_ORDER: MemoryFolderCategory[] = ["photo", "video", "polaroid", "letter"];

const CATEGORY_LABEL = {
  ko: { photo: "사진", video: "영상", polaroid: "폴라로이드", letter: "편지" },
  en: { photo: "Photos", video: "Videos", polaroid: "Polaroids", letter: "Letters" },
} as const;

const PHOTO_VIEWER_COPY = {
  ko: {
    photos: "사진",
    close: "사진 뷰어 닫기",
    previous: "이전 사진",
    next: "다음 사진",
    favoriteAdd: "즐겨찾기 추가",
    favoriteRemove: "즐겨찾기 해제",
    delete: "기록 삭제",
    polaroid: "폴라로이드",
    letter: "AI 편지",
    beam: "Beam",
    collar: "목걸이에 사용",
  },
  en: {
    photos: "Photos",
    close: "Close photo viewer",
    previous: "Previous photo",
    next: "Next photo",
    favoriteAdd: "Add to favorites",
    favoriteRemove: "Remove from favorites",
    delete: "Delete memory",
    polaroid: "Polaroid",
    letter: "AI Letter",
    beam: "Beam",
    collar: "Use on Collar",
  },
} as const;

type MediaHit = {
  item: MemoryLibraryItem;
  assetId: string;
  url: string;
  /** Small display copy for tiles and covers; the original `url` stays for the detail view. */
  thumbUrl?: string;
  /** Still frame for a video tile, when one was saved with the video. */
  posterUrl?: string;
  kind: "image" | "video";
};

type MemoryScope = "all" | "summary" | "photo" | "video" | "meta";

type FolderSummary = {
  photoCount: number;
  videoCount: number;
  cover: MemoryLibraryItem["assets"][number] | null;
};

type MemoriesView = {
  items: MemoryLibraryItem[];
  letters: JourneyLetter[];
  summary: FolderSummary | null;
};

/** What each screen asks the server for. Monthly albums need dated entries and signed cover media. */
function memoryScopeFor(view: "archive" | "months" | "timeline", category: MemoryFolderCategory | null, memorialMediaPair = false): MemoryScope {
  // The timeline shows written stories too, so it reads the whole archive.
  if (view !== "months") return "all";
  // The month/year overview groups real entries and chooses each month's cover.
  if (!category) return "all";
  if (memorialMediaPair && (category === "photo" || category === "video")) return "all";
  return category === "photo" || category === "video" ? category : "meta";
}

/**
 * In-memory cache for this tab only (never written to storage), keyed by signed-in viewer.
 * A cached screen renders at once and is refreshed in the background. A different viewer,
 * or a signed-out response, clears it.
 */
const SIGNED_LINK_REUSE_MS = 40 * 60 * 1000;
const memoriesCache: {
  viewer: string | null;
  views: Map<string, MemoriesView>;
  links: Map<string, { url: string; thumbUrl?: string; posterUrl?: string; signedAt: number }>;
} = { viewer: null, views: new Map(), links: new Map() };

function syncMemoriesCacheViewer(viewer: string | null) {
  if (memoriesCache.viewer !== viewer) {
    memoriesCache.viewer = viewer;
    memoriesCache.views.clear();
    memoriesCache.links.clear();
  }
}

function clearMemoriesCache() {
  memoriesCache.views.clear();
  memoriesCache.links.clear();
}

function forgetPetMemories(petId: string) {
  for (const key of [...memoriesCache.views.keys()]) {
    if (key.startsWith(`${petId}:`)) memoriesCache.views.delete(key);
  }
}

/** Keeps an asset's earlier signed links while they are still fresh, so the browser reuses its cached copy. */
function withStableLinks<T extends { assetId: string; url: string; thumbUrl?: string; posterUrl?: string }>(asset: T): T {
  if (asset.url.startsWith("/")) return asset;
  const now = Date.now();
  const known = memoriesCache.links.get(asset.assetId);
  if (known && now - known.signedAt < SIGNED_LINK_REUSE_MS && (known.thumbUrl || !asset.thumbUrl) && (known.posterUrl || !asset.posterUrl)) {
    return { ...asset, url: known.url, thumbUrl: known.thumbUrl, posterUrl: known.posterUrl };
  }
  memoriesCache.links.set(asset.assetId, { url: asset.url, thumbUrl: asset.thumbUrl, posterUrl: asset.posterUrl, signedAt: now });
  return asset;
}

/** Loads one Memories screen for a pet: its scoped archive data merged with saved Polaroids. */
async function fetchMemoriesView(petId: string | null, requestedScope: MemoryScope, owner: boolean): Promise<MemoriesView | "login" | "unavailable"> {
  const [response, gallery] = await Promise.all([
    petId ? fetch(`/api/my/pets/${petId}/memories?scope=${requestedScope}`) : Promise.resolve(null),
    owner && petId ? fetchMyPolaroids(undefined, petId).catch(() => []) : Promise.resolve([]),
  ]);
  if (response?.status === 401) return "login";
  const body = response?.ok
    ? await response.json() as { timeline?: MemoryLibraryItem[]; polaroids?: SavedPolaroidMemory[]; letters?: JourneyLetter[]; summary?: FolderSummary }
    : { timeline: [], polaroids: [], letters: [] };
  if (petId && response && !response.ok && gallery.length === 0) return "unavailable";
  const timeline = (body.timeline ?? []).map((item) => ({
    ...item,
    place: item.place ?? null,
    favorite: Boolean(item.favorite),
    assets: item.assets.map(withStableLinks),
  }));
  const savedPolaroids = gallery.filter(item => petId && item.petId === petId);
  const seen = new Set<string>();
  const polaroids = [
    ...polaroidLibraryItems(body.polaroids ?? []),
    ...polaroidLibraryItems(savedPolaroids.map((item) => ({
      resultId: item.resultId,
      petName: item.petName,
      createdAt: item.createdAt,
      source: item.source,
      imageUrl: myPolaroidImageUrl(item.resultId, item.source),
    }))),
  ].filter((item) => {
    if (seen.has(item.entryId)) return false;
    seen.add(item.entryId);
    return true;
  });
  return {
    items: [...timeline, ...polaroids],
    letters: (body.letters ?? []).filter((letter) => letter.submissionId && letter.createdAt),
    summary: body.summary
      ? { ...body.summary, cover: body.summary.cover ? withStableLinks(body.summary.cover) : null }
      : null,
  };
}

/** Memorial Hall's one-photo picker uses its narrow owner-scoped archive read. */
async function fetchMemorialHallSelectionView(petId: string | null): Promise<MemoriesView | "login" | "unavailable"> {
  if (!petId) return "unavailable";
  const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/memorial-hall`, { cache: "no-store" });
  if (response.status === 401) return "login";
  if (!response.ok) return "unavailable";
  const body = await response.json() as {
    photos?: Array<{ source: "pet_first" | "legacy_photo"; entryId: string; title: string | null; happenedOn: string | null; createdAt: string; contentType: string; url: string }>;
    letters?: JourneyLetter[];
  };
  return {
    items: (body.photos ?? []).map((photo): MemoryLibraryItem => ({
      entryId: photo.entryId,
      kind: "photo",
      title: photo.title,
      story: null,
      place: null,
      favorite: false,
      happenedOn: photo.happenedOn,
      createdAt: photo.createdAt,
      origin: photo.source === "pet_first" ? "pet_first" : "legacy",
      deletable: false,
      assets: [{ assetId: photo.entryId, url: photo.url, thumbUrl: photo.url, contentType: photo.contentType, order: 0 }],
    })),
    letters: (body.letters ?? []).filter((letter) => letter.submissionId && letter.createdAt),
    summary: null,
  };
}

const EMPTY_COPY = "아직 기록한 추억이 없어요. 우리 아이의 첫 사진이나 영상을 남겨보세요.";
const VIDEO_ACCEPT = "video/mp4,video/webm,video/quicktime";
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

export function MemoriesArchive({
  access,
  viewerKey = null,
  pets,
  selectedPetId,
  view = "archive",
  month = null,
  category = null,
  branch = null,
}: {
  access: "guest" | "owner" | "unavailable";
  /** The signed-in viewer, so cached screens are never shown to another account. */
  viewerKey?: string | null;
  pets: MemoriesPet[];
  selectedPetId: string | null;
  view?: "archive" | "months" | "timeline";
  month?: string | null;
  category?: MemoryFolderCategory | null;
  branch?: "living" | "memorial" | null;
}) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const pet = pets.find((item) => item.petId === selectedPetId) ?? null;
  const isLivingJourney = pet?.lifeStatus === "living";
  const isMemorialJourney = pet?.lifeStatus === "memorial" && view === "timeline";
  const isMemorialArchive = pet?.lifeStatus === "memorial" && view === "months";
  const isMediaArchive = view === "months" && (category === "photo" || category === "video");
  const isMonthlyOverview = view === "months" && !category && isLivingJourney;
  const isArtworkArchive = view === "months" && category === "polaroid" && isLivingJourney;
  // Adding, favoriting, deleting and making Polaroids/Beam scenes are the owner's.
  const canEdit = access === "owner" && pet?.access !== "family";
  const nextSearchParams = useSearchParams();
  const searchParams = new URLSearchParams(nextSearchParams.toString());
  const collarSelectionMode = isCollarGallerySource(searchParams);
  const hallSelectionMode = searchParams.getAll("select").length === 1
    && searchParams.get("select") === "memorial-hall"
    && category === "photo"
    && branch === "memorial"
    && pet?.lifeStatus === "memorial"
    && canEdit;
  const [items, setItems] = useState<MemoryLibraryItem[]>([]);
  const [letters, setLetters] = useState<JourneyLetter[]>([]);
  const [summary, setSummary] = useState<FolderSummary | null>(null);
  const [loading, setLoading] = useState(access === "owner");
  const [loadError, setLoadError] = useState<"login" | "unavailable" | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [localPreview, setLocalPreview] = useState<{ url: string; kind: "image" | "video" } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [importDraft, setImportDraft] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const requestRef = useRef(0);
  const viewerRef = useRef<HTMLDivElement>(null);
  const viewerCloseRef = useRef<HTMLButtonElement>(null);
  const viewerReturnFocusRef = useRef<HTMLElement | null>(null);

  const scope = memoryScopeFor(view, category, pet?.lifeStatus === "memorial");
  const load = useCallback(async () => {
    if (access !== "owner") {
      // Signed out (or the archive is off): drop anything an earlier viewer left in this tab.
      syncMemoriesCacheViewer(null);
      return;
    }
    const petId = pet?.petId ?? null;
    syncMemoriesCacheViewer(viewerKey);
    const requestId = ++requestRef.current;
    const cacheKey = `${petId}:${scope}`;
    // A screen seen earlier in this tab opens at once; the full archive also covers every narrower screen.
    const cached = hallSelectionMode || !canEdit ? null : memoriesCache.views.get(cacheKey)
      ?? memoriesCache.views.get(`${petId}:all`)
      // The Polaroid and Letter folders use the same Polaroids and letters the folder index loaded.
      ?? (scope === "meta" ? memoriesCache.views.get(`${petId}:summary`) ?? null : null);
    setLoadError(null);
    if (cached) {
      setItems(cached.items);
      setLetters(cached.letters);
      setSummary(cached.summary);
      setLoading(false);
    } else {
      setLoading(true);
      setItems([]);
      setLetters([]);
      setSummary(null);
    }
    const result = hallSelectionMode
      ? await fetchMemorialHallSelectionView(petId)
      : await fetchMemoriesView(petId, scope, canEdit);
    if (requestId !== requestRef.current) return;
    setLoading(false);
    if (result === "login") {
      clearMemoriesCache();
      setItems([]);
      setLetters([]);
      setSummary(null);
      setLoadError("login");
      return;
    }
    if (result === "unavailable") {
      if (!cached) setLoadError("unavailable");
      return;
    }
    if (!hallSelectionMode && canEdit) memoriesCache.views.set(cacheKey, result);
    setItems(result.items);
    setLetters(result.letters);
    setSummary(result.summary);
    if (canEdit && scope === "summary" && petId) {
      // Warm the photo and video folders once the folder index is showing, so opening one is instant.
      const warm = () => {
        for (const folder of ["photo", "video"] as const) {
          if (memoriesCache.views.has(`${petId}:${folder}`)) continue;
          void fetchMemoriesView(petId, folder, canEdit).then((view) => {
            if (typeof view === "object" && memoriesCache.viewer === viewerKey) memoriesCache.views.set(`${petId}:${folder}`, view);
          });
        }
      };
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(warm, { timeout: 2000 });
      else window.setTimeout(warm, 600);
    }
  }, [access, viewerKey, pet, scope, hallSelectionMode, canEdit]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    return () => {
      if (localPreview) URL.revokeObjectURL(localPreview.url);
    };
  }, [localPreview]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setImportDraft(false);
      setPendingHref(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [category, pet?.petId]);

  // The open photo is part of the address (`photo=`), so browser back closes the
  // viewer first, and coming back from Polaroid, Letter or Beam reopens it.
  const router = useRouter();
  const here = useHereHref();
  const viewerPhotoId = searchParams.get(VIEWER_PHOTO_PARAM);
  const media = items
    .filter((item) => !isMoodJournalItem(item))
    .flatMap((item) => item.assets
      .filter((asset) => asset.contentType.startsWith("image/") || asset.contentType.startsWith("video/"))
      .map((asset) => ({
        item,
        assetId: asset.assetId,
        url: asset.url,
        thumbUrl: asset.thumbUrl,
        posterUrl: asset.posterUrl,
        kind: asset.contentType.startsWith("video/") ? "video" as const : "image" as const,
      })));
  const visible = favoritesOnly ? media.filter((hit) => hit.item.favorite) : media;
  const selected: MediaHit | null = viewerPhotoId ? visible.find((hit) => hit.assetId === viewerPhotoId) ?? null : null;

  // A photo named in the address that is no longer here (deleted, or another
  // folder) closes quietly instead of leaving a dead entry.
  useEffect(() => {
    if (!viewerPhotoId || loading || loadError || selected) return;
    window.history.replaceState(null, "", viewerPhotoHref(window.location.href, null));
  }, [viewerPhotoId, loading, loadError, selected]);

  const viewerOpen = selected !== null;
  useEffect(() => {
    if (!viewerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => viewerCloseRef.current?.focus({ preventScroll: true }));
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
    };
  }, [viewerOpen]);

  const viewerIndex = selected ? visible.findIndex((hit) => hit.assetId === selected.assetId) : -1;
  const viewerCopy = PHOTO_VIEWER_COPY[lang === "en" ? "en" : "ko"];
  const viewerActions: Array<{ kind: "polaroid" | "letter" | "beam" | "collar"; href: string; label: string; collarReturn?: boolean }> = [];
  // Polaroid, Letter and Beam come back to this photo, open in the viewer.
  const withBack = useWithBack();

  if (selected && pet && canEdit && selected.kind === "image") {
    if (selected.item.origin !== "polaroid") {
      viewerActions.push({
        kind: "polaroid",
        href: withBack(polaroidHrefFromArchive(pet.petId, selected.item.entryId, selected.assetId)),
        label: viewerCopy.polaroid,
      });
    }
    viewerActions.push({
      kind: "letter",
      href: withBack(letterHrefForPet(pet.lifeStatus, pet.petId)),
      label: viewerCopy.letter,
    });
    if (selected.item.origin !== "polaroid") {
      viewerActions.push({
        kind: "beam",
        href: withBack(beamSceneHref(pet.petId, selected.item.entryId, selected.assetId)),
        label: viewerCopy.beam,
      });
    }
    if (pet.lifeStatus === "living" && selected.item.origin !== "polaroid" && isUuid(selected.item.entryId) && isUuid(selected.assetId)) {
      // From the Collar's "choose from archive": back to that Collar screen with the photo.
      // From the normal gallery: a new Face page whose back returns to this viewer.
      const use = collarUseHref(pet.petId, { entryId: selected.item.entryId, assetId: selected.assetId }, { params: searchParams, here });
      viewerActions.push({ kind: "collar", href: use.href, label: viewerCopy.collar, collarReturn: use.mode === "replace" });
    }
  }
  // The folder page and the timeline share the unified Memories layout.
  const folderView = view === "months" || view === "timeline";
  const homeBranch = pet?.lifeStatus === "memorial" || (branch === "memorial" && pet?.lifeStatus !== "living") ? "memorial" : "living";
  const homeHref = entryHomePath(homeBranch, homeBranch === "memorial" && pet?.lifeStatus === "living" ? null : pet?.petId ?? null);
  const folderLang = lang === "en" ? "en" : "ko";

  function petArchiveHref(petId: string) {
    const target = pets.find((item) => item.petId === petId);
    const targetBranch = target?.lifeStatus === "living" || target?.lifeStatus === "memorial" ? target.lifeStatus : homeBranch;
    // Saved letters and Polaroids are the owner's; a shared pet opens its months instead.
    const ownerOnly = target?.access === "family" && (category === "polaroid" || category === "letter");
    if (view === "timeline") return memoriesTimelineHref(petId, targetBranch);
    if (folderView && category && !ownerOnly) return memoriesCategoryHref(petId, category, targetBranch);
    if (folderView) return memoriesMonthHref(petId, null, targetBranch);
    return memoriesHref(petId);
  }

  function openPet(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (!importDraft) return;
    event.preventDefault();
    setPendingHref(href);
  }

  function openViewer(hit: MediaHit) {
    const activeElement = document.activeElement;
    viewerReturnFocusRef.current = activeElement instanceof HTMLElement ? activeElement : null;
    // A history entry of its own: browser back closes the viewer before leaving the gallery.
    window.history.pushState(null, "", viewerPhotoHref(window.location.href, hit.assetId));
  }

  function closeViewer() {
    const closedId = selected?.assetId ?? null;
    const galleryHref = viewerPhotoHref(window.location.href, null);
    // Step back when the entry before is this gallery (opened here); otherwise
    // (reopened from a link) close in place, so back never reopens it.
    if (backNavigationMode(galleryHref, previousEntryPath()) === "history") window.history.back();
    else window.history.replaceState(null, "", galleryHref);
    window.requestAnimationFrame(() => {
      // The gallery keeps its place; a viewer reopened from a link returns to its own tile.
      const tile = viewerReturnFocusRef.current
        ?? (closedId ? document.querySelector<HTMLElement>(`[data-asset-id="${CSS.escape(closedId)}"]`) : null);
      tile?.focus({ preventScroll: viewerReturnFocusRef.current !== null });
      viewerReturnFocusRef.current = null;
    });
  }

  function moveViewer(offset: -1 | 1) {
    const next = viewerIndex + offset;
    // Moving between photos stays one entry: back still closes the viewer at once.
    if (next >= 0 && next < visible.length) window.history.replaceState(null, "", viewerPhotoHref(window.location.href, visible[next].assetId));
  }

  function applyOnCollar(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Back to the Collar screen that opened this gallery, which now shows the photo;
    // the gallery and viewer drop out of the way back.
    const collarScreen = backHrefFrom(searchParams, href);
    void returnToEntryThenReplace(collarScreen, href, (next) => router.replace(next));
  }

  async function savePhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pet) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const files = data.getAll("photos").filter((value): value is File => value instanceof File && value.size > 0);
    if (!files.length) return;
    setSaving(true);
    setSaveError(false);
    const response = await fetch(`/api/my/pets/${pet.petId}/photos`, { method: "POST", body: data });
    setSaving(false);
    if (!response.ok) {
      setSaveError(true);
      return;
    }
    form.reset();
    setImportDraft(false);
    forgetPetMemories(pet.petId);
    await load();
  }

  async function saveVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pet) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("video");
    if (!(file instanceof File) || file.size === 0) return;
    setSaving(true);
    setSaveError(false);
    try {
      data.set("duration", String(await videoDuration(file)));
    } catch {
      setSaving(false);
      setSaveError(true);
      return;
    }
    try {
      // A still frame for the video's tile; the upload goes ahead without it if it cannot be made.
      const poster = await captureVideoPoster(file);
      if (poster) data.set("poster", poster, "poster.jpg");
    } catch {
      // No still frame; the tile falls back to the video itself.
    }
    const response = await fetch(`/api/my/pets/${pet.petId}/videos`, { method: "POST", body: data });
    setSaving(false);
    if (!response.ok) {
      setSaveError(true);
      return;
    }
    form.reset();
    setImportDraft(false);
    forgetPetMemories(pet.petId);
    await load();
  }

  async function toggleFavorite(hit: MediaHit) {
    if (!pet || !hit.item.deletable) return;
    const favorite = !hit.item.favorite;
    const response = await fetch(`/api/my/pets/${pet.petId}/memories`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entryId: hit.item.entryId, favorite }),
    });
    if (!response.ok) {
      setSaveError(true);
      return;
    }
    forgetPetMemories(pet.petId);
    setItems((current) => current.map((item) => (item.entryId === hit.item.entryId ? { ...item, favorite } : item)));
  }

  async function remove(hit: MediaHit) {
    if (!pet || !hit.item.deletable) return;
    if (!window.confirm(copy.deleteConfirm)) return;
    const response = await fetch(`/api/my/pets/${pet.petId}/memories`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entryId: hit.item.entryId }),
    });
    if (!response.ok) {
      setSaveError(true);
      return;
    }
    forgetPetMemories(pet.petId);
    setItems((current) => current.filter((item) => item.entryId !== hit.item.entryId));
    if (selected) closeViewer();
  }

  async function patchItem(item: MemoryLibraryItem, patch: { title?: string | null; place?: string | null; happenedOn?: string | null; favorite?: boolean }) {
    if (!pet || !item.deletable) return;
    setSaveError(false);
    const response = await fetch(`/api/my/pets/${pet.petId}/memories`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entryId: item.entryId, ...patch }),
    });
    if (!response.ok) {
      setSaveError(true);
      return;
    }
    forgetPetMemories(pet.petId);
    setItems((current) => current.map((entry) => (entry.entryId === item.entryId ? { ...entry, ...patch } : entry)));
  }

  async function removeItem(item: MemoryLibraryItem) {
    if (!pet || !item.deletable) return;
    if (!window.confirm(copy.deleteConfirm)) return;
    const response = await fetch(`/api/my/pets/${pet.petId}/memories`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entryId: item.entryId }),
    });
    if (!response.ok) {
      setSaveError(true);
      return;
    }
    forgetPetMemories(pet.petId);
    setItems((current) => current.filter((entry) => entry.entryId !== item.entryId));
  }

  const showLandingHero = !folderView && (access === "guest" || (access === "owner" && !pet));

  return (
    <div data-testid={isMemorialJourney ? "memorial-journey" : "memories-archive"} className={`${isLivingJourney || isMemorialJourney || isMemorialArchive || isMediaArchive ? "st-paper st-body !bg-[#F8F5EE] !bg-none text-[#2F352D]" : "scheme-light bg-[#e7f0f4] text-[#1e4d3a]"} flex h-[100svh] flex-col overflow-hidden ${lang === "ko" ? "break-keep" : ""}`}>
      {isMemorialJourney && pet ? (
        <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
          <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
            <h1 className="st-headline min-w-0 truncate text-xl text-[#2F352D]">{lang === "en" ? `${pet.petName}’s Journey` : `${pet.petName}의 여정`}</h1>
            <PetContextSelector
              variant="header"
              pets={pets}
              selectedPetId={pet.petId}
              statusLabels={{ living: lang === "en" ? "Living with me" : "함께 살고 있어요", memorial: lang === "en" ? "In memory" : "기억 속에 있어요", unspecified: lang === "en" ? "Status not set" : "상태 확인 필요" }}
              selectedLabel={lang === "en" ? "Current pet" : "현재 아이"}
              manageLabel={lang === "en" ? "Manage pets" : "반려동물 관리"}
              manageHref={`/my/pets?pet=${encodeURIComponent(pet.petId)}`}
              hrefFor={(item) => petArchiveHref(item.petId)}
              onNavigate={openPet}
            />
          </div>
        </header>
      ) : null}
      {isLivingJourney && pet && !isMediaArchive && !isMonthlyOverview && !isArtworkArchive ? (
        <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3">
            <h1 className="st-headline min-w-0 truncate text-xl text-[#2F352D]">{lang === "en" ? `${pet.petName}’s Journey` : `${pet.petName}의 여정`}</h1>
            <div className="min-w-0 max-w-[68%] shrink-0">
              <PetContextSelector
                variant="header"
                pets={pets}
                selectedPetId={pet.petId}
                statusLabels={{ living: lang === "en" ? "Living with me" : "곁에 있어요", memorial: lang === "en" ? "In memory" : "추억 속에 있어요", unspecified: lang === "en" ? "Status not set" : "상태 확인 필요" }}
                selectedLabel={lang === "en" ? "Current pet" : "현재 아이"}
                manageLabel={lang === "en" ? "Manage pets" : "반려동물 관리"}
                manageHref={`/my/pets?pet=${encodeURIComponent(pet.petId)}`}
                hrefFor={(item) => petArchiveHref(item.petId)}
                onNavigate={openPet}
              />
            </div>
          </div>
        </header>
      ) : null}
      {showLandingHero ? (
        <MemoriesHero
          title="우리아이의 여정"
          body={EMPTY_COPY}
          preview={localPreview}
          onPick={(file) => {
            if (localPreview) URL.revokeObjectURL(localPreview.url);
            if (!file) {
              setLocalPreview(null);
              return;
            }
            setLocalPreview({
              url: URL.createObjectURL(file),
              kind: file.type.startsWith("video/") ? "video" : "image",
            });
          }}
          pet={pet}
          access={access}
          saving={saving}
          saveError={saveError}
          onSavePhoto={savePhoto}
          onSaveVideo={saveVideo}
          homeHref={homeHref}
        />
      ) : (
      <main className={`min-h-0 w-full flex-1 overflow-y-auto pb-8 pt-5 ${isMediaArchive ? "!bg-[#F8F5EE] !bg-none" : ""} ${folderView ? "mx-0 max-w-none px-0" : "mx-auto max-w-[430px] px-4"}`}>
        {pet && !isLivingJourney && !isMemorialJourney && !(isMemorialArchive && !category) ? <div className={folderView ? "mx-auto max-w-[430px] px-4" : ""}><PetContextSelector pets={pets} selectedPetId={pet.petId} statusLabels={{ living: lang === "en" ? "Living with me" : "곁에 있어요", memorial: lang === "en" ? "In memory" : "추억 속에 있어요", unspecified: lang === "en" ? "Status not set" : "상태 확인 필요" }} selectedLabel={lang === "en" ? "Current pet" : "현재 아이"} manageLabel={lang === "en" ? "Manage pets" : "반려동물 관리"} manageHref={`/my/pets?pet=${encodeURIComponent(pet.petId)}`} hrefFor={(item) => petArchiveHref(item.petId)} onNavigate={openPet} /> </div> : null}
        {isLivingJourney && !isMediaArchive && !isMonthlyOverview && !isArtworkArchive ? <JourneySectionNav
          lang={folderLang}
          petId={pet?.petId ?? null}
          canEdit={canEdit}
          branch="living"
          active={view === "timeline" ? "timeline" : view === "months" && !category ? "monthly" : view === "months" && (category === "photo" || category === "video") ? "media" : "artwork"}
        /> : null}
        {isMemorialJourney ? <JourneySectionNav lang={folderLang} petId={pet?.petId ?? null} canEdit={canEdit} branch="memorial" active="timeline" /> : null}
        {view === "timeline" ? (
          isLivingJourney ? <JourneyTimeline
            theme="living"
            lang={folderLang}
            copy={copy}
            items={items}
            media={media}
            petId={pet?.petId ?? null}
            petName={pet?.petName ?? ""}
            loading={loading}
            canEdit={canEdit}
            favoritesOnly={favoritesOnly}
            onFavoritesOnly={setFavoritesOnly}
            saveError={saveError}
            onPatch={(item, patch) => void patchItem(item, patch)}
            onRemove={(item) => void removeItem(item)}
            pendingHref={pendingHref}
            onStay={() => setPendingHref(null)}
          /> : isMemorialJourney ? <JourneyTimeline
            theme="memorial"
            lang={folderLang}
            copy={copy}
            items={items}
            media={visible}
            petId={pet?.petId ?? null}
            petName={pet?.petName ?? ""}
            loading={loading}
            canEdit={canEdit}
            favoritesOnly={favoritesOnly}
            onFavoritesOnly={setFavoritesOnly}
            saveError={saveError}
            onPatch={(item, patch) => void patchItem(item, patch)}
            onRemove={(item) => void removeItem(item)}
            pendingHref={pendingHref}
            onStay={() => setPendingHref(null)}
          /> : <MemoryTimeline
            lang={folderLang}
            copy={copy}
            items={items}
            media={visible}
            petId={pet?.petId ?? null}
            petName={pet?.petName ?? ""}
            lifeStatus={pet?.lifeStatus ?? null}
            branch={homeBranch}
            loading={loading}
            canEdit={canEdit}
            favoritesOnly={favoritesOnly}
            onFavoritesOnly={setFavoritesOnly}
            saveError={saveError}
            onOpen={openViewer}
            onPatch={(item, patch) => void patchItem(item, patch)}
            onRemove={(item) => void removeItem(item)}
            pendingHref={pendingHref}
            onStay={() => setPendingHref(null)}
          />
        ) : null}
        {view === "months" ? (
          <MonthFolders
            lang={folderLang}
            media={visible}
            petId={pet?.petId ?? null}
            petName={pet?.petName ?? ""}
            homeHref={homeHref}
            branch={homeBranch}
            lifeStatus={pet?.lifeStatus ?? null}
            category={category}
            letters={letters}
            summary={summary}
            loading={loading}
            onOpen={openViewer}
            canAdd={canEdit}
            showMediaSwitch={isLivingJourney}
            pets={pets}
            onNavigatePet={openPet}
            hrefForPet={petArchiveHref}
            pendingHref={pendingHref}
            onStay={() => setPendingHref(null)}
            collarSelectionMode={collarSelectionMode}
            hallSelectionMode={hallSelectionMode}
          />
        ) : null}

        {folderView ? null : <header className="flex items-center gap-3">
          <div className="min-w-0">
            <h1 className="st-headline text-[1.7rem] font-semibold leading-snug text-[#1e4d3a]">우리아이의 여정</h1>
          </div>
        </header>}

        {!folderView && pendingHref ? (
          <DraftSwitch href={pendingHref} lang={lang} onStay={() => setPendingHref(null)} />
        ) : null}

        {!folderView && access === "unavailable" ? (
          <p className="mt-5 px-1 text-sm leading-6 text-[#1e4d3a]">이 환경에서는 계정 저장이 아직 준비되지 않았어요. 사진은 서버에 올리지 않아요.</p>
        ) : null}

        {!folderView && canEdit && pet ? (
          <MediaImportForms
            id="import"
            saving={saving}
            saveError={saveError}
            tone="paper"
            onSavePhoto={savePhoto}
            onSaveVideo={saveVideo}
            onDraft={setImportDraft}
          />
        ) : null}
        {!folderView && loadError === "login" ? (
          // The session ended while this screen was open: sign in again and come back here.
          <Link href={authEntryPath(here)} className="st-btn st-btn-forest mt-4 w-full">다시 로그인</Link>
        ) : null}
        {!folderView && loadError === "unavailable" ? <p className="mt-4 text-sm leading-6 text-[#1e4d3a]">이 환경에서는 계정 저장이 아직 준비되지 않았어요.</p> : null}

        {!folderView && access === "owner" && pet && !loading && !loadError ? (
          <div className="mt-4">
            <button type="button" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((value) => !value)} className={`st-btn min-h-11 ${favoritesOnly ? "st-btn-sage" : "st-btn-quiet"}`}>
              즐겨찾기
            </button>
          </div>
        ) : null}

        {!folderView && loading ? <p className="mt-6 text-sm text-[#1e4d3a]">추억을 불러오는 중이에요.</p> : null}

        {!folderView && access === "owner" && pet && !loading && !loadError && favoritesOnly && media.length && visible.length === 0 ? (
          <p data-testid="memories-empty" className="mt-6 text-sm leading-6 text-[#1e4d3a]">즐겨찾기한 기록이 아직 없어요.</p>
        ) : null}

      </main>
      )}
      {!collarSelectionMode && !hallSelectionMode ? <StoryTabbar current={homeBranch === "memorial" && folderView ? "journey" : "memories"} {...storyTabProps(copy, pet?.petId ?? null, access === "owner", pet?.lifeStatus === "living" || pet?.lifeStatus === "memorial" ? pet.lifeStatus : homeBranch)} /> : null}
      {selected && pet ? (
        <div
          ref={viewerRef}
          role="dialog"
          aria-modal="true"
          aria-label={`${pet.petName} · ${viewerCopy.photos}`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeViewer();
              return;
            }
            if (selected.kind === "image" && event.key === "ArrowLeft" && viewerIndex > 0) {
              event.preventDefault();
              moveViewer(-1);
              return;
            }
            if (selected.kind === "image" && event.key === "ArrowRight" && viewerIndex < visible.length - 1) {
              event.preventDefault();
              moveViewer(1);
              return;
            }
            if (event.key === "Tab") {
              const focusable = viewerRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], video[controls]");
              if (!focusable?.length) return;
              const first = focusable[0];
              const last = focusable[focusable.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }
          }}
          className="fixed inset-0 z-[300] flex flex-col items-center bg-[#151a17] text-[#f7f5ef]"
          data-testid="memory-photo-viewer"
        >
          <header className="flex w-full max-w-[610px] items-center gap-3 px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:px-[18px] sm:py-3.5">
            <button ref={viewerCloseRef} type="button" onClick={closeViewer} aria-label={viewerCopy.close} className="flex size-10 shrink-0 items-center justify-center rounded-full text-2xl leading-none text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4e4b9]">×</button>
            <div className="min-w-0 flex-1 text-center">
              <h2 className="truncate text-sm font-medium">{pet.petName} · {viewerCopy.photos}</h2>
              <p className="truncate text-xs text-white/65">{viewerIndex >= 0 ? `${viewerIndex + 1} / ${visible.length}` : ""}{selected.item.happenedOn || selected.item.createdAt ? ` · ${selected.item.happenedOn || selected.item.createdAt.slice(0, 10)}` : ""}</p>
            </div>
            {canEdit && selected.item.origin !== "polaroid" ? (
              <button type="button" aria-label={selected.item.favorite ? viewerCopy.favoriteRemove : viewerCopy.favoriteAdd} aria-pressed={selected.item.favorite} onClick={() => void toggleFavorite(selected)} className="flex size-10 shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4e4b9]">
                <ViewerFavoriteIcon active={selected.item.favorite} />
              </button>
            ) : canEdit && selected.item.deletable ? <span className="size-10 shrink-0" aria-hidden="true" /> : null}
            {canEdit && selected.item.deletable ? (
              <button type="button" aria-label={viewerCopy.delete} onClick={() => void remove(selected)} className="flex size-10 shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4e4b9]">
                <ViewerDeleteIcon />
              </button>
            ) : null}
          </header>

          <div className="relative flex min-h-0 w-full max-w-[850px] flex-1 items-center justify-center overflow-hidden px-3 py-1 sm:px-5">
            {selected.kind === "video" ? (
              <video src={selected.url} poster={selected.posterUrl} controls playsInline preload="metadata" className="max-h-full max-w-full object-contain" />
            ) : (
              // Signed storage URLs are outside the image optimizer allowlist. The full display URL is only mounted when the viewer opens.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={selected.url} alt={selected.item.title || pet.petName} className="h-full w-full object-contain" />
            )}
            {selected.kind === "image" && viewerIndex > 0 ? (
              <button type="button" onClick={() => moveViewer(-1)} aria-label={viewerCopy.previous} className="absolute left-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-2xl text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4e4b9]">‹</button>
            ) : null}
            {selected.kind === "image" && viewerIndex >= 0 && viewerIndex < visible.length - 1 ? (
              <button type="button" onClick={() => moveViewer(1)} aria-label={viewerCopy.next} className="absolute right-3 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-2xl text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4e4b9]">›</button>
            ) : null}
          </div>

          {viewerActions.length ? (
            <footer className="w-full max-w-[680px] border-t border-white/15 bg-[#151a17] px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-4 sm:pt-3">
              <nav aria-label={lang === "en" ? "Photo actions" : "사진 작업"} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${viewerActions.length}, minmax(0, 1fr))` }}>
                {viewerActions.map((action) => (
                  <Link key={action.kind} href={action.href} onClick={action.collarReturn ? (event) => applyOnCollar(event, action.href) : undefined} className="flex min-h-16 min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-center text-white/90 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4e4b9]">
                    <ViewerActionIcon kind={action.kind} />
                    <span className="max-w-full truncate text-[11px] leading-tight">{action.label}</span>
                  </Link>
                ))}
              </nav>
            </footer>
          ) : <div className="h-[max(1rem,env(safe-area-inset-bottom))] shrink-0" />}
        </div>
      ) : null}
    </div>
  );
}

function MemoriesHero({
  title,
  body,
  preview,
  onPick,
  pet,
  access,
  saving,
  saveError,
  onSavePhoto,
  onSaveVideo,
  homeHref,
}: {
  title: string;
  body: string;
  preview: { url: string; kind: "image" | "video" } | null;
  onPick: (file: File | null) => void;
  pet: MemoriesPet | null;
  access: "guest" | "owner" | "unavailable";
  saving: boolean;
  saveError: boolean;
  onSavePhoto: (event: FormEvent<HTMLFormElement>) => void;
  onSaveVideo: (event: FormEvent<HTMLFormElement>) => void;
  homeHref: string;
}) {
  const heroSrc = preview?.kind === "image" ? preview.url : pet?.heroUrl || pet?.avatarUrl || POSE_ART.shibaHome;

  return (
    <main className="relative min-h-0 w-full flex-1 overflow-hidden">
      {preview?.kind === "video" ? (
        <video src={preview.url} muted playsInline autoPlay loop className="absolute inset-0 h-full w-full scale-[1.06] object-cover object-center" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={heroSrc} alt="" className="absolute inset-0 h-full w-full scale-[1.14] object-cover object-[center_42%]" />
      )}
      <div className="absolute inset-x-0 bottom-0 h-[52%] bg-gradient-to-t from-[#10281f]/88 via-[#10281f]/45 to-transparent" />
      <div className="relative z-[1] mx-auto flex h-full w-full max-w-[430px] flex-col justify-end px-4 pb-4 pt-[env(safe-area-inset-top)]">
        <h1 className="st-headline text-balance text-[clamp(1.45rem,6vw,1.85rem)] leading-[1.25] text-[#f6ebe3]">{title}</h1>
        {pet ? <p className="mt-1 text-sm font-semibold text-[#ead6c4]">{pet.petName}{pet.species ? ` · ${pet.species}` : ""}</p> : null}
        <p data-testid="memories-empty" className="mt-2 max-w-[22rem] text-sm leading-5 text-[#ead6c4]">{body}</p>

        {access === "guest" ? (
          <div className="mt-4 grid gap-2">
            <label className="st-btn st-btn-forest w-full">
              사진·동영상 가져오기
              <input
                type="file"
                accept={`${IMAGE_ACCEPT},${VIDEO_ACCEPT}`}
                className="sr-only"
                onChange={(event) => onPick(event.currentTarget.files?.[0] ?? null)}
              />
            </label>
            <p className="text-xs leading-5 text-[#d9c2b0]">이 브라우저에만 잠시 보여요. 계정에는 저장되지 않아요.</p>
            <Link href={homeHref} className="st-btn st-btn-quiet w-full !bg-[#f6ebe3]/92">홈으로</Link>
          </div>
        ) : null}

        {access === "owner" && pet ? (
          <MediaImportForms
            id="import"
            saving={saving}
            saveError={saveError}
            tone="hero"
            onSavePhoto={onSavePhoto}
            onSaveVideo={onSaveVideo}
          />
        ) : null}

        {access === "owner" && !pet ? (
          <Link href={homeHref} className="st-btn st-btn-forest mt-4 w-full">홈으로</Link>
        ) : null}
      </div>
    </main>
  );
}

function MediaImportForms({
  id,
  saving,
  saveError,
  tone,
  onSavePhoto,
  onSaveVideo,
  onDraft,
}: {
  id?: string;
  saving: boolean;
  saveError: boolean;
  tone: "paper" | "hero";
  onSavePhoto: (event: FormEvent<HTMLFormElement>) => void;
  onSaveVideo: (event: FormEvent<HTMLFormElement>) => void;
  onDraft?: (dirty: boolean) => void;
}) {
  const hero = tone === "hero";
  const labelClass = hero ? "text-xs font-medium text-[#1e4d3a]" : "text-sm font-medium text-[#1e4d3a]";
  const hintClass = "text-xs text-[#1e4d3a]";
  const fieldClass = "st-field !border-[#ead6c4] !bg-[#e7f0f4] !text-[#1e4d3a]";
  const quietBtn = "st-btn w-full border border-[#55603a] bg-[#55603a] font-semibold text-[#f6ebe3] hover:bg-[#46502f]";
  const actionBtn = "st-btn min-h-12 w-full border border-[#55603a] bg-[#f6ebe3] text-sm font-semibold text-[#1e4d3a] hover:bg-[#ead6c4]";
  const shootBtn = actionBtn;
  const pickBtn = actionBtn;
  const formCard = hero
    ? "grid gap-3 rounded-[16px] border border-[#ead6c4] bg-[#f6ebe3]/95 p-3"
    : "grid gap-3 rounded-[20px] border border-[#ead6c4] bg-[#f6ebe3] p-3 shadow-[0_12px_24px_-16px_rgba(30,77,58,0.45)]";

  return (
    <div id={id} data-import-forms="" className={`grid gap-3 ${hero ? "mt-4" : "mt-5"}`}>
      <form onSubmit={onSavePhoto} onChange={(event) => onDraft?.(formsHaveDraft(event.currentTarget))} className={formCard}>
        {hero ? null : <p className="text-sm font-semibold text-[#1e4d3a]">사진</p>}
        <div className="grid grid-cols-2 gap-2">
          <label className={shootBtn}>
            사진 바로 찍기
            <input name="photos" type="file" accept={IMAGE_ACCEPT} capture="environment" className="sr-only" />
          </label>
          <label className={pickBtn}>
            사진 가져오기
            <input name="photos" type="file" accept={IMAGE_ACCEPT} className="sr-only" />
          </label>
        </div>
        <label className={`grid gap-1 ${labelClass}`}>
          촬영일
          <input name="memoryDate" type="date" className={fieldClass} />
        </label>
        <button type="submit" disabled={saving} className={quietBtn}>{saving ? "저장 중" : "사진 저장"}</button>
      </form>

      <form onSubmit={onSaveVideo} onChange={(event) => onDraft?.(formsHaveDraft(event.currentTarget))} className={formCard}>
        {hero ? null : <p className="text-sm font-semibold text-[#1e4d3a]">영상</p>}
        <div className="grid grid-cols-2 gap-2">
          <label className={shootBtn}>
            동영상 바로 찍기
            <input name="video" type="file" accept={VIDEO_ACCEPT} capture="environment" className="sr-only" />
          </label>
          <label className={pickBtn}>
            동영상 가져오기
            <input name="video" type="file" accept={VIDEO_ACCEPT} className="sr-only" />
          </label>
        </div>
        <label className={`grid gap-1 ${labelClass}`}>
          촬영일
          <input name="memoryDate" type="date" className={fieldClass} />
        </label>
        <p className={hintClass}>MP4 · WebM · MOV, 최대 30초 · 50MB</p>
        <button type="submit" disabled={saving} className={quietBtn}>{saving ? "저장 중" : "동영상 저장"}</button>
      </form>

      {saveError ? (
        <p role="alert" className={hero ? "text-sm text-[#ffd7c8]" : "text-sm text-[#8a4b32]"}>
          기록을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.
        </p>
      ) : null}
    </div>
  );
}

function monthTitle(key: string) {
  const [year, month] = key.split("-");
  if (!year || !month) return key;
  return `${year}년 ${Number(month)}월`;
}

const FOLDER_COPY = {
  ko: {
    kicker: "함께 만든 이야기",
    back: "뒤로",
    loading: "추억을 불러오는 중이에요.",
    emptyFolder: "아직 담긴 기록이 없어요",
    emptyOpen: "사진이나 동영상을 가져오면 촬영일에 맞춰 이 폴더로 들어와요.",
    importLabel: "기록 가져오기",
    count: (count: number) => `${count}개의 기록`,
  },
  en: {
    kicker: "Grouped by month",
    back: "Back",
    loading: "Gathering memories.",
    emptyFolder: "No memories in this folder yet",
    emptyOpen: "Imported photos and videos land here by the day they were taken.",
    importLabel: "Bring in memories",
    count: (count: number) => (count === 1 ? "1 memory" : `${count} memories`),
  },
} as const;

function MemoryFolderLink({
  href,
  title,
  detail,
  cover,
  contain,
}: {
  href: string;
  title: string;
  detail: string;
  cover: string | null;
  contain: boolean;
}) {
  return (
    <Link href={href} className="block min-w-0">
      <span className="relative block aspect-[5/4]">
        <svg viewBox="0 0 200 160" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <path d="M8 38h62l12 16h110v94H8V38z" fill="#ead6c4" />
          <path d="M8 54h184v94H8z" fill="#f6ebe3" stroke="#1e4d3a" strokeWidth="1.6" />
          <path d="M8 38h60l12 16H8z" fill="#1e4d3a" />
        </svg>
        <span className="absolute inset-x-[11%] bottom-[11%] top-[40%] overflow-hidden bg-[#e7f0f4]">
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover} alt="" decoding="async" className={contain ? "h-full w-full object-contain" : "h-full w-full object-cover object-center"} />
          ) : null}
        </span>
      </span>
      <span className="mt-2 block truncate text-sm font-semibold text-[#1e4d3a]">{title}</span>
      <span className="mt-0.5 block truncate text-xs text-[#1e4d3a]">{detail}</span>
    </Link>
  );
}

function mediaCategory(hit: MediaHit): Exclude<MemoryFolderCategory, "letter"> | null {
  if (hit.item.origin === "polaroid") return "polaroid";
  if (hit.kind === "video") return "video";
  if (hit.kind === "image") return "photo";
  return null;
}

function letterDay(createdAt: string) {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return createdAt.slice(0, 10);
  return seoulToday(created);
}

function CategoryFolderGrid({
  canViewCreations,
  petId,
  branch,
  lang,
  hits,
  letters,
  summary = null,
  className,
}: {
  petId: string | null;
  branch: "living" | "memorial";
  lang: "ko" | "en";
  canViewCreations: boolean;
  hits: MediaHit[];
  letters: JourneyLetter[];
  /** Server counts for photos and videos, when the index loaded without the whole archive. */
  summary?: FolderSummary | null;
  className?: string;
}) {
  const labels = CATEGORY_LABEL[lang];
  const copy = FOLDER_COPY[lang];
  return (
    <ul className={className ?? "grid grid-cols-2 gap-x-4 gap-y-6"}>
      {CATEGORY_ORDER.filter(category => canViewCreations || category === "photo" || category === "video").map((category) => {
        const fromSummary = summary && (category === "photo" || category === "video");
        const count = category === "letter"
          ? letters.length
          : fromSummary
            ? (category === "photo" ? summary.photoCount : summary.videoCount)
            : hits.filter((hit) => mediaCategory(hit) === category).length;
        const hitCover = category === "letter" || fromSummary ? null : hits.find((hit) => mediaCategory(hit) === category && hit.kind === "image");
        const summaryCover = fromSummary && category === "photo" ? summary.cover : null;
        return (
          <li key={category}>
            <MemoryFolderLink
              href={memoriesCategoryHref(petId, category, branch) + (category === "polaroid" ? "&filter=polaroid" : "")}
              title={labels[category]}
              detail={count === 0 ? copy.emptyFolder : copy.count(count)}
              cover={summaryCover ? summaryCover.thumbUrl ?? summaryCover.url : hitCover ? hitCover.thumbUrl ?? hitCover.url : null}
              contain={category === "polaroid"}
            />
          </li>
        );
      })}
    </ul>
  );
}

function MonthFolders({
  lang,
  media,
  petId,
  petName,
  homeHref,
  branch,
  lifeStatus = null,
  category,
  letters,
  summary,
  loading,
  onOpen,
  canAdd = true,
  showMediaSwitch = false,
  pets,
  onNavigatePet,
  hrefForPet,
  pendingHref,
  onStay,
  collarSelectionMode = false,
  hallSelectionMode = false,
}: {
  lang: "ko" | "en";
  canAdd?: boolean;
  showMediaSwitch?: boolean;
  pets: MemoriesPet[];
  onNavigatePet: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
  hrefForPet: (petId: string) => string;
  media: MediaHit[];
  petId: string | null;
  petName: string;
  homeHref: string;
  branch: "living" | "memorial";
  lifeStatus?: LifeStatus | null;
  category: MemoryFolderCategory | null;
  letters: JourneyLetter[];
  summary: FolderSummary | null;
  loading: boolean;
  onOpen: (hit: MediaHit) => void;
  pendingHref: string | null;
  onStay: () => void;
  collarSelectionMode?: boolean;
  hallSelectionMode?: boolean;
}) {
  const memorial = branch === "memorial";
  const copy = FOLDER_COPY[lang];
  const labels = CATEGORY_LABEL[lang];
  const unified = UNIFIED_COPY[lang];
  const router = useRouter();
  const withBack = useWithBack();
  const here = useHereHref();
  const [search, setSearch] = useState("");
  const [selectedYear, setSelectedYear] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<"all" | "photo" | "video">("all");
  const [artFilter, setArtFilter] = useState<"all" | "letter" | "polaroid" | "favorites">("all");
  const nextRouteParams = useSearchParams();
  const routeParams = new URLSearchParams(nextRouteParams.toString());
  const routeMonth = routeParams.get("month");
  const cancelSelectionHref = backHrefFrom(routeParams, petId ? collarFaceHref(petId) : memoriesTimelineHref(null, branch));
  // "Keep today's memory" opens the recording screen, which returns here when saved.
  const recordHref = canAdd && petId && !collarSelectionMode && !hallSelectionMode ? withBack(memoryRecordHref(petId)) : null;
  const hallCancelHref = backHrefFrom(routeParams, petId ? memorialSpaceHref(petId) : memoriesTimelineHref(null, branch), here);

  function hallPhotoReturnHref(hit: MediaHit) {
    if (!petId) return hallCancelHref;
    const target = new URL(hallCancelHref, "https://soul-trace.invalid");
    if (target.pathname !== "/memorial-space" || target.searchParams.get("pet") !== petId) {
      target.pathname = "/memorial-space";
      target.search = new URLSearchParams({ pet: petId }).toString();
      target.hash = "";
    }
    const source = hit.item.origin === "pet_first" ? "pet_first" : hit.item.origin === "legacy" ? "legacy_photo" : null;
    if (!source || !isUuid(hit.item.entryId)) return hallCancelHref;
    target.searchParams.set("hallDraft", "1");
    target.searchParams.set("hallPhotoSource", source);
    target.searchParams.set("hallPhotoEntryId", hit.item.entryId);
    return `${target.pathname}${target.search}`;
  }

  if (category) {
    const selectedMonth = routeMonth;
    const categoryHits = category === "letter" ? [] : media.filter((hit) => {
      const supportedSelectionItem = hit.item.origin === "polaroid"
        ? isUuid(hit.item.entryId.startsWith("polaroid:") ? hit.item.entryId.slice("polaroid:".length) : "")
        : isUuid(hit.item.entryId) && isUuid(hit.assetId);
      const selectionImage = collarSelectionMode && category === "photo" && hit.kind === "image" && supportedSelectionItem && (mediaCategory(hit) === "photo" || hit.item.origin === "polaroid");
      const hallSelectionImage = hallSelectionMode && category === "photo" && hit.kind === "image" && hit.item.origin !== "polaroid" && isUuid(hit.item.entryId) && isUuid(hit.assetId) && mediaCategory(hit) === "photo";
      const normalMatch = category === "photo" || category === "video"
        ? (mediaFilter === "all" ? mediaCategory(hit) === "photo" || mediaCategory(hit) === "video" : mediaCategory(hit) === mediaFilter)
        : mediaCategory(hit) === category;
      return (hallSelectionMode ? hallSelectionImage : selectionImage || (!collarSelectionMode && normalMatch) || (collarSelectionMode && category !== "photo" && supportedSelectionItem && normalMatch)) && (!selectedMonth || timelineMonthKey(hit.item) === selectedMonth);
    });
    const months = category === "letter" ? [] : groupLibraryByMonthAndDay(uniqueItems(categoryHits));
    const letterMonths = category === "letter" ? groupLetters(letters).filter(group => !selectedMonth || group.key === selectedMonth) : [];
    const count = category === "letter" ? letterMonths.reduce((n, group) => n + group.letters.length, 0) : categoryHits.length;
    return (
      <section data-testid="memory-category" className={`st-paper st-body !bg-[#F8F5EE] !bg-none mx-auto grid w-full gap-4 px-5 pb-8 text-[#2F352D] ${branch === "living" ? "max-w-4xl" : "max-w-[430px]"}`}>
        <header className="sticky top-0 z-10 -mx-5 flex items-center justify-between gap-3 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur">
          <div className="flex min-w-0 items-center gap-2">
          <BackFromUrlLink fallback={selectedMonth ? memoriesMonthHref(petId, selectedMonth, branch) : memoriesTimelineHref(petId, branch)} ariaLabel={copy.back} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-[#E5DFD3] bg-white text-[#2F352D]">
            <BackIcon />
          </BackFromUrlLink>
          <div className="min-w-0">
            <h1 className="st-headline truncate text-lg text-[#2F352D]">{category === "polaroid" ? (lang === "ko" ? "저장한 편지와 폴라로이드" : "Saved Letters & Polaroids") : petName ? `${petName} ${lang === "ko" ? "사진·영상" : "Photos & Videos"}` : labels[category]}</h1>
            {selectedMonth ? <p className="text-xs text-[#77786F]">{folderTitle(selectedMonth, lang)}</p> : null}
          </div>
          </div>
          {category === "polaroid" ? <PetContextSelector variant="header" pets={pets} selectedPetId={petId} statusLabels={{ living: lang === "en" ? "Living with me" : "곁에 있어요", memorial: lang === "en" ? "In memory" : "추억 속에 있어요", unspecified: lang === "en" ? "Status not set" : "상태 확인 필요" }} selectedLabel={lang === "en" ? "Current pet" : "현재 아이"} manageLabel={lang === "en" ? "Manage pets" : "반려동물 관리"} manageHref={`/my/pets?pet=${encodeURIComponent(petId ?? "")}`} hrefFor={(pet) => hrefForPet(pet.petId)} onNavigate={onNavigatePet} /> : recordHref && category !== "letter" ? <Link href={recordHref} className="shrink-0 rounded-full bg-[#526447] px-3 py-2 text-xs font-semibold text-white">＋ {lang === "ko" ? "올리기" : "Upload"}</Link> : null}
        </header>
        {collarSelectionMode && petId ? <div className="flex items-center justify-between gap-3 rounded-xl border border-[#D8E0D0] bg-[#F1F3ED] px-4 py-3"><p className="text-xs leading-5 text-[#43543A]">{lang === "en" ? "Choose a saved photo or Polaroid for this Collar. Videos are unavailable." : "목걸이에 사용할 저장된 사진이나 폴라로이드를 선택하세요. 동영상은 사용할 수 없어요."}</p><Link href={cancelSelectionHref} replace className="shrink-0 text-xs font-semibold text-[#526447] underline underline-offset-4">{lang === "en" ? "Cancel" : "취소"}</Link></div> : null}
        {hallSelectionMode && petId ? <div className="flex items-center justify-between gap-3 rounded-xl border border-[#D3C9DC] bg-[#EEE9F1] px-4 py-3"><p className="text-xs leading-5 text-[#5E5169]">{lang === "en" ? "Choose one saved photo for Memorial Hall." : "메모리얼 홀에 넣을 사진 한 장을 선택하세요."}</p><Link href={hallCancelHref} replace className="shrink-0 text-xs font-semibold text-[#756580] underline underline-offset-4">{lang === "en" ? "Cancel" : "취소"}</Link></div> : null}
        {category === "photo" || category === "video" ? <div className="grid gap-3">
          <label className="relative block"><SearchIcon/><input type="search" value={search} onChange={(e) => setSearch(e.currentTarget.value)} placeholder={lang === "ko" ? "날짜 또는 장소 검색" : "Search date or location"} className="w-full rounded-full border border-[#E5DFD3] bg-white py-2 pl-9 pr-4 text-sm text-[#2F352D] placeholder:text-[#898A82]" /></label>
          {collarSelectionMode || hallSelectionMode ? null : <div role="tablist" aria-label={lang === "ko" ? "미디어 필터" : "Media filters"} className="flex gap-2 overflow-x-auto pb-1">
            {([{ id: "all", label: lang === "ko" ? "전체" : "All" }, { id: "photo", label: labels.photo }, { id: "video", label: labels.video }] as const).map((filter) => <button key={filter.id} type="button" role="tab" aria-selected={mediaFilter === filter.id} onClick={() => setMediaFilter(filter.id)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium ${mediaFilter === filter.id ? "border-[#526447] bg-[#526447] text-white" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`}>{filter.label} {filter.id === "all" ? media.filter((hit) => !selectedMonth || timelineMonthKey(hit.item) === selectedMonth).length : media.filter((hit) => mediaCategory(hit) === filter.id && (!selectedMonth || timelineMonthKey(hit.item) === selectedMonth)).length}</button>)}
            <button type="button" aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs ${favoritesOnly ? "border-[#526447] bg-[#526447] text-white" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`}>{lang === "ko" ? "즐겨찾기" : "Favorites"}</button>
          </div>}
        </div> : null}
        {pendingHref ? <div className="px-4"><DraftSwitch href={pendingHref} lang={lang} onStay={onStay} /></div> : null}
        {loading ? <p className="px-4 text-sm text-[#1e4d3a]">{copy.loading}</p> : null}
        {!loading && count === 0 ? (
          <div className="px-4">
            <p className="text-sm leading-6 text-[#1e4d3a]">{category === "letter" ? (lang === "ko" ? "아직 편지가 없어요." : "No letters yet.") : copy.emptyOpen}</p>
            {recordHref && (category === "photo" || category === "video") ? (
              <Link href={recordHref} className="st-btn st-btn-forest mt-3 w-full">{copy.importLabel}</Link>
            ) : null}
          </div>
        ) : null}
        {!loading && category !== "letter" ? (
          <div className="grid gap-6">
            {months.map((monthGroup) => (
              <section key={monthGroup.key}>
                <div className="mb-2 flex items-center justify-between"><h2 className="st-headline text-base text-[#2F352D]">{folderTitle(monthGroup.key, lang)}{!selectedMonth ? ` · ${petName}` : ""}</h2><span className="font-mono text-xs text-[#77786F]">{monthGroup.days.reduce((n, d) => n + d.items.length, 0)}</span></div>
                {monthGroup.days.map((day) => (
                  <div key={day.key} className="mt-3">
                    <h3 className="text-xs text-[#77786F]">{day.key}</h3>
                    <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                      {categoryHits.filter((hit) => day.items.some((item) => item.entryId === hit.item.entryId) && (!search.trim() || `${hit.item.title ?? ""} ${hit.item.place ?? ""} ${timelineDay(hit.item)}`.toLocaleLowerCase(lang).includes(search.trim().toLocaleLowerCase(lang))) && (!favoritesOnly || hit.item.favorite)).map((hit) => (
                        <li key={hit.assetId}>
                          <Link href={collarSelectionMode && petId ? (hit.item.origin === "polaroid" ? collarPolaroidUseHref(petId, hit.item.entryId.slice("polaroid:".length), { params: routeParams, here }).href : collarUseHref(petId, { entryId: hit.item.entryId, assetId: hit.assetId }, { params: routeParams, here }).href) : withBack(memoryDetailHref(petId ?? "", hit.item.entryId))} onClick={hallSelectionMode ? (event) => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); router.replace(hallPhotoReturnHref(hit), { scroll: false }); } : undefined} replace={collarSelectionMode || hallSelectionMode} aria-label={collarSelectionMode ? `${lang === "en" ? "Select for Collar" : "목걸이에 선택"}: ${hit.item.title || `${petName} ${timelineDay(hit.item)}`}` : hit.item.title || `${petName} ${timelineDay(hit.item)}`} className={`relative block aspect-square overflow-hidden rounded-2xl border bg-[#F3EFE6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] ${collarSelectionMode ? "border-[#D8E0D0]" : "border-[#E5DFD3]"}`}>
                            <MediaThumb hit={hit} alt={hit.item.title || petName} />
                            {hit.kind === "video" ? <span className="absolute bottom-2 right-2 rounded-full bg-[#2F352D]/85 px-2 py-1 text-xs text-white">▶</span> : null}
                            {hit.item.favorite ? <span aria-label={lang === "ko" ? "즐겨찾기" : "Favorite"} className="absolute right-2 top-2 rounded-full bg-white/90 px-2 py-1 text-xs text-[#526447]">♥</span> : null}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            ))}
          </div>
        ) : null}
        {!loading && category === "letter" ? (
          <div className="grid gap-6 px-4">
            {letterMonths.map((monthGroup) => (
              <section key={monthGroup.key}>
                <h2 className="text-sm font-semibold text-[#1e4d3a]">{folderTitle(monthGroup.key, lang)}</h2>
                {monthGroup.letters.map((letter) => (
                  <article key={letter.submissionId} className="mt-3 border-t border-[#e4dcd0] pt-3">
                    <p className="text-xs text-[#1e4d3a]">{letterDay(letter.createdAt)}</p>
                    <h3 className="mt-1 text-sm font-semibold text-[#1e4d3a]">{letter.title?.trim() || labels.letter}</h3>
                    {letter.content ? <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#1e4d3a]">{letter.content}</p> : null}
                  </article>
                ))}
              </section>
            ))}
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section data-testid="memory-folders" className={`mx-auto w-full ${branch === "living" ? "max-w-md" : "max-w-[430px]"}`}>
      {branch === "living" || branch === "memorial" ? (() => {
        const grouped = groupLibraryByMonthAndDay(uniqueItems(media));
        const years = [...new Set(grouped.map((group) => group.key.slice(0, 4)))].sort((a, b) => b.localeCompare(a));
        const year = selectedYear ?? years[0] ?? String(new Date().getFullYear());
        const filtered = grouped.filter((group) => group.key.startsWith(year) && (!search.trim() || group.days.some((day) => day.items.some((item) => `${item.title ?? ""} ${item.place ?? ""} ${item.story ?? ""}`.toLocaleLowerCase(lang).includes(search.trim().toLocaleLowerCase(lang))))));
        return <>
        <header className="sticky top-0 z-10 -mx-0 mb-1 flex items-center justify-between gap-2 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-3 py-2.5 backdrop-blur">
          <div className="flex min-w-0 items-center gap-1.5"><BackFromUrlLink fallback={memoriesTimelineHref(petId, branch)} ariaLabel={copy.back} className="inline-flex size-9 shrink-0 items-center justify-center text-[#2F352D]"><BackIcon /></BackFromUrlLink><h1 className="st-headline truncate text-base text-[#2F352D]">{lang === "ko" ? "월별·연도별 추억" : "Memories by Month and Year"}</h1></div>
          <div className="shrink-0"><PetContextSelector variant="header" pets={pets} selectedPetId={petId} statusLabels={{ living: lang === "en" ? "Living with me" : "곁에 있어요", memorial: lang === "en" ? "In memory" : "추억 속에 있어요", unspecified: lang === "en" ? "Status not set" : "상태 확인 필요" }} selectedLabel={lang === "en" ? "Current pet" : "현재 아이"} manageLabel={lang === "en" ? "Manage pets" : "반려동물 관리"} manageHref={`/my/pets?pet=${encodeURIComponent(petId ?? "")}`} hrefFor={(pet) => hrefForPet(pet.petId)} onNavigate={onNavigatePet} /></div>
        </header>
      {pendingHref ? <div className="px-5"><DraftSwitch href={pendingHref} lang={lang} onStay={onStay} /></div> : null}
      <div className="mt-4 flex items-center justify-between px-5">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#E5DFD3] bg-white px-2 py-1">
          <button type="button" aria-label={lang === "ko" ? "이전 연도" : "Previous year"} onClick={() => { const i = years.indexOf(year); if (i >= 0 && i < years.length - 1) setSelectedYear(years[i + 1]); }} className="size-8 text-[#5E6058]">‹</button>
          <span className="min-w-12 text-center font-mono text-sm font-semibold tabular-nums">{year}</span>
          <button type="button" aria-label={lang === "ko" ? "다음 연도" : "Next year"} onClick={() => { const i = years.indexOf(year); if (i > 0) setSelectedYear(years[i - 1]); }} className="size-8 text-[#5E6058]">›</button>
        </div>
        <Link href={memoriesCategoryHref(petId, "photo", branch)} className={`text-xs font-semibold underline underline-offset-2 ${memorial ? "text-[#756580] decoration-[#A397AF]" : "text-[#526447] decoration-[#9BAA8D]"}`}>{lang === "ko" ? "사진·영상 전체" : "All photos & videos"}</Link>
      </div>
      <label className="relative mx-5 mt-3 block"><SearchIcon/><input type="search" value={search} onChange={(e) => setSearch(e.currentTarget.value)} placeholder={lang === "ko" ? "기억 제목이나 장소 검색" : "Search memory titles or places"} className={`w-full rounded-full border ${memorial ? "border-[#D3C9DC]" : "border-[#E5DFD3]"} bg-white py-2 pl-9 pr-4 text-sm text-[#2F352D] placeholder:text-[#898A82]`} /></label>
      {loading ? <p className="mt-5 px-4 text-sm text-[#5E6058]">{copy.loading}</p> : routeMonth ? <p className="mt-5 px-4 text-sm text-[#5E6058]">{lang === "ko" ? "사진·영상 앨범을 여는 중이에요." : "Opening the selected media album."}</p> : <div className="mt-3 grid grid-cols-3 gap-1 px-4 pb-8">{Array.from({ length: 12 }, (_, index) => { const month = String(12 - index).padStart(2, "0"); const group = filtered.find((entry) => entry.key === `${year}-${month}`); const hits = group ? media.filter((hit) => group.days.some((day) => day.items.some((item) => item.entryId === hit.item.entryId))) : []; const cover = hits.find((hit) => hit.kind === "image"); const count = group?.days.reduce((total, day) => total + day.items.length, 0) ?? 0; const label = lang === "ko" ? `${Number(month)}월` : new Intl.DateTimeFormat("en", { month: "long" }).format(new Date(Date.UTC(Number(year), Number(month) - 1, 1))); const href = `${memoriesCategoryHref(petId, "photo", branch)}&month=${year}-${month}`; return group ? <Link key={month} href={withBack(href)} className="overflow-hidden rounded-[20px] border border-[#E5DFD3] bg-white"><div className="aspect-square bg-[#F3EFE6]">{cover ? <MediaThumb hit={cover} alt={`${petName} ${label}`} /> : <div className="flex size-full items-center justify-center text-[#526447]"><WrittenIcon/></div>}</div><div className="flex items-center justify-between gap-1 px-2 py-1.5"><span className="text-xs font-semibold text-[#2F352D]">{label}</span><span className="font-mono text-[11px] tabular-nums text-[#526447]">{count}</span></div></Link> : <div key={month} className="flex aspect-square flex-col items-center justify-center rounded-[20px] border border-[#E5DFD3] bg-[#F3EFE6] text-center"><span className="text-xs font-semibold text-[#5E6058]">{label}</span><span className="mt-1 text-[10px] text-[#898A82]">{lang === "ko" ? "기록 없음" : "No memories"}</span></div>; })}</div>}
        </>;
      })() : <>
      <header className="px-4">
        <BackFromUrlLink fallback={memoriesTimelineHref(petId, branch)} ariaLabel={copy.back} className="inline-flex size-11 items-center justify-center text-[#1e4d3a]"><BackIcon /></BackFromUrlLink>
        <h1 className="st-headline mt-3 text-[1.7rem] font-semibold text-[#1e4d3a]">{lang === "ko" ? "추억" : "Memories"}</h1>{petName ? <p className="mt-1 text-sm text-[#3e6274]">{unified.subtitle(petName)}</p> : null}
      </header>
      {pendingHref ? <div className="px-4"><DraftSwitch href={pendingHref} lang={lang} onStay={onStay} /></div> : null}
      {loading ? <p className="mt-6 px-4 text-sm text-[#1e4d3a]">{copy.loading}</p> : <CategoryFolderGrid canViewCreations={canAdd} petId={petId} branch={branch} lang={lang} hits={media} letters={letters} summary={summary} className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 px-4" />}
      {petId ? (
        <div className="mt-7 grid gap-2 border-t border-[#e4dcd0] px-4 pt-5">
          <MemoryRow href={withBack(memoriesTimelineHref(petId, branch))} title={unified.timeline} body={unified.timelineBody} />
          <h2 className="mt-4 text-sm font-semibold text-[#1e4d3a]">{unified.together}</h2>
          <MemoryRow href={withBack(familyPagePath(petId))} title={unified.family} body={unified.familyBody} />
          {canAdd && canOpenMemorialSpace(lifeStatus ?? "unspecified") ? (
            <>
              <MemoryRow href={withBack(memorialSpaceHref(petId))} title={unified.hall} body={unified.hallBody} />
              <MemoryRow href={withBack(moodJournalHref(petId))} title={unified.mood} body={unified.moodBody} />
            </>
          ) : null}
        </div>
      ) : null}
      </>}
    </section>
  );
}


const UNIFIED_COPY = {
  ko: {
    subtitle: (name: string) => `${name} · 작은 순간까지 함께 간직해요.`,
    keepTitle: "오늘의 기억 남기기",
    keepBody: "사진, 영상, 또는 짧은 글",
    timeline: "추억 타임라인",
    timelineBody: "사진, 영상, 글을 날짜순으로",
    together: "함께하기",
    family: "가족과 함께",
    familyBody: "가족 공유와 함께 나누는 추억",
    hall: "추모관",
    hallBody: "원할 때만 조용히 열어요",
    mood: "마음 일기",
    moodBody: "오늘의 마음을 적어 두어요",
    timelineLead: "사진, 영상, 글을 날짜순으로 모았어요.",
    record: "추억 기록하기",
    favorites: "즐겨찾기",
    empty: "아직 기록이 없어요. 준비되면 첫 순간을 남겨 보세요.",
    emptyFavorites: "즐겨찾기한 기록이 아직 없어요.",
    saveError: "변경 내용을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.",
    video: "동영상",
  },
  en: {
    subtitle: (name: string) => `${name} · Every little moment, kept together.`,
    keepTitle: "Keep today's memory",
    keepBody: "Photo, video or a few words",
    timeline: "Memory timeline",
    timelineBody: "Photos, videos and stories in date order",
    together: "Together",
    family: "With family",
    familyBody: "Family sharing and shared memories",
    hall: "Memorial hall",
    hallBody: "Open only when you want to",
    mood: "Mood journal",
    moodBody: "Write down how today feels",
    timelineLead: "Photos, videos and stories, in date order.",
    record: "Record a memory",
    favorites: "Favorites",
    empty: "No memories yet. Keep your first moment when you are ready.",
    emptyFavorites: "No favorite memories yet.",
    saveError: "The change could not be saved. Please try again shortly.",
    video: "Video",
  },
} as const;

function MemoryRow({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <Link href={href} className="flex min-h-14 items-center justify-between gap-3 rounded-[16px] border border-[#ead6c4] bg-[#f6ebe3] px-4 py-3 text-[#1e4d3a]">
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block truncate text-xs">{body}</span>
      </span>
      <span aria-hidden="true" className="shrink-0 text-lg">›</span>
    </Link>
  );
}

type MemoryPatch = { title?: string | null; place?: string | null; happenedOn?: string | null; favorite?: boolean };

const JOURNEY_COPY = {
  ko: {
    timeline: "타임라인", monthly: "월별", media: "사진·영상", artwork: "작품", record: "기록",
    search: "기억, 날짜, 장소 검색", period: "기간", startDate: "시작일", endDate: "종료일",
    all: "전체", favorites: "즐겨찾기", photo: "사진", video: "영상", written: "글 기록", photoVideo: "사진·영상",
    empty: "아직 여정에 기록이 없어요.", emptyFilter: "선택한 조건에 맞는 기록이 없어요.",
  },
  en: {
    timeline: "Timeline", monthly: "Monthly", media: "Photos & Videos", artwork: "Artwork", record: "Record",
    search: "Search memories, dates, places", period: "Dates", startDate: "From", endDate: "To",
    all: "All", favorites: "Favorites", photo: "Photo", video: "Video", written: "Written memory", photoVideo: "Photo & video",
    empty: "There are no memories in this journey yet.", emptyFilter: "No memories match these filters.",
  },
} as const;

function journeyDate(value: string, lang: "ko" | "en") {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en", {
    year: "numeric", month: "short", day: "numeric", timeZone: "UTC",
  }).format(date);
}

function JourneySectionNav({
  lang, petId, canEdit, active, branch,
}: {
  lang: "ko" | "en";
  petId: string | null;
  canEdit: boolean;
  branch: "living" | "memorial";
  active: "timeline" | "monthly" | "media" | "artwork";
}) {
  const labels = JOURNEY_COPY[lang];
  const memorial = branch === "memorial";
  const withBack = useWithBack();
  const timelineHref = memoriesTimelineHref(petId, branch);
  const tabs = [
    { id: "timeline", label: labels.timeline, href: timelineHref },
    { id: "monthly", label: labels.monthly, href: memoriesMonthHref(petId, null, branch) },
    { id: "media", label: labels.media, href: petId ? memoriesCategoryHref(petId, "photo", branch) : timelineHref },
    { id: "artwork", label: labels.artwork, href: petId ? memoriesCategoryHref(petId, "polaroid", branch) : timelineHref },
  ] as const;
  return (
    <nav role="tablist" aria-label={lang === "ko" ? "추억 여정 보기" : memorial ? "Memorial journey views" : "Journey views"} className="mx-auto flex w-full max-w-[520px] items-center gap-1 overflow-x-auto px-4 pb-2 pt-1">
      <div className={`flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-full border p-1 ${memorial ? "border-[#D3C9DC] bg-[#EEE9F1]" : "border-[#E5DFD3] bg-[#F3EFE6]"}`}>
        {tabs.filter(tab => canEdit || tab.id !== "artwork").map((tab) => <Link key={tab.id} role="tab" aria-selected={active === tab.id} href={tab.href} className={`shrink-0 rounded-full px-3 py-2 text-xs font-medium ${active === tab.id ? memorial ? "bg-[#756580] text-white" : "bg-[#526447] text-white" : memorial ? "text-[#372B46] hover:bg-white/70" : "text-[#5E6058] hover:text-[#2F352D]"}`}>{tab.label}</Link>)}
      </div>
      {canEdit && petId ? <Link href={withBack(memoryRecordHref(petId))} className={`inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-white ${memorial ? "bg-[#756580]" : "bg-[#526447]"}`}><span aria-hidden="true">＋</span>{labels.record}</Link> : null}
    </nav>
  );
}

function JourneyTimeline({
  theme, lang, copy, items, media, petId, petName, loading, canEdit, favoritesOnly, onFavoritesOnly,
  saveError, onPatch, onRemove, pendingHref, onStay,
}: {
  theme: "living" | "memorial";
  lang: "ko" | "en";
  copy: PetFirstCopy;
  items: MemoryLibraryItem[];
  media: MediaHit[];
  petId: string | null;
  petName: string;
  loading: boolean;
  canEdit: boolean;
  favoritesOnly: boolean;
  onFavoritesOnly: (value: boolean) => void;
  saveError: boolean;
  onPatch: (item: MemoryLibraryItem, patch: MemoryPatch) => void;
  onRemove: (item: MemoryLibraryItem) => void;
  pendingHref: string | null;
  onStay: () => void;
}) {
  const labels = JOURNEY_COPY[lang];
  const memorial = theme === "memorial";
  const accentText = memorial ? "text-[#756580]" : "text-[#526447]";
  const selectedFilter = memorial ? "border-[#756580] bg-[#756580] text-white" : "border-[#526447] bg-[#E8EDDF] text-[#2F352D]";
  const inactiveFilter = memorial ? "border-[#D3C9DC] bg-white text-[#5E6058]" : "border-[#E5DFD3] bg-white text-[#5E6058]";
  const primaryText = memorial ? "text-[#372B46]" : "text-[#2F352D]";
  const focusColor = memorial ? "focus:border-[#756580] focus:ring-[#756580]/15" : "focus:border-[#526447] focus:ring-[#526447]/15";
  const withBack = useWithBack();
  const [query, setQuery] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [periodOpen, setPeriodOpen] = useState(false);
  const [yearFilter, setYearFilter] = useState<string | null>(null);
  const [monthFilter, setMonthFilter] = useState<string | null>(null);
  const records = items.filter((item) => item.origin !== "polaroid" && !isMoodJournalItem(item));
  const years = [...new Set(records.map((item) => timelineMonthKey(item).slice(0, 4)))].sort((a, b) => b.localeCompare(a));
  const months = [...new Set(records.map((item) => timelineMonthKey(item)).filter((key) => !yearFilter || key.startsWith(yearFilter)))].sort((a, b) => b.localeCompare(a));
  const queryText = query.trim().toLocaleLowerCase(lang);
  const filtered = records.filter((item) => {
    const day = timelineDay(item);
    const searchable = [item.title, item.story, item.place, day].filter(Boolean).join(" ").toLocaleLowerCase(lang);
    return (!favoritesOnly || item.favorite)
      && (!queryText || searchable.includes(queryText))
      && (!startDate || day >= startDate)
      && (!endDate || day <= endDate)
      && (!yearFilter || day.startsWith(yearFilter))
      && (!monthFilter || timelineMonthKey(item) === monthFilter);
  });
  const grouped = groupLibraryByMonthAndDay(filtered);

  return (
    <section data-testid={memorial ? "memorial-journey-content" : "living-journey"} className="mx-auto grid w-full max-w-[520px] gap-4 px-4 pb-4">
      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{labels.search}</span>
          <SearchIcon />
          <input type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder={labels.search} className={`min-h-11 w-full rounded-full border ${memorial ? "border-[#D3C9DC]" : "border-[#E5DFD3]"} bg-white pl-10 pr-3 text-sm ${primaryText} placeholder:text-[#77786F] focus:outline-none focus:ring-2 ${focusColor}`} />
        </label>
        <button type="button" aria-expanded={periodOpen} onClick={() => setPeriodOpen((value) => !value)} className={`min-h-11 shrink-0 rounded-full border ${memorial ? "border-[#D3C9DC]" : "border-[#E5DFD3]"} bg-white px-3 text-xs font-medium text-[#5E6058]`}>{labels.period}</button>
      </div>
      {periodOpen ? <div className={`grid grid-cols-2 gap-2 rounded-xl border ${memorial ? "border-[#D3C9DC]" : "border-[#E5DFD3]"} bg-white p-3`}>
        <label className="grid gap-1 text-[11px] text-[#5E6058]">{labels.startDate}<input aria-label={labels.startDate} type="date" value={startDate} onChange={(event) => setStartDate(event.currentTarget.value)} className={`min-h-10 rounded-lg border ${memorial ? "border-[#D3C9DC]" : "border-[#CFC7B8]"} bg-white px-2 text-sm ${primaryText}`} /></label>
        <label className="grid gap-1 text-[11px] text-[#5E6058]">{labels.endDate}<input aria-label={labels.endDate} type="date" value={endDate} onChange={(event) => setEndDate(event.currentTarget.value)} className={`min-h-10 rounded-lg border ${memorial ? "border-[#D3C9DC]" : "border-[#CFC7B8]"} bg-white px-2 text-sm ${primaryText}`} /></label>
      </div> : null}

      <div className="flex gap-2 overflow-x-auto pb-1" aria-label={lang === "ko" ? "여정 필터" : "Journey filters"}>
        <button type="button" aria-pressed={!yearFilter && !monthFilter} onClick={() => { setYearFilter(null); setMonthFilter(null); }} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-medium ${!yearFilter && !monthFilter ? selectedFilter : inactiveFilter}`}>{labels.all} {records.length}</button>
        {years.map((year) => <button key={year} type="button" aria-pressed={yearFilter === year} onClick={() => { setYearFilter(yearFilter === year ? null : year); setMonthFilter(null); }} className={`shrink-0 rounded-full border px-3 py-2 text-xs tabular-nums ${yearFilter === year ? selectedFilter : inactiveFilter}`}>{year}</button>)}
        {months.map((month) => <button key={month} type="button" aria-pressed={monthFilter === month} onClick={() => setMonthFilter(monthFilter === month ? null : month)} className={`shrink-0 rounded-full border px-3 py-2 text-xs tabular-nums ${monthFilter === month ? selectedFilter : inactiveFilter}`}>{month}</button>)}
        <button type="button" aria-pressed={favoritesOnly} onClick={() => onFavoritesOnly(!favoritesOnly)} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-medium ${favoritesOnly ? selectedFilter : inactiveFilter}`}>{labels.favorites}</button>
      </div>

      {pendingHref ? <DraftSwitch href={pendingHref} lang={lang} onStay={onStay} /> : null}
      {saveError ? <p role="alert" className="text-sm text-[#8a4b32]">{UNIFIED_COPY[lang].saveError}</p> : null}
      {loading ? <p className="py-3 text-sm text-[#5E6058]">{FOLDER_COPY[lang].loading}</p> : null}
      {!loading && !filtered.length ? <p data-testid="memories-empty" className="rounded-xl border border-dashed border-[#CFC7B8] bg-white/70 px-4 py-5 text-sm leading-6 text-[#5E6058]">{records.length ? labels.emptyFilter : labels.empty}</p> : null}
      {!loading ? <div className="grid gap-4">
        {grouped.map((monthGroup) => <section key={monthGroup.key}>
          <h2 className={`mb-2 px-1 text-sm font-semibold ${memorial ? "text-[#756580]" : "text-[#5E6058]"}`}>{folderTitle(monthGroup.key, lang)}</h2>
          <ul className="grid gap-2.5">{monthGroup.days.flatMap((day) => day.items).map((item) => {
            const hits = media.filter((hit) => hit.item.entryId === item.entryId);
            const firstHit = hits[0];
            const containsPhoto = hits.some((hit) => hit.kind === "image");
            const containsVideo = hits.some((hit) => hit.kind === "video");
            const recordType = containsPhoto && containsVideo ? labels.photoVideo : containsVideo ? labels.video : containsPhoto ? labels.photo : labels.written;
            const content = <>
              {firstHit ? <span className={`relative size-[76px] shrink-0 overflow-hidden rounded-lg ${memorial ? "bg-[#EEE9F1]" : "bg-[#F3EFE6]"}`}><MediaThumb hit={firstHit} alt={item.title || petName} label={labels.video} /></span> : <span className={`flex size-[76px] shrink-0 items-center justify-center rounded-lg ${memorial ? "bg-[#EEE9F1] text-[#756580]" : "bg-[#F3EFE6] text-[#526447]"}`}><WrittenIcon /></span>}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className={`truncate text-sm font-semibold ${primaryText}`}>{item.title?.trim() || (lang === "ko" ? "제목 없는 기록" : "Untitled memory")}</p>
                  {item.favorite ? <span aria-label={labels.favorites} className="shrink-0 text-sm text-[#B88B55]">♥</span> : null}
                </div>
                {item.story ? <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-xs leading-5 text-[#5E6058]">{item.story}</p> : null}
                {item.place ? <p className="mt-0.5 truncate text-[11px] text-[#77786F]">{item.place}</p> : null}
                <p className="mt-1.5 text-[11px] text-[#77786F]">{journeyDate(timelineDay(item), lang)} · {recordType}</p>
              </div>
            </>;
            return <li key={`${item.origin}-${item.entryId}`} className={`rounded-xl border ${memorial ? "border-[#D3C9DC]" : "border-[#E5DFD3]"} bg-white p-3`}>
              {petId ? <Link href={withBack(memoryDetailHref(petId, item.entryId))} className={`flex gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 ${memorial ? "focus-visible:outline-[#756580]" : "focus-visible:outline-[#526447]"}`}>{content}</Link> : <div className="flex gap-3">{content}</div>}
              {canEdit && item.deletable ? <div className="mt-2 flex gap-3 pl-[88px]">
                <button type="button" aria-pressed={item.favorite} onClick={() => onPatch(item, { favorite: !item.favorite })} className={`text-[11px] font-medium ${accentText}`}>{item.favorite ? copy.favoriteRemove : copy.favoriteAdd}</button>
                <button type="button" onClick={() => onRemove(item)} className="text-[11px] text-[#77786F]">{copy.delete}</button>
              </div> : null}
            </li>;
          })}</ul>
        </section>)}
      </div> : null}
    </section>
  );
}

/**
 * The memory timeline: photos, videos and written stories from the same memory
 * records, newest first. Polaroids stay in Polaroids and AI Letters in Letters.
 * Photos and videos use the gallery's small copies and open the same viewer.
 */
function MemoryTimeline({
  lang,
  copy,
  items,
  media,
  petId,
  petName,
  lifeStatus,
  branch,
  loading,
  canEdit,
  favoritesOnly,
  onFavoritesOnly,
  saveError,
  onOpen,
  onPatch,
  onRemove,
  pendingHref,
  onStay,
}: {
  lang: "ko" | "en";
  copy: PetFirstCopy;
  items: MemoryLibraryItem[];
  media: MediaHit[];
  petId: string | null;
  petName: string;
  lifeStatus: LifeStatus | null;
  branch: "living" | "memorial";
  loading: boolean;
  canEdit: boolean;
  favoritesOnly: boolean;
  onFavoritesOnly: (value: boolean) => void;
  saveError: boolean;
  onOpen: (hit: MediaHit) => void;
  onPatch: (item: MemoryLibraryItem, patch: MemoryPatch) => void;
  onRemove: (item: MemoryLibraryItem) => void;
  pendingHref: string | null;
  onStay: () => void;
}) {
  const unified = UNIFIED_COPY[lang];
  const withBack = useWithBack();
  const [showMonthly, setShowMonthly] = useState(false);
  const records = items.filter((item) => item.origin !== "polaroid" && !isMoodJournalItem(item));
  const shown = favoritesOnly ? records.filter((item) => item.favorite) : records;
  const months = groupLibraryByMonthAndDay(shown);
  const today = seoulToday();
  const monthKey = today.slice(0, 7);
  const monthEntries = records.filter((item) => timelineMonthKey(item) === monthKey);
  const lastYear = records.filter((item) => isSameDayLastYear(item, today));
  const letterHref = petId && lifeStatus ? withBack(letterHrefForPet(lifeStatus, petId)) : null;

  const entry = (item: MemoryLibraryItem, keyPrefix = "") => (
    <TimelineEntry
      key={`${keyPrefix}${item.origin}-${item.entryId}`}
      item={item}
      copy={copy}
      lang={lang}
      petName={petName}
      hits={media.filter((hit) => hit.item.entryId === item.entryId)}
      canEdit={canEdit && item.deletable}
      letterHref={canEdit ? letterHref : null}
      onOpen={onOpen}
      onPatch={(patch) => onPatch(item, patch)}
      onRemove={() => onRemove(item)}
    />
  );

  return (
    <section data-testid="memory-timeline" className="mx-auto grid w-full max-w-[430px] gap-4">
      <div className="flex items-start gap-3 px-4">
        <BackFromUrlLink fallback={memoriesMonthHref(petId, null, branch)} ariaLabel={FOLDER_COPY[lang].back} className="inline-flex size-11 shrink-0 items-center justify-center text-[#1e4d3a]">
          <BackIcon />
        </BackFromUrlLink>
        <div className="min-w-0 pt-0.5">
          <h1 className="text-[1.55rem] font-semibold leading-tight text-[#1e4d3a]">{unified.timeline}</h1>
          <p className="mt-2 text-sm text-[#1e4d3a]">{unified.timelineLead}</p>
        </div>
      </div>
      {pendingHref ? <div className="px-4"><DraftSwitch href={pendingHref} lang={lang} onStay={onStay} /></div> : null}
      <div className="flex flex-wrap gap-2 px-4">
        {canEdit && petId ? <Link href={withBack(memoryRecordHref(petId))} className="st-btn st-btn-forest min-h-11">＋ {unified.record}</Link> : null}
        {!loading && records.length ? (
          <button type="button" aria-pressed={favoritesOnly} onClick={() => onFavoritesOnly(!favoritesOnly)} className={`st-btn min-h-11 ${favoritesOnly ? "st-btn-sage" : "st-btn-quiet"}`}>
            {unified.favorites}
          </button>
        ) : null}
      </div>
      {saveError ? <p role="alert" className="px-4 text-sm text-[#8a4b32]">{unified.saveError}</p> : null}
      {loading ? <p className="px-4 text-sm text-[#1e4d3a]">{FOLDER_COPY[lang].loading}</p> : null}
      {!loading && !shown.length ? (
        <p data-testid="memories-empty" className="px-4 text-sm leading-6 text-[#1e4d3a]">{favoritesOnly && records.length ? unified.emptyFavorites : unified.empty}</p>
      ) : null}

      {!loading && records.length && !favoritesOnly ? (
        <section aria-labelledby="timeline-month" className="px-4">
          <h2 id="timeline-month" className="text-sm font-semibold text-[#1e4d3a]">{copy.thisMonth}</h2>
          <p className="mt-1 text-xs text-[#1e4d3a]">{fill(copy.monthlyCount, { COUNT: monthEntries.length })}</p>
          {monthEntries.length >= MONTHLY_CARD_MIN_ENTRIES ? (
            <>
              <button type="button" aria-expanded={showMonthly} onClick={() => setShowMonthly((open) => !open)} className="st-btn st-btn-quiet mt-2 min-h-11">
                {showMonthly ? copy.monthlyHide : copy.monthlyCreate}
              </button>
              {showMonthly ? <MonthlyCard copy={copy} petName={petName} monthKey={monthKey} lang={lang} entries={monthEntries} /> : null}
            </>
          ) : null}
        </section>
      ) : null}

      {!loading && lastYear.length && !favoritesOnly ? (
        <section aria-labelledby="timeline-last-year" className="px-4">
          <h2 id="timeline-last-year" className="text-sm font-semibold text-[#1e4d3a]">{copy.lastYear}</h2>
          <ul className="mt-1">{lastYear.map((item) => entry(item, "ly-"))}</ul>
        </section>
      ) : null}

      {!loading ? (
        <div className="grid gap-6 px-4">
          {months.map((monthGroup) => (
            <section key={monthGroup.key}>
              <h2 className="text-sm font-semibold text-[#1e4d3a]">{folderTitle(monthGroup.key, lang)}</h2>
              {monthGroup.days.map((day) => (
                <ul key={day.key} className="mt-1">
                  {day.items.map((item) => entry(item))}
                </ul>
              ))}
            </section>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function TimelineEntry({
  item,
  copy,
  lang,
  petName,
  hits,
  canEdit,
  letterHref,
  onOpen,
  onPatch,
  onRemove,
}: {
  item: MemoryLibraryItem;
  copy: PetFirstCopy;
  lang: "ko" | "en";
  petName: string;
  hits: MediaHit[];
  canEdit: boolean;
  letterHref: string | null;
  onOpen: (hit: MediaHit) => void;
  onPatch: (patch: MemoryPatch) => void;
  onRemove: () => void;
}) {
  const story = !hits.length;
  return (
    <li className="mt-3 border-t border-[#e4dcd0] pt-3 text-[#1e4d3a]">
      <p className="text-xs">
        {describeMemoryDate(item.happenedOn) === "owner-entered" ? copy.chosenOn : copy.savedOn} {timelineDay(item)}
        {item.place ? ` · ${item.place}` : ""}
      </p>
      {hits.length ? (
        <ul className="mt-2 grid grid-cols-3 gap-1">
          {hits.map((hit) => (
            <li key={hit.assetId}>
              <button type="button" aria-haspopup="dialog" data-asset-id={hit.assetId} onClick={() => onOpen(hit)} className="relative block w-full overflow-hidden bg-[#f4f0e8] focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55603a]">
                <MediaThumb hit={hit} alt={item.title || petName} label={UNIFIED_COPY[lang].video} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {item.title ? <p className="st-pen mt-2 text-lg leading-snug">{item.title}</p> : null}
      {item.story ? <p className="mt-1 whitespace-pre-wrap text-sm leading-6">{item.story}</p> : null}
      {item.origin === "legacy" ? <p className="mt-2 text-xs">{copy.legacyNote}</p> : null}
      {canEdit || (story && letterHref) ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {story && letterHref ? <Link href={letterHref} className="st-btn st-btn-quiet min-h-11 px-3 text-xs">{copy.makeLetter}</Link> : null}
          {canEdit ? (
            <button type="button" aria-pressed={item.favorite} onClick={() => onPatch({ favorite: !item.favorite })} className="st-btn st-btn-quiet min-h-11 px-3 text-xs">
              {item.favorite ? copy.favoriteRemove : copy.favoriteAdd}
            </button>
          ) : null}
        </div>
      ) : null}
      {canEdit ? (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-2 text-sm">{copy.editMemory}</summary>
          <form
            className="mt-2 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              onPatch({
                title: String(data.get("title") ?? "") || null,
                place: String(data.get("place") ?? "") || null,
                happenedOn: String(data.get("happenedOn") ?? "") || null,
              });
            }}
          >
            <input name="title" defaultValue={item.title ?? ""} maxLength={80} placeholder={copy.captionPlaceholder} aria-label={copy.captionLabel} className="st-field" />
            <input name="place" defaultValue={item.place ?? ""} maxLength={80} placeholder={copy.placePlaceholder} aria-label={copy.placeLabel} className="st-field" />
            <input name="happenedOn" type="date" defaultValue={item.happenedOn ?? ""} aria-label={copy.dateLabel} className="st-field" />
            <button type="submit" className="st-btn st-btn-sage">{copy.saveEdit}</button>
          </form>
          <button type="button" onClick={onRemove} className="mt-2 inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline">
            {copy.delete}
          </button>
        </details>
      ) : null}
    </li>
  );
}

function DraftSwitch({ href, lang, onStay }: { href: string; lang: string; onStay: () => void }) {
  const ko = lang !== "en";
  return (
    <div role="group" className="mt-4 grid gap-2 rounded-2xl border border-[#d9c2b0] bg-[#f6ebe3] px-4 py-3">
      <p className="text-sm leading-6 text-[#1e4d3a]">{ko ? "작성 중인 사진이나 영상이 있어요." : "A photo or video is still being added."}</p>
      <button type="button" onClick={onStay} className="st-btn w-full border border-[#55603a] bg-[#f6ebe3] text-[#1e4d3a]">{ko ? "계속 작성" : "Keep writing"}</button>
      <Link href={href} className="st-btn st-btn-forest w-full">{ko ? "작성 내용 버리고 전환" : "Discard and switch"}</Link>
    </div>
  );
}

function formHasDraft(form: HTMLFormElement) {
  const fileChosen = [...form.querySelectorAll<HTMLInputElement>("input[type='file']")].some((input) => (input.files?.length ?? 0) > 0);
  const date = form.querySelector<HTMLInputElement>("input[type='date']")?.value ?? "";
  return fileChosen || date.length > 0;
}

function formsHaveDraft(form: HTMLFormElement) {
  const root = form.closest("[data-import-forms]") ?? form.parentElement;
  const forms = root?.querySelectorAll("form");
  return [...(forms ?? [form])].some((item) => formHasDraft(item));
}

function uniqueItems(hits: MediaHit[]) {
  return hits.map((hit) => hit.item).filter((item, index, list) => list.findIndex((other) => other.entryId === item.entryId) === index);
}

function groupLetters(letters: JourneyLetter[]) {
  const dated = [...letters].sort((left, right) => letterDay(right.createdAt).localeCompare(letterDay(left.createdAt)) || right.createdAt.localeCompare(left.createdAt));
  const months: { key: string; letters: JourneyLetter[] }[] = [];
  for (const letter of dated) {
    const key = letterDay(letter.createdAt).slice(0, 7);
    const last = months[months.length - 1];
    if (!last || last.key !== key) months.push({ key, letters: [letter] });
    else last.letters.push(letter);
  }
  return months;
}

function MediaThumb({ hit, alt, label = "동영상" }: { hit: MediaHit; alt: string; label?: string }) {
  if (hit.kind === "video") {
    return (
      <>
        {hit.posterUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={hit.posterUrl} alt={alt} loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
        ) : (
          <VideoTile url={hit.url} />
        )}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#10281f]/55 px-1.5 py-1 text-[10px] font-semibold text-[#f6ebe3]">{label}</span>
      </>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={hit.thumbUrl ?? hit.url} alt={alt} loading="lazy" decoding="async" className={hit.item.origin === "polaroid" ? "aspect-square w-full bg-[#f6ebe3] object-contain" : "aspect-square w-full object-cover"} />
  );
}

function ViewerFavoriteIcon({ active }: { active: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.8 8.7c0 5.2-8.8 10.2-8.8 10.2S3.2 13.9 3.2 8.7a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z" />
    </svg>
  );
}

function SearchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#77786F]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4.2 4.2"/></svg>;
}

function WrittenIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 4.5h9l3 3v12H6z"/><path d="M14.5 4.5v3.8H18M9 12h6M9 15h6"/></svg>;
}

function ViewerDeleteIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M10 11v6m4-6v6M6.5 7l.8 13h9.4l.8-13M9 7V4h6v3" />
    </svg>
  );
}

function ViewerActionIcon({ kind }: { kind: "polaroid" | "letter" | "beam" | "collar" }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[22px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
      {kind === "polaroid" ? (
        <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 16h18" /><circle cx="8" cy="8" r="1.4" /><path d="m5 14 5-4 3 3 3-4 3 5" /></>
      ) : kind === "letter" ? (
        <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>
      ) : kind === "beam" ? (
        <><path d="m12 2 1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2Z" /><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" /></>
      ) : (
        <><circle cx="12" cy="12" r="6" /><path d="M9 6V2h6v4M9 18v4h6v-4M10 12h4" /></>
      )}
    </svg>
  );
}

/**
 * For a video saved without a still frame: the tile reads nothing until it is near the
 * screen, then shows the video's first frame as before.
 */
function VideoTile({ url }: { url: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || near) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setNear(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: "300px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return (
    <video
      ref={ref}
      src={near ? url : undefined}
      muted
      playsInline
      preload={near ? "metadata" : "none"}
      className="aspect-square w-full object-cover"
    />
  );
}

function videoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(duration)) reject(new Error("duration"));
      else resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("duration"));
    };
    video.src = url;
  });
}

function folderTitle(key: string, lang: "ko" | "en") {
  const [year, month] = key.split("-");
  if (!year || !month) return key;
  if (lang === "ko") return `${year}년 ${Number(month)}월`;
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(Number(year), Number(month) - 1, 1)));
}

function BackIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 5 8 12l7 7" />
    </svg>
  );
}
