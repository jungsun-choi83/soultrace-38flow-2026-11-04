"use client";

import { useLocale } from "@/components/locale-provider";
import { StoryBackArrow } from "@/components/storybook/story-back";
import { StoryState } from "@/components/storybook/story-state";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { safeBackPath } from "@/lib/back-link";
import { petHomeHref } from "@/lib/entry-branch";
import { MEMORIAL_HALL_BACKGROUNDS, type MemorialHallBackground } from "@/lib/memorial-hall";
import { memoriesCategoryHref } from "@/lib/memory-library";
import { GUEST_PREVIEW_PET_ID, petFirstCopy, type LifeStatus } from "@/lib/pet-first-archive";
import type { PetProfile } from "@/lib/pet-first-archive-data";
import { storyHomeHref, storyTabProps } from "@/lib/story-tabs";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type PhotoSource = "pet_first" | "legacy_photo";
type PhotoSelection = { source: PhotoSource; entryId: string };
type HallPhoto = { source: PhotoSource; entryId: string; title: string | null; happenedOn: string | null; createdAt: string; contentType: string; url: string };
type HallSelection = { photo: PhotoSelection | null; tribute: string };
type HallResponse = {
  photos?: HallPhoto[];
  saved?: boolean;
  supportsPersonalTribute?: boolean;
  selection?: { photoSource: PhotoSource | null; photoEntryId: string | null; personalTribute: string | null } | null;
};

const EMPTY_SELECTION: HallSelection = { photo: null, tribute: "" };
const draftStorageKey = (petId: string) => `soultrace:memorial-hall:draft:${petId}`;
const lastBackgroundKey = (petId: string) => `soultrace:memorial-hall:last-background:${petId}`;

export function MemorialSpace({ profile, initialDraft, initialBackground }: {
  profile: PetProfile;
  portraitUrl?: string | null;
  initialDraft?: { photo: PhotoSelection | null };
  initialBackground?: MemorialHallBackground;
}) {
  const { lang } = useLocale();
  const ko = lang === "ko";
  const router = useRouter();
  const routeParams = useSearchParams();
  const petId = profile.petId;
  const [photoOptions, setPhotoOptions] = useState<HallPhoto[]>([]);
  const [selection, setSelection] = useState<HallSelection>(EMPTY_SELECTION);
  const [draft, setDraft] = useState<HallSelection>(EMPTY_SELECTION);
  const [background, setBackground] = useState<MemorialHallBackground | null>(null);
  const [cardVisible, setCardVisible] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);
  const [supportsPersonalTribute, setSupportsPersonalTribute] = useState(true);
  const [loading, setLoading] = useState(petId !== GUEST_PREVIEW_PET_ID);
  const [loadError, setLoadError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [returningDraft, setReturningDraft] = useState(Boolean(initialDraft));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const backgroundPetRef = useRef<string | null>(null);

  const text = ko ? {
    title: "우리 아이 추모관", private: "나만 보기", datesEmpty: "날짜 정보 없음", decorate: "추모관 꾸미기", edit: "추모관 편집",
    photo: "사진", choosePhoto: "사진 한 장 선택", noPhotos: "선택할 저장 사진이 없습니다.", viewAll: "사진 전체 보기", tribute: "나의 추모 글",
    tributePlaceholder: "아이에게 전하고 싶은 마음을 적어 주세요.", archiveFailed: "추억을 불러오지 못했어요. 다시 시도해 주세요.",
    save: "저장", cancel: "취소", loadError: "추억을 불러오지 못했어요.", saveError: "추모관을 저장하지 못했어요. 데이터베이스 설정을 확인한 뒤 다시 시도해 주세요.",
    migration: "추모 글 저장 기능을 사용할 수 없어요. 필요한 데이터베이스 업데이트가 적용되지 않았습니다.", photoAlt: "선택한 추억 사진", loading: "추억을 불러오는 중이에요.",
  } : {
    title: "Our Pet’s Memorial Hall", private: "Only me", datesEmpty: "Dates unavailable", decorate: "Decorate Memorial Hall", edit: "Edit Memorial Hall",
    photo: "Photo", choosePhoto: "Choose one photo", noPhotos: "There are no saved photos to choose from.", viewAll: "View All Photos", tribute: "Personal tribute",
    tributePlaceholder: "Write a few words you want to keep close.", archiveFailed: "Memories could not be loaded. Try again.",
    save: "Save", cancel: "Cancel", loadError: "Memories could not be loaded.", saveError: "Your memorial could not be saved. Check the database setup and try again.",
    migration: "Personal tribute saving is unavailable until the required database update is applied.", photoAlt: "Selected memory photo", loading: "Loading memories…",
  };

  useEffect(() => {
    if (petId === GUEST_PREVIEW_PET_ID) return;
    if (backgroundPetRef.current === petId) return;
    backgroundPetRef.current = petId;
    const key = lastBackgroundKey(petId);
    let chosen: MemorialHallBackground;
    if (initialDraft && initialBackground) {
      chosen = initialBackground;
    } else {
      let previous: string | null = null;
      try { previous = window.localStorage.getItem(key); } catch { previous = null; }
      const choices = MEMORIAL_HALL_BACKGROUNDS.filter((item) => item !== previous);
      chosen = choices[Math.floor(Math.random() * choices.length)] ?? MEMORIAL_HALL_BACKGROUNDS[0];
    }
    setBackground(chosen);
  }, [initialBackground, initialDraft, petId]);

  useEffect(() => {
    if (!hasSaved || !background || petId === GUEST_PREVIEW_PET_ID) return;
    try { window.localStorage.setItem(lastBackgroundKey(petId), background); } catch { /* Rotation still works for this visit. */ }
  }, [background, hasSaved, petId]);

  useEffect(() => {
    if (petId === GUEST_PREVIEW_PET_ID) return;
    const controller = new AbortController();
    void fetch(`/api/my/pets/${encodeURIComponent(petId)}/memorial-hall`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("memorial_hall_load_failed");
        return await response.json() as HallResponse;
      }).then((body) => {
        if (controller.signal.aborted) return;
        setPhotoOptions(body.photos ?? []);
        setSupportsPersonalTribute(body.supportsPersonalTribute !== false);
        const saved: HallSelection = {
          photo: body.selection?.photoSource && body.selection.photoEntryId
            ? { source: body.selection.photoSource, entryId: body.selection.photoEntryId }
            : null,
          tribute: body.selection?.personalTribute ?? profile.familyStories?.trim() ?? "",
        };
        setSelection(saved);
        setHasSaved(Boolean(body.saved));
        let pendingDraft: Partial<HallSelection> | null = null;
        if (initialDraft) {
          try {
            const raw = window.sessionStorage.getItem(draftStorageKey(petId));
            pendingDraft = raw ? JSON.parse(raw) as Partial<HallSelection> : null;
          } catch { pendingDraft = null; }
          setDraft({
            photo: initialDraft.photo ?? pendingDraft?.photo ?? saved.photo,
            tribute: typeof pendingDraft?.tribute === "string" ? pendingDraft.tribute : saved.tribute,
          });
          setEditing(true);
          setReturningDraft(true);
        } else {
          setDraft(saved);
        }
        if (body.saved) {
          setCardVisible(false);
          requestAnimationFrame(() => setCardVisible(true));
        }
      }).catch(() => { if (!controller.signal.aborted) setLoadError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [initialDraft, petId, profile.familyStories]);

  const selectedPhoto = photoOptions.find((item) => item.source === selection.photo?.source && item.entryId === selection.photo.entryId) ?? null;
  const dates = [
    profile.birthday ? { label: ko ? "생일" : "Birthday", value: formatDate(profile.birthday, lang) } : null,
    profile.adoptedOn ? { label: ko ? "함께한 날" : "Together since", value: formatDate(profile.adoptedOn, lang) } : null,
  ].filter((item): item is { label: string; value: string } => item !== null);

  function startEditing() {
    setDraft(selection.photo || selection.tribute ? selection : { ...EMPTY_SELECTION, tribute: profile.familyStories?.trim() ?? "" });
    setSaveError(false);
    setEditing(true);
  }

  function clearReturnDraftUrl() {
    window.sessionStorage.removeItem(draftStorageKey(petId));
    const params = new URLSearchParams({ pet: petId });
    const back = safeBackPath(routeParams.get("back"));
    if (back) params.set("back", back);
    router.replace(`/memorial-space?${params.toString()}`, { scroll: false });
  }

  function cancelEditing() {
    setDraft(selection);
    setSaveError(false);
    setEditing(false);
    if (returningDraft) clearReturnDraftUrl();
    setReturningDraft(false);
  }

  function hallDraftHref(photo: PhotoSelection | null) {
    const params = new URLSearchParams({ pet: petId, hallDraft: "1" });
    if (photo) {
      params.set("hallPhotoSource", photo.source);
      params.set("hallPhotoEntryId", photo.entryId);
    }
    if (background) params.set("hallBackground", background);
    const back = safeBackPath(routeParams.get("back"));
    if (back) params.set("back", back);
    return `/memorial-space?${params.toString()}`;
  }

  function archiveSelectionHref() {
    const query = new URLSearchParams(memoriesCategoryHref(petId, "photo", "memorial").split("?")[1] ?? "");
    query.set("select", "memorial-hall");
    query.set("back", hallDraftHref(draft.photo));
    return `/memories?${query.toString()}`;
  }

  async function saveSelection() {
    if (saving || loading || loadError || !background || !draft.photo || !draft.tribute.trim() || !supportsPersonalTribute || petId === GUEST_PREVIEW_PET_ID) return;
    setSaving(true);
    setSaveError(false);
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/memorial-hall`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photo: draft.photo, personalTribute: draft.tribute }),
      });
      if (!response.ok) throw new Error("memorial_hall_save_failed");
      setCardVisible(false);
      setSelection({ photo: draft.photo, tribute: draft.tribute.trim() });
      setHasSaved(true);
      setEditing(false);
      requestAnimationFrame(() => setCardVisible(true));
      if (returningDraft) clearReturnDraftUrl();
      else window.sessionStorage.removeItem(draftStorageKey(petId));
      setReturningDraft(false);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  const tributeText = selection.tribute || profile.familyStories?.trim() || "";
  const cardBackground = hasSaved && background ? {
    backgroundImage: `linear-gradient(180deg, rgba(255,252,247,.12), rgba(255,252,247,.02) 42%, rgba(255,252,247,.12)), url("${background}")`,
  } : undefined;

  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] text-[#2F352D] ${ko ? "break-keep" : ""}`}>
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2"><StoryBackArrow fallback={storyHomeHref(petId, true, "memorial")} label={ko ? "뒤로" : "Back"} /><h1 className="st-headline truncate text-lg text-[#2F352D]">{editing ? text.edit : text.title}</h1></div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#D3C9DC] bg-[#EEE9F1] px-2.5 py-1 text-[11px] font-medium text-[#372B46]"><LockIcon />{text.private}</span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-5 pb-24 pt-4">
        {!editing ? <section
          style={cardBackground}
          className={`rounded-2xl border border-[#D3C9DC] bg-[#EEE9F1] bg-cover bg-center px-5 py-10 shadow-sm ${hasSaved ? `transition-opacity duration-700 ease-out ${cardVisible ? "opacity-100" : "opacity-0"}` : ""}`}
        >
          {hasSaved ? <>
            {!editing ? <div className="mb-2 flex justify-end"><button type="button" onClick={startEditing} aria-label={text.edit} className="grid size-8 shrink-0 place-items-center rounded-full border border-[#D3C9DC]/70 bg-white/65 text-[#5E5169] transition hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#756580]"><PencilIcon /></button></div> : null}
            <div className="flex flex-col items-center gap-5 px-1 text-center">
              {selectedPhoto ? <div className="w-fit max-w-full rounded-lg border-4 border-white bg-white p-1 shadow-[0_12px_30px_rgba(48,38,45,.25)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={selectedPhoto.url} alt={text.photoAlt} className="h-auto max-h-[340px] w-auto max-w-full rounded object-contain" />
              </div> : null}
              <div className="w-full">
                <h2 className="st-headline text-4xl leading-tight text-[#372B46] [text-shadow:0_1px_12px_rgba(255,252,247,.9)]">{profile.petName}</h2>
                {dates.length ? <div className="mt-3 grid justify-items-center gap-1 text-sm tabular-nums text-[#4E4C50] [text-shadow:0_1px_8px_rgba(255,252,247,.95)]">{dates.map((date) => <span key={date.label} className="block"><span className="font-medium">{date.label}:</span> {date.value}</span>)}</div> : <p className="mt-3 text-sm text-[#5E6058] [text-shadow:0_1px_8px_rgba(255,252,247,.95)]">{text.datesEmpty}</p>}
              </div>
              {tributeText ? <p className="w-full whitespace-pre-wrap break-words px-2 pt-1 font-serif text-lg italic leading-8 text-[#372B46] [overflow-wrap:anywhere] [text-shadow:0_1px_10px_rgba(255,252,247,.95)] sm:text-xl sm:leading-9">{tributeText}</p> : null}
            </div>
          </> : <>
            <div className="text-center">
              <h2 className="st-headline text-2xl leading-tight text-[#372B46] [text-shadow:0_1px_12px_rgba(255,252,247,.9)]">{profile.petName}</h2>
              {dates.length ? <div className="mt-1 flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs tabular-nums text-[#4E4C50] [text-shadow:0_1px_8px_rgba(255,252,247,.95)]">{dates.map((date) => <span key={date.label}><span className="font-medium">{date.label}:</span> {date.value}</span>)}</div> : <p className="mt-1 text-xs text-[#5E6058] [text-shadow:0_1px_8px_rgba(255,252,247,.95)]">{text.datesEmpty}</p>}
            </div>
            {!editing ? <button type="button" onClick={startEditing} disabled={loading || petId === GUEST_PREVIEW_PET_ID} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[#756580] px-4 text-sm font-semibold text-white transition hover:bg-[#675773] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#372B46] disabled:opacity-60">{text.decorate}</button> : null}
          </>}

        </section> : null}

        {!editing && loading ? <StoryState kind="loading" title={text.loading} /> : null}
        {!editing && loadError ? <p role="status" className="rounded-xl border border-[#D3C9DC] bg-white px-4 py-3 text-sm text-[#5E6058]">{text.loadError}</p> : null}

        {editing ? <section className="grid gap-3 rounded-2xl border border-[#E5DFD3] bg-white p-3.5" aria-label={text.decorate}>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-semibold text-[#372B46]">{text.choosePhoto}</legend>
            {loadError ? <p className="rounded-lg bg-[#F8F5EE] px-3 py-3 text-xs text-[#5E6058]">{text.archiveFailed}</p> : null}
            {!loadError && !photoOptions.length ? <p className="rounded-lg bg-[#F8F5EE] px-3 py-3 text-xs text-[#5E6058]">{text.noPhotos}</p> : null}
            <div className="grid grid-cols-3 gap-2">
              {photoOptions.slice(0, 6).map((item) => {
                const active = draft.photo?.source === item.source && draft.photo.entryId === item.entryId;
                return <button key={`${item.source}:${item.entryId}`} type="button" aria-pressed={active} onClick={() => setDraft((current) => ({ ...current, photo: active ? null : { source: item.source, entryId: item.entryId } }))} className={`overflow-hidden rounded-xl border text-left transition ${active ? "border-[#756580] ring-2 ring-[#D3C9DC]" : "border-[#E5DFD3] hover:border-[#B7AABD]"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt={item.title || text.photo} className="aspect-square w-full object-cover" />
                  <span className="block truncate px-1.5 py-1 text-[10px] text-[#5E6058]">{item.title || formatDate(item.happenedOn || item.createdAt, lang)}</span>
                </button>;
              })}
            </div>
            {!loadError && photoOptions.length > 0 ? <Link href={archiveSelectionHref()} onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      try { window.sessionStorage.setItem(draftStorageKey(petId), JSON.stringify(draft)); } catch { /* Hall selection remains available from the URL. */ }
            }} className="justify-self-end text-xs font-medium text-[#756580] underline underline-offset-2">{text.viewAll}</Link> : null}
          </fieldset>

          <label className="grid gap-1.5 text-sm font-semibold text-[#372B46]">
            {text.tribute}
            <textarea value={draft.tribute} maxLength={2000} onChange={(event) => setDraft((current) => ({ ...current, tribute: event.target.value }))} placeholder={text.tributePlaceholder} rows={4} className="w-full resize-y rounded-xl border border-[#E5DFD3] bg-[#FFFCF7] px-3 py-2.5 text-sm font-normal leading-6 text-[#372B46] outline-none placeholder:text-[#96918E] focus:border-[#9B8BA6] focus:ring-2 focus:ring-[#E7E0EA]" />
          </label>

          {!supportsPersonalTribute ? <p role="status" className="rounded-lg bg-[#F7F3F8] px-3 py-2 text-xs leading-5 text-[#5E5169]">{text.migration}</p> : null}
          {saveError ? <p role="alert" className="rounded-lg bg-[#F7F3F8] px-3 py-2 text-xs leading-5 text-[#5E5169]">{text.saveError}</p> : null}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button type="button" onClick={cancelEditing} disabled={saving} className="min-h-10 rounded-full border border-[#D3C9DC] bg-white px-3 text-xs font-semibold text-[#5E5169] disabled:opacity-60">{text.cancel}</button>
            <button type="button" onClick={() => void saveSelection()} disabled={saving || loading || loadError || !draft.photo || !draft.tribute.trim() || !background || !supportsPersonalTribute || petId === GUEST_PREVIEW_PET_ID} className="min-h-10 rounded-full bg-[#756580] px-3 text-xs font-semibold text-white disabled:opacity-60">{saving ? (ko ? "저장 중…" : "Saving…") : text.save}</button>
          </div>
        </section> : null}
      </main>
      <StoryTabbar current="memories" {...storyTabProps(petFirstCopy(lang), petId, true, "memorial")} className="!border-[#D3C9DC] !bg-[#F8F5EE]" />
    </div>
  );
}

export function MemorialSpaceClosed({ reason, petId = null, lifeStatus = null }: { reason: "not_memorial" | "not_found"; petId?: string | null; lifeStatus?: LifeStatus | null }) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  return <div className={`st-paper st-grain st-body min-h-[100svh] ${lang === "ko" ? "break-keep" : ""}`}><main className="mx-auto flex min-h-[100svh] max-w-xl items-center px-4 py-10"><StoryState kind="empty" scene="memorial" title={reason === "not_memorial" ? copy.notMemorialSpace : copy.notFound} action={<Link href={petHomeHref(petId, lifeStatus)} className="st-btn st-btn-quiet">{copy.tabs.home}</Link>} /></main><StoryTabbar current="memories" {...storyTabProps(copy, petId, Boolean(petId), "memorial")} className="!border-[#D3C9DC] !bg-[#F8F5EE]" /></div>;
}

function formatDate(value: string, lang: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }).format(date);
}

function LockIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>;
}

function PencilIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z" /></svg>;
}
