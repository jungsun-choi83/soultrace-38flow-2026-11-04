"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toJpeg } from "html-to-image";
import { MdArrowBack, MdBookmarkAdd, MdChevronLeft, MdDownload, MdOutlinePets, MdRefresh, MdShare } from "@/components/icons";
import { useLocale } from "@/components/locale-provider";
import { BackFromUrlLink } from "@/components/storybook/story-back";
import type { SessionGeneratedResult } from "@/lib/completed-result-session";
import type { GeneratedLetterStructure } from "@/lib/generated-letter";
import type { LetterMode } from "@/lib/letter-mode";
import { memoryLetterTones } from "@/lib/memory-letter";
import { artworkHref } from "@/lib/memory-library";
import { sendArchiveFile } from "./saved-polaroid";
import styles from "./memory-letter.module.css";

type Props = {
  result: SessionGeneratedResult;
  mode: LetterMode;
  petId: string;
  letterId: string;
  state: { tone: string | null; archived: boolean } | null;
  avatarUrl?: string | null;
};

export function LetterResult({ result, mode, petId, letterId, state, avatarUrl }: Props) {
  const { lang } = useLocale();
  const ko = lang === "ko";
  const memorial = mode === "memorial";
  const petName = result.savedPetName ?? "";
  const rewrite = "/" + mode + "?petId=" + petId;
  const archive = artworkHref(petId) + "&filter=letter";
  const [sessionTone, setSessionTone] = useState<string | null>(null);
  const [archived, setArchived] = useState(state?.archived ?? false);
  const [structure, setStructure] = useState(result.letterStructure);
  const [original, setOriginal] = useState(result.letter);
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const locked = useRef(false);
  const card = useRef<HTMLElement>(null);
  const shareLink = useRef("");

  useEffect(() => {
    if (state?.tone) return;
    try { setSessionTone(sessionStorage.getItem("soultrace:letter-tone:" + letterId)); } catch {}
  }, [letterId, state?.tone]);

  const tone = memoryLetterTones[mode].find(item => item.id === (state?.tone ?? sessionTone));
  const date = result.createdAt ? new Date(result.createdAt) : null;
  const formattedDate = date && Number.isFinite(date.valueOf()) ? new Intl.DateTimeFormat(lang === "ko" ? "ko-KR" : "en", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Seoul",
  }).format(date) : null;
  const title = ko ? petName + "의 상상 편지" : petName + "’s imagined letter";
  const paragraphs = structure?.paragraphs ?? [original];

  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setNotice(error instanceof Error && error.message === "letter_changed"
          ? (ko ? "편지가 변경되었어요. 새로고침 후 다시 편집해 주세요." : "This letter changed. Refresh before editing again.")
          : (ko ? "작업을 완료하지 못했어요. 다시 시도해 주세요." : "We couldn’t complete this action. Please try again."));
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function update(input: { action: "archive" } | { action: "edit"; original: string; body: string }) {
    const response = await fetch("/api/account-result/letter/" + letterId, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
    });
    if (response.status === 409) throw new Error("letter_changed");
    if (!response.ok) throw new Error("letter_update_failed");
    return response.json();
  }

  async function download() {
    if (!card.current) return;
    await document.fonts.ready;
    const image = await toJpeg(card.current, { backgroundColor: "#fff", pixelRatio: 2, quality: .94 });
    const blob = await (await fetch(image)).blob();
    await sendArchiveFile(new File([blob], "soultrace-letter.jpg", { type: "image/jpeg" }), "download");
  }

  async function share() {
    if (!result.saveProof) throw new Error("share_unavailable");
    let url = shareLink.current;
    if (!url) {
      const response = await fetch("/api/letter-share", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ letterId, proof: result.saveProof }),
      });
      const payload = await response.json();
      if (!response.ok || typeof payload.url !== "string") throw new Error("share_unavailable");
      url = payload.url;
      shareLink.current = url;
    }
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    setShareUrl(url);
    try {
      await navigator.clipboard.writeText(url);
      setNotice(ko ? "공유 링크를 복사했어요." : "Share link copied.");
    } catch { /* The visible URL can be copied manually. */ }
  }

  const actions = [
    <Link key="rewrite" href={rewrite}><MdRefresh />{ko ? "다시 쓰기" : "Rewrite"}</Link>,
    <button key="download" type="button" disabled={busy || edit !== null} onClick={() => void run(download)}><MdDownload />{ko ? "이미지 저장" : "Download Image"}</button>,
    <button key="share" type="button" disabled={busy || edit !== null} onClick={() => void run(share)}><MdShare />{ko ? "공유하기" : "Share"}</button>,
  ];

  return <div className={`st-body ${styles.page}`} data-mode={mode}>
    <div className={styles.shell}>
      <header className={styles.header}>
        <BackFromUrlLink fallback={rewrite} className={styles.back} ariaLabel={ko ? "뒤로" : "Back"}>
          {memorial ? <MdChevronLeft size={24} /> : <MdArrowBack size={20} />}
        </BackFromUrlLink>
        <h1 className="flex-1">{title}</h1>
        {edit === null && <button type="button" className={styles.resultButton} disabled={busy}
          onClick={() => setEdit(paragraphs.join("\n\n"))}>{ko ? "내용 다듬기" : "Edit"}</button>}
      </header>
      <main className={styles.resultMain}>
        <article ref={card} className={styles.letterCard}>
          <header className={styles.letterMeta}>
            {avatarUrl ? <img className={styles.resultAvatar} src={avatarUrl} alt="" /> :
              <span className={styles.resultAvatar}><MdOutlinePets size={20} /></span>}
            <div className="min-w-0 flex-1">
              <h2>{structure?.title || title}</h2>
              <p>{(memorial ? [petName, tone?.[lang]] : [tone?.[lang], petName]).filter(Boolean).join(" · ")}</p>
            </div>
            {formattedDate && <time dateTime={result.createdAt ?? undefined}>{formattedDate}</time>}
          </header>
          {edit === null ? <div className={styles.letterBody}>
            {paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          </div> : <form className={styles.section} onSubmit={event => {
            event.preventDefault();
            void run(async () => {
              const saved: { text: string; structure: GeneratedLetterStructure } = await update({ action: "edit", original, body: edit });
              setOriginal(saved.text);
              setStructure(saved.structure);
              setEdit(null);
            });
          }}>
            <textarea aria-label={ko ? "편지 내용" : "Letter body"} autoFocus required maxLength={20000} rows={memorial ? 7 : 8}
              value={edit} onChange={event => setEdit(event.target.value)} />
            <div className={styles.editActions}>
              <button type="button" className={styles.resultButton} disabled={busy} onClick={() => setEdit(null)}>{ko ? "취소" : "Cancel"}</button>
              <button type="submit" className={styles.resultButton} disabled={busy || !edit.trim()}>{ko ? "수정 저장" : "Save edits"}</button>
            </div>
          </form>}
          {structure?.endingPhrase && <p className={styles.ending}>{structure.endingPhrase}</p>}
          <footer className={styles.letterMeta}>
            <span>{ko ? "추억 기반 AI 상상 창작 편지" : "AI-imagined letter"}</span>
            <span className={styles.signature}>From. {petName}</span>
          </footer>
        </article>
        {archived ? <Link href={archive} className={styles.generate}>
          <MdBookmarkAdd />{ko ? "보관함에서 보기" : "View in Archive"}
        </Link> : <button type="button" className={styles.generate} disabled={busy || edit !== null}
          onClick={() => void run(async () => {
            await update({ action: "archive" });
            setArchived(true);
          })}><MdBookmarkAdd />{memorial && ko ? petName + " 보관함에 저장하기" : ko ? "추억 보관함에 저장하기" : "Save to Archive"}</button>}
        <div className={styles.resultActions}>{memorial ? actions : [actions[0], actions[2], actions[1]]}</div>
        {notice && <p role="status" className={styles.hint}>{notice}</p>}
        {shareUrl && <input className={styles.shareUrl} aria-label={ko ? "공유 링크" : "Share link"} value={shareUrl} readOnly onFocus={event => event.currentTarget.select()} />}
      </main>
    </div>
  </div>;
}
