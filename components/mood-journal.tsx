"use client";

import { useLocale } from "@/components/locale-provider";
import { StoryBackArrow } from "@/components/storybook/story-back";
import { StoryState } from "@/components/storybook/story-state";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { storyTabProps } from "@/lib/story-tabs";
import { memorialSpaceHref, MOOD_JOURNAL_MAX_ATTACHMENTS, type MoodJournalMood } from "@/lib/memory-library";
import type { PetProfile } from "@/lib/pet-first-archive-data";
import { GUEST_PREVIEW_PET_ID, petFirstCopy } from "@/lib/pet-first-archive";
import { useCallback, useEffect, useState, type FormEvent } from "react";

type JournalAttachment = {
  attachmentId: string;
  kind: "photo" | "memory";
  memoryEntryId: string | null;
  title: string | null;
  story: string | null;
  contentType: string | null;
  url: string | null;
};
type MoodEntry = { entryId: string; story: string; createdAt: string; journalDate: string; mood: MoodJournalMood | null; visibility: "private"; attachments: JournalAttachment[] };
type MemoryChoice = { entryId: string; kind: "photo" | "video" | "text"; origin: "pet_first" | "legacy" | "polaroid"; title: string | null; story: string | null; assets: Array<{ thumbUrl?: string; posterUrl?: string; url: string }> };
type JournalError = "load" | "save" | "unavailable" | "attachments" | null;

const MOODS: MoodJournalMood[] = ["longing", "gratitude", "calm", "warmth"];

function memoryChoiceSource(memory: MemoryChoice) {
  if (memory.origin === "pet_first") return "pet_first" as const;
  if (memory.kind === "photo") return "legacy_photo" as const;
  if (memory.kind === "video") return "legacy_video" as const;
  return "legacy_text" as const;
}

function memoryChoiceKey(memory: MemoryChoice) {
  return `${memoryChoiceSource(memory)}:${memory.entryId}`;
}

export function MoodJournal({ profile, today }: { profile: PetProfile; today: string }) {
  const { lang } = useLocale();
  const ko = lang === "ko";
  const copy = petFirstCopy(lang);
  const petId = profile.petId;
  const guest = petId === GUEST_PREVIEW_PET_ID;
  const [entries, setEntries] = useState<MoodEntry[]>([]);
  const [loading, setLoading] = useState(!guest);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<JournalError>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [journalDate, setJournalDate] = useState(today);
  const [mood, setMood] = useState<MoodJournalMood | null>(null);
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [memoryChoices, setMemoryChoices] = useState<MemoryChoice[]>([]);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryError, setMemoryError] = useState(false);

  const text = ko ? {
    title: "마음 기록", prompt: `${profile.petName}에게 오늘 어떤 이야기를 들려주고 싶나요?`,
    date: "날짜", mood: "지금 마음 (선택)", moods: ["그리움", "고마움", "평온함", "따뜻함"],
    placeholder: `${profile.petName}와 함께했던 계절이나 오늘 문득 떠오른 기억을 편하게 적어보세요.`,
    attach: "저장된 추억 첨부 (선택)", chooseMemory: "저장된 추억 고르기", photoAttachment: "첨부 사진", selected: "첨부한 항목", remove: "제거", noMemories: "첨부할 저장된 추억이 없어요.",
    save: "마음 기록 저장하기", saving: "저장하고 있어요…", history: "지난 마음 기록", empty: "아직 저장된 마음 기록이 없어요.", loadError: "마음 기록을 불러오지 못했어요.",
    saveError: "마음 기록을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.", unavailable: "지금은 마음 기록을 저장할 수 없어요. 적은 내용은 그대로 있으니 잠시 후 다시 시도해 주세요.",
    attachmentError: "첨부한 사진이나 추억을 저장하지 못했어요. 원본 추억은 변경되지 않았어요.", retry: "다시 불러오기", private: "나만 보기", guest: "로그인 후 비공개 마음 기록을 저장할 수 있어요.", characters: "최대 2,000자까지 기록할 수 있어요.",
    loadingMemories: "저장된 추억을 불러오는 중…", memoryLoadError: "저장된 추억을 불러오지 못했어요.", max: "최대 4개까지 첨부할 수 있어요.",
  } : {
    title: "Mood Journal", prompt: `What would you like to tell ${profile.petName} today?`,
    date: "Date", mood: "How you feel (optional)", moods: ["Longing", "Gratitude", "Calm", "Warmth"],
    placeholder: `Write about a season you shared with ${profile.petName}, or a memory that came to mind today.`,
    attach: "Attach a saved memory (optional)", chooseMemory: "Choose saved memories", photoAttachment: "Attached photo", selected: "Attached items", remove: "Remove", noMemories: "There are no saved memories to attach.",
    save: "Save journal entry", saving: "Saving…", history: "Previous entries", empty: "No journal entries have been saved yet.", loadError: "Journal entries couldn’t be loaded.",
    saveError: "Your entry couldn’t be saved. Please try again.", unavailable: "Your entry can’t be saved right now. What you wrote is still here, so please try again later.",
    attachmentError: "The photo or memory couldn’t be attached. Your original memory was not changed.", retry: "Try loading again", private: "Only me", guest: "Sign in to save a private journal entry.", characters: "Up to 2,000 characters.",
    loadingMemories: "Loading saved memories…", memoryLoadError: "Saved memories couldn’t be loaded.", max: "You can attach up to 4 items.",
  };

  const load = useCallback(async (signal: AbortSignal) => {
    if (guest) return;
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/mood-journal`, { cache: "no-store", signal });
      if (!response.ok) {
        if (!signal.aborted) setError(response.status === 503 ? "unavailable" : "load");
        return;
      }
      const body = await response.json() as { entries?: MoodEntry[] };
      if (signal.aborted) return;
      setEntries(Array.isArray(body.entries) ? body.entries : []);
      setError(null);
    } catch {
      if (!signal.aborted) setError("load");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [guest, petId]);

  useEffect(() => {
    if (guest) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [guest, load, reload]);

  async function openMemoryPicker() {
    setPickerOpen((current) => !current);
    if (memoryChoices.length || memoryLoading) return;
    setMemoryLoading(true);
    setMemoryError(false);
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/memories?scope=all`, { cache: "no-store" });
      if (!response.ok) throw new Error("memories_unavailable");
      const body = await response.json() as { timeline?: MemoryChoice[] };
      setMemoryChoices(Array.isArray(body.timeline) ? body.timeline.filter((item) => item.origin === "pet_first" || item.origin === "legacy") : []);
    } catch {
      setMemoryError(true);
    } finally {
      setMemoryLoading(false);
    }
  }

  function toggleMemory(entryId: string) {
    setSelectedMemoryIds((current) => current.includes(entryId)
      ? current.filter((id) => id !== entryId)
      : current.length < MOOD_JOURNAL_MAX_ATTACHMENTS ? [...current, entryId] : current);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guest || saving) return;
    const form = event.currentTarget;
    const story = String(new FormData(form).get("story") ?? "").trim();
    if (!story) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = new FormData();
      payload.set("story", story);
      payload.set("journalDate", journalDate);
      if (mood) payload.set("mood", mood);
      payload.set("memoryEntries", JSON.stringify(selectedMemoryIds.map((key) => {
        const choice = memoryChoices.find((item) => memoryChoiceKey(item) === key);
        return choice ? { entryId: choice.entryId, source: memoryChoiceSource(choice) } : null;
      }).filter(Boolean)));
      const response = await fetch(`/api/my/pets/${encodeURIComponent(petId)}/mood-journal`, { method: "POST", body: payload });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: unknown } | null;
        setError(response.status === 503 || body?.error === "unavailable" ? "unavailable" : body?.error === "attachment_save_failed" ? "attachments" : "save");
        return;
      }
      form.reset();
      setJournalDate(today);
      setMood(null);
      setSelectedMemoryIds([]);
      setPickerOpen(false);
      setNotice(copy.saved);
      setLoading(true);
      setReload((value) => value + 1);
    } catch {
      setError("save");
    } finally {
      setSaving(false);
    }
  }

  const backHref = memorialSpaceHref(petId);
  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip !bg-[#F8F5EE] text-[#2F352D] ${ko ? "break-keep" : ""}`}>
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2"><StoryBackArrow fallback={backHref} label={ko ? "추모관으로 돌아가기" : "Back to Memorial Hall"} /><h1 className="st-headline truncate text-lg text-[#2F352D]">{text.title}</h1></div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#D3C9DC] bg-[#EEE9F1] px-2 py-1 text-[11px] font-medium text-[#372B46]"><LockIcon />{text.private}</span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-5 pb-24 pt-4">
        <h2 className="st-headline text-xl leading-7 text-[#372B46]">{text.prompt}</h2>
        <form onSubmit={save} className="grid gap-3" aria-busy={saving}>
          <label className="grid gap-1.5 text-xs font-medium text-[#5E6058]" htmlFor="journal-date">{text.date}
            <input id="journal-date" type="date" value={journalDate} onChange={(event) => setJournalDate(event.target.value)} required className="min-h-11 w-full rounded-lg border border-[#D3C9DC] bg-white px-3 font-mono text-sm text-[#2F352D] focus:border-[#756580] focus:outline-none focus:ring-1 focus:ring-[#756580]" />
          </label>
          <fieldset className="grid gap-1.5">
            <legend className="text-xs font-medium text-[#5E6058]">{text.mood}</legend>
            <div className="flex flex-wrap gap-1.5">
              {MOODS.map((value, index) => <button key={value} type="button" aria-pressed={mood === value} onClick={() => setMood((current) => current === value ? null : value)} className={`min-h-9 rounded-full border px-3 text-xs font-medium transition ${mood === value ? "border-[#D3C9DC] bg-[#EEE9F1] text-[#372B46]" : "border-[#E5DFD3] bg-white text-[#5E6058] hover:bg-[#F3EFE6]"}`}>{text.moods[index]}</button>)}
            </div>
          </fieldset>

          <label htmlFor="mood-body" className="sr-only">{text.title}</label>
          <textarea id="mood-body" name="story" required maxLength={2000} rows={5} placeholder={text.placeholder} disabled={guest || saving} className="w-full resize-y rounded-xl border border-[#D3C9DC] bg-white px-4 py-3 text-sm leading-6 text-[#2F352D] placeholder:text-[#77786F] focus:border-[#756580] focus:outline-none focus:ring-1 focus:ring-[#756580] disabled:opacity-60" />
          <p className="-mt-2 text-[11px] text-[#77786F]">{text.characters}</p>

          <button type="button" onClick={() => void openMemoryPicker()} disabled={guest || saving || selectedMemoryIds.length >= MOOD_JOURNAL_MAX_ATTACHMENTS} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[#D3C9DC] bg-[#F3EFE6] px-3 text-center text-xs font-medium text-[#372B46] hover:bg-[#EEE9F1] disabled:opacity-60"><MemoryIcon />{text.chooseMemory}</button>
          <p className="text-[11px] leading-4 text-[#77786F]">{text.max}</p>

          {pickerOpen ? <section className="grid gap-2 rounded-xl border border-[#D3C9DC] bg-white p-3" aria-label={text.chooseMemory}>
            {memoryLoading ? <p className="text-xs text-[#5E6058]">{text.loadingMemories}</p> : null}
            {memoryError ? <p role="alert" className="text-xs text-[#5E6058]">{text.memoryLoadError}</p> : null}
            {!memoryLoading && !memoryError && memoryChoices.length === 0 ? <p className="text-xs text-[#5E6058]">{text.noMemories}</p> : null}
            {memoryChoices.map((memory) => { const key = memoryChoiceKey(memory); return <label key={key} className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E5DFD3] p-2 text-xs text-[#2F352D]">
              <input type="checkbox" checked={selectedMemoryIds.includes(key)} onChange={() => toggleMemory(key)} disabled={!selectedMemoryIds.includes(key) && selectedMemoryIds.length >= MOOD_JOURNAL_MAX_ATTACHMENTS} className="accent-[#756580]" />
              {memory.assets[0]?.thumbUrl || memory.assets[0]?.posterUrl || memory.assets[0]?.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={memory.assets[0].thumbUrl ?? memory.assets[0].posterUrl ?? memory.assets[0].url} alt="" className="size-10 shrink-0 rounded-md object-cover" />
              ) : <span className="grid size-10 shrink-0 place-items-center rounded-md bg-[#EEE9F1] text-[#756580]"><MemoryIcon /></span>}
              <span className="min-w-0"><span className="block truncate font-medium">{memory.title || (ko ? "저장한 추억" : "Saved memory")}</span>{memory.story ? <span className="block truncate text-[#5E6058]">{memory.story}</span> : null}</span>
            </label>; })}
          </section> : null}

          {selectedMemoryIds.length ? <section className="grid gap-1.5" aria-label={text.selected}>
            <h3 className="text-xs font-medium text-[#5E6058]">{text.selected}</h3>
            {selectedMemoryIds.map((key) => { const memory = memoryChoices.find((choice) => memoryChoiceKey(choice) === key); return <div key={key} className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-[#D3C9DC] bg-white px-3 text-xs text-[#372B46]"><span className="truncate">{memory?.title || (ko ? "저장한 추억" : "Saved memory")}</span><button type="button" onClick={() => toggleMemory(key)} className="shrink-0 underline underline-offset-2">{text.remove}</button></div>; })}
          </section> : null}

          {guest ? <p role="status" className="rounded-xl border border-[#D3C9DC] bg-[#EEE9F1] px-3 py-2 text-xs leading-5 text-[#372B46]">{text.guest}</p> : null}
          <button type="submit" disabled={saving || guest} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#756580] px-4 text-sm font-semibold text-white transition hover:bg-[#675773] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#372B46] disabled:cursor-not-allowed disabled:opacity-60">{saving ? text.saving : text.save}</button>
        </form>

        {notice ? <StoryState kind="success" title={notice} /> : null}
        {error ? <div role="alert" className="rounded-xl border border-[#D3C9DC] bg-[#EEE9F1] px-4 py-3 text-sm leading-5 text-[#372B46]">{error === "load" ? text.loadError : error === "unavailable" ? text.unavailable : error === "attachments" ? text.attachmentError : text.saveError}</div> : null}

        <section className="grid gap-2 border-t border-[#E5DFD3] pt-4" aria-labelledby="journal-history-title">
          <h2 id="journal-history-title" className="st-headline text-base text-[#2F352D]">{text.history}</h2>
          {loading ? <StoryState kind="loading" title={copy.loading} /> : null}
          {!loading && (error === "load" || error === "unavailable") ? <button type="button" onClick={() => { setLoading(true); setError(null); setReload((value) => value + 1); }} className="min-h-10 rounded-lg border border-[#D3C9DC] bg-white px-3 text-xs font-medium text-[#372B46]">{text.retry}</button> : null}
          {!loading && !error && entries.length === 0 ? <p className="rounded-xl border border-[#D3C9DC] bg-white px-4 py-4 text-sm leading-5 text-[#5E6058]">{text.empty}</p> : null}
          <ul className="grid gap-2">
            {entries.map((entry) => <li key={entry.entryId} className="rounded-xl border border-[#D3C9DC] bg-white p-3.5">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><time dateTime={entry.journalDate} className="font-mono text-[11px] tabular-nums text-[#756580]">{formatEntryDate(entry.journalDate, lang)}</time>{entry.mood ? <span className="text-[11px] text-[#5E6058]">{text.moods[MOODS.indexOf(entry.mood)]}</span> : null}</div>
              <p className="whitespace-pre-wrap text-sm leading-6 text-[#2F352D]">{entry.story}</p>
              {entry.attachments?.length ? <div className="mt-2 grid grid-cols-4 gap-1.5">{entry.attachments.map((attachment) => <div key={attachment.attachmentId} className="overflow-hidden rounded-lg border border-[#D3C9DC] bg-[#F3EFE6]">
                {attachment.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={attachment.url} alt={attachment.title || ""} className="aspect-square w-full object-cover" />
                ) : <span className="grid aspect-square place-items-center text-[#756580]"><MemoryIcon /></span>}
                <span className="block truncate px-1.5 py-1 text-[10px] text-[#5E6058]">{attachment.title || (attachment.kind === "photo" ? text.photoAttachment : text.chooseMemory)}</span>
              </div>)}</div> : null}
              <p className="mt-2 text-[10px] text-[#77786F]">{text.private} · {formatEntryDate(entry.createdAt, lang)}</p>
            </li>)}
          </ul>
        </section>
      </main>
      <StoryTabbar current="memories" {...storyTabProps(copy, petId, !guest, "memorial")} />
    </div>
  );
}

function formatEntryDate(value: string, lang: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }).format(date);
}

function LockIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>;
}

function MemoryIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="8.5" cy="9" r="1.4" /><path d="m5 17 4.5-4.5 3 3 2.5-2.5 4 4" /></svg>;
}
