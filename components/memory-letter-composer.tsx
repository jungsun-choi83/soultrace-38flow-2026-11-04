"use client";

import Link from "next/link";
import { MdArrowBack, MdAutoAwesome, MdChevronLeft, MdExpandMore, MdOutlinePets } from "@/components/icons";
import { useLocale } from "@/components/locale-provider";
import { memorialJourneyHref } from "@/lib/memory-library";
import { BackFromUrlLink, useKeepBack } from "@/components/storybook/story-back";
import type { LetterMode } from "@/lib/letter-mode";
import { memoryLetterTones } from "@/lib/memory-letter";
import { LetterMemoryPicker } from "./letter-memory-picker";
import { useMemoryLetter } from "./use-memory-letter";
import styles from "./memory-letter.module.css";

type Pet = { petId: string; petName: string; avatarUrl: string | null };
type Props = {
  owner: string;
  email: string;
  mode: LetterMode;
  pet: Pet;
  pets: Pet[];
  description: string | null;
};

function Avatar({ pet }: { pet: Pet }) {
  return pet.avatarUrl ? <img src={pet.avatarUrl} alt="" className={styles.avatar} /> :
    <span className={styles.avatar}><MdOutlinePets size={18} /></span>;
}

export function MemoryLetterComposer({ owner, email, mode, pet, pets, description }: Props) {
  const { lang } = useLocale();
  const ko = lang === "ko";
  const memorial = mode === "memorial";
  const keepBack = useKeepBack();
  const { petId, petName } = pet;
  const { draft, update, ready, generate, busy, status } = useMemoryLetter({ owner, email, petId, mode, locale: lang });
  const title = memorial ? (ko ? "추억으로 편지 만들기" : "A letter from memories") :
    (ko ? "상상 편지 만들기" : "Create an imagined letter");
  const message = memorial ? (ko ? "전하고 싶은 말 (선택)" : "A personal message (optional)") :
    (ko ? "하고 싶은 말이나 상황 더하기 (선택)" : "Add a message or context (optional)");
  const writing = status === "writing";
  const unconfirmed = status === "unconfirmed";
  const disabled = !ready || busy || unconfirmed;

  return <div className={`st-body ${styles.page}`} data-mode={mode}>
    <div className={styles.shell}>
      <header className={styles.header}>
        <BackFromUrlLink className={styles.back} ariaLabel={ko ? "돌아가기" : "Back"}
          fallback={memorial ? memorialJourneyHref(petId) : "/create?petId=" + petId}>
          {memorial ? <MdChevronLeft size={24} /> : <MdArrowBack size={20} />}
        </BackFromUrlLink>
        <h1>{title}</h1>
      </header>
      <main>
        <form onSubmit={event => { event.preventDefault(); void generate(); }} aria-busy={busy}>
          <fieldset disabled={disabled} className={styles.fields}>
            {memorial ? <section className={styles.profile}>
              <Avatar pet={pet} />
              <div>
                <h2>{petName} · {ko ? "기억 공간" : "Memorial space"}</h2>
                <p>{description ? description + " · " : ""}{ko ? "프로필 자동 반영" : "Profile included"}</p>
              </div>
            </section> : <section className={styles.section}>
              <h2>{ko ? "1. 누구의 시선으로 쓸까요?" : "1. Who’s writing the letter?"}</h2>
              <div className={styles.pets}>
                {pets.map(p => <Link key={p.petId} className={styles.pet}
                  href={keepBack("/living?petId=" + p.petId)} aria-current={p.petId === petId ? "page" : undefined}>
                  <Avatar pet={p} />{p.petName}
                </Link>)}
              </div>
            </section>}
            <LetterMemoryPicker petId={petId} ko={ko} memorial={memorial}
              selected={draft.memories} expanded={draft.expanded}
              onExpand={expanded => update({ expanded })} onChange={memories => update({ memories })} />
            <section className={styles.section} aria-labelledby="tone-title">
              <h2 id="tone-title">{memorial ? (ko ? "편지 분위기 (선택)" : "Letter tone (optional)") :
                (ko ? "3. 편지의 분위기" : "3. Letter tone")}</h2>
              <div className={styles.tones}>
                {memoryLetterTones[mode].map(t => <button key={t.id} type="button"
                  aria-pressed={draft.tone === t.id} onClick={() => update({ tone: t.id })}>{t[lang]}</button>)}
              </div>
            </section>
            <section className={styles.section}>
              {memorial ? <label htmlFor="letter-message" className={styles.message}>{message}</label> :
                <button type="button" className={styles.toggle} aria-expanded={draft.messageOpen} aria-controls="letter-message"
                  onClick={() => update({ messageOpen: !draft.messageOpen })}>{message}<MdExpandMore size={20} /></button>}
              <textarea id="letter-message" aria-label={message} hidden={!draft.messageOpen}
                rows={memorial ? 2 : 3} maxLength={2000} value={draft.personalMessage}
                onChange={event => update({ personalMessage: event.target.value })}
                placeholder={memorial
                  ? (ko ? "예: 봄이 오니 함께 걸었던 벚꽃길이 생각나요." : "Spring reminds me of our walks under the blossoms.")
                  : (ko ? "예: 곧 다가오는 4주년 기념일에 맞춰 마음을 나누고 싶어요." : "Our fourth anniversary is coming up. I’d love a letter for that day.")} />
            </section>
            <section className={styles.section}>
              <p className={styles.notice}>{memorial
                ? (ko ? `${petName}의 추억과 기록을 바탕으로 AI가 작성하는 상상 창작 편지이며, 실제 소통이 아닙니다.`
                  : `AI imagines this letter from ${petName}’s records and memories. It is not actual communication.`)
                : (ko ? "프로필과 선택하신 사진, 추억을 바탕으로 AI가 작성하는 개인화된 상상 창작 편지입니다."
                  : "AI imagines this personal letter using the profile and any memories and photos you choose.")}</p>
              <label className={styles.consent}>
                <input required type="checkbox" checked={draft.consent === true} onChange={event => update({ consent: event.target.checked })} />
                <span>{ko ? "편지 생성을 위해 프로필, 선택한 추억과 사진, 메시지를 AI가 사용하는 데 동의합니다. (필수) " :
                  "I agree to AI use of the profile, selected memories, photos and message for this letter. (Required) "}
                  <Link href="/privacy-policy" target="_blank" className={styles.link}>{ko ? "개인정보 처리방침" : "Privacy policy"}</Link>
                </span>
              </label>
            </section>
          </fieldset>
          {status === "failed" && <p role="alert" className={styles.error}>{ko ?
            "편지를 만들지 못했어요. 선택한 추억과 작성 내용은 그대로예요. 다시 시도해 주세요." :
            "We couldn’t create the letter. Your selections and message are still here. Please try again."}</p>}
          {status === "limited" && <p role="alert" className={styles.error}>{ko ?
            "지금은 편지를 더 만들 수 없어요. 작성 내용은 그대로예요. 잠시 후 다시 시도해 주세요." :
            "You can’t create another letter just yet. Your selections and message are still here. Please try again later."}</p>}
          {unconfirmed && <p role="alert" className={styles.error}>{ko ? "편지 작성 상태를 확인할 수 없어요. 다시 확인해 주세요." :
            "We couldn’t confirm the letter’s status. Check again to resume."}</p>}
          <button className={styles.generate} type="submit" disabled={!ready || busy} aria-live="polite">
            <MdAutoAwesome size={18} />
            {busy ? (writing ? (ko ? "편지를 쓰고 있어요…" : "Writing your letter…") : (ko ? "작성 대기 중…" : "In the queue…"))
              : unconfirmed ? (ko ? "상태 다시 확인" : "Check status")
              : status === "failed" || status === "limited" ? (ko ? "다시 시도" : "Try again")
              : memorial ? (ko ? "추억으로 편지 쓰기" : "Generate letter from memories")
              : (ko ? "상상 편지 만들기" : "Generate letter")}
          </button>
        </form>
      </main>
    </div>
  </div>;
}
