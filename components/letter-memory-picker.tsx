"use client";

import { useEffect, useState } from "react";
import { MdNotes, MdOutlinePhoto, MdPlayCircleOutline } from "@/components/icons";
import { isMoodJournalItem, type MemoryLibraryItem } from "@/lib/memory-library";
import { photoExtension, timelineDay } from "@/lib/pet-first-archive";
import type { LetterMemory } from "@/lib/memory-letter";
import styles from "./memory-letter.module.css";

function reference(item: MemoryLibraryItem): LetterMemory {
  const source = item.origin === "pet_first" ? "pet_first" : `legacy_${item.kind}` as const;
  return { entryId: item.entryId, source, photoIds: [] };
}

function id(memory: LetterMemory) {
  return memory.source + ":" + memory.entryId;
}

type Props = {
  petId: string;
  ko: boolean;
  memorial: boolean;
  selected: LetterMemory[];
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  onChange: (next: LetterMemory[]) => void;
};

export function LetterMemoryPicker({ petId, ko, memorial, selected, expanded, onChange, onExpand }: Props) {
  const [items, setItems] = useState<MemoryLibraryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/my/pets/" + petId + "/memories?scope=all&only=journey", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("unavailable");
        const { timeline } = await response.json() as { timeline: MemoryLibraryItem[] };
        if (!controller.signal.aborted) setItems(timeline.filter(item =>
          (item.origin === "pet_first" || item.origin === "legacy") && !isMoodJournalItem(item)));
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [petId, attempt]);

  const preview = memorial ? 2 : 3;
  const visible = expanded ? items : items?.slice(0, preview);
  const count = selected.reduce((total, m) => total + (m.photoIds?.length ?? 0), 0);
  const remove = (key: string) => onChange(selected.filter(m => id(m) !== key));
  const missing = selected.filter(m => !items?.some(item => id(reference(item)) === id(m) &&
    m.photoIds?.every(photo => item.assets.some(a => a.assetId === photo))));
  const labels = ko ? { photo: "사진", text: "이야기", video: "동영상" } : { photo: "Photo", text: "Story", video: "Video" };

  return <section className={styles.section} aria-labelledby="memory-heading">
    <div className={styles.row}>
      <h2 id="memory-heading">{memorial ? (ko ? "담을 추억 고르기" : "Choose memories") :
        (ko ? "2. 담고 싶은 추억 고르기" : "2. Choose memories")}</h2>
      <span className={styles.count} aria-live="polite">{selected.length}{ko ? "개 선택됨" : " selected"}</span>
    </div>
    <p className={styles.hint}>{ko ? "선택하지 않아도 프로필로 편지를 쓸 수 있어요." : "Memories are optional. The pet profile alone is enough."}</p>
    {failed ? <p className={styles.hint} role="alert">{ko ? "추억을 불러오지 못했어요. " : "Couldn’t load memories. "}
      <button type="button" className={styles.link} onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>{ko ? "다시 시도" : "Retry"}</button>
    </p> : !items ? <p className={styles.hint}>{ko ? "불러오는 중…" : "Loading…"}</p>
      : !items.length ? <p className={styles.hint}>{ko ? "아직 등록된 추억이 없어요." : "No memories saved yet."}</p> : null}
    {visible?.map(item => {
      const memory = reference(item);
      const key = id(memory);
      const current = selected.find(m => id(m) === key);
      const asset = item.assets[0];
      const thumb = item.kind === "video" ? asset?.posterUrl : asset?.thumbUrl || asset?.url;
      const photos = item.assets.filter(a => photoExtension(a.contentType));
      const Icon = item.kind === "video" ? MdPlayCircleOutline : item.kind === "photo" ? MdOutlinePhoto : MdNotes;
      return <div key={key} className={styles.memory} data-picked={Boolean(current)}>
        <label className={styles.choice}>
          {thumb ? <img className={styles.thumb} src={thumb} alt="" loading="lazy" /> :
            <span className={styles.thumb}><Icon size={24} /></span>}
          <span className={styles.info}>
            <strong>{item.title || item.story || item.place || labels[item.kind]}</strong>
            <time dateTime={timelineDay(item)}>{timelineDay(item).replaceAll("-", ".")}</time>
          </span>
          <input type="checkbox" checked={Boolean(current)} disabled={!current && selected.length >= 10}
            onChange={() => current ? remove(key) : onChange([...selected, memory])} />
        </label>
        {current && photos.length > 0 && <div className={styles.photos}>
          {photos.map((photo, index) => {
            const ids = current.photoIds ?? [];
            const checked = ids.includes(photo.assetId);
            return <label key={photo.assetId}>
              <input type="checkbox" checked={checked} disabled={!checked && count >= 5}
                onChange={() => onChange(selected.map(m => id(m) !== key ? m : {
                  ...m, photoIds: checked ? ids.filter(v => v !== photo.assetId) : [...ids, photo.assetId],
                }))} />
              {photos.length > 1 && <img src={photo.thumbUrl || photo.url} alt="" loading="lazy" />}
              {ko ? "AI에 사진 포함" : "Include photo for AI"}{photos.length > 1 ? " " + (index + 1) : ""}
            </label>;
          })}
        </div>}
      </div>;
    })}
    {(selected.length >= 10 || count >= 5) && <p className={styles.hint}>{ko ? "추억은 최대 10개, 사진은 최대 5장까지 선택할 수 있어요." : "Choose up to 10 memories and 5 photos."}</p>}
    {(items || failed) && missing.length > 0 && <p className={styles.hint}>
      {ko ? "확인할 수 없는 선택 항목이 있어요. " : "Some selections are unavailable. "}
      <button type="button" className={styles.link} onClick={() => onChange(selected.filter(m => !missing.includes(m)))}>
        {ko ? "해당 선택 해제" : "Remove unavailable selections"}
      </button>
    </p>}
    {items && items.length > preview && <button className={styles.more} type="button" aria-expanded={expanded} onClick={() => onExpand(!expanded)}>
      {expanded ? (ko ? "최근 추억만 보기" : "Show recent memories") : (ko ? "모든 추억 보기" : "View All Memories")}
    </button>}
  </section>;
}
