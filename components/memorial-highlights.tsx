"use client";

import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import {
  availableHighlightPeriods,
  buildMemorialHighlight,
  initialHighlightPeriod,
  memorialHighlightSlides,
  stableMemorialMusicIndex,
  type HighlightMedia,
  type MemorialHighlightSlide,
  type MemorialHighlightPeriod,
} from "@/lib/memorial-highlights";
import type { MemoryLibraryItem } from "@/lib/memory-library";

type Props = {
  petId: string;
  petName: string;
  today: string;
  lang: string;
  timeline: MemoryLibraryItem[];
  loading: boolean;
  loadError: boolean;
};

const MUSIC_PATTERNS = [
  [392, 440, 523.25, 440, 349.23, 392, 493.88, 392],
  [329.63, 392, 440, 392, 293.66, 349.23, 392, 349.23],
  [440, 523.25, 587.33, 523.25, 392, 440, 523.25, 440],
];

export function MemorialHighlights(props: Props) {
  const { petId, petName, today, lang, timeline, loading, loadError } = props;
  const ko = lang === "ko";
  const periods = useMemo(() => availableHighlightPeriods(timeline, today), [timeline, today]);
  const [period, setPeriod] = useState<MemorialHighlightPeriod>(() => initialHighlightPeriod(today));
  const [playing, setPlaying] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [muted, setMuted] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [outro, setOutro] = useState(false);
  const playerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<AudioPlayback | null>(null);

  const highlight = useMemo(() => buildMemorialHighlight(timeline, period), [timeline, period]);
  const slides = useMemo(() => memorialHighlightSlides(highlight.media), [highlight.media]);
  const selectedSlide = slides[slideIndex] ?? null;
  const [isFullscreen, setIsFullscreen] = useState(false);
  const title = highlightTitle(period, highlight.fallback, ko);
  const description = highlight.fallback
    ? (ko ? "어느 날의 기억이든, 마음속에 오래 머뭅니다." : "A memory from any day can stay with us for a lifetime.")
    : (ko ? "함께했던 순간을 천천히 다시 만나 보세요." : "Take a quiet look back at the moments you shared.");

  useEffect(() => {
    if (!playing || slides.length < 1) return;
    const delay = (selectedSlide?.seconds ?? 5.5) * 1000;
    const timer = window.setTimeout(() => {
      if (slideIndex >= slides.length - 1) {
        setPlaying(false);
        setOutro(true);
        suspendMusic(audioRef);
      } else {
        setSlideIndex((current) => current + 1);
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [playing, slideIndex, slides.length, selectedSlide?.seconds]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    for (const video of stage.querySelectorAll("video")) {
      if (playing) void video.play().catch(() => undefined);
      else video.pause();
    }
  }, [playing, slideIndex, outro]);

  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === playerRef.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  useEffect(() => {
    if (!isFullscreen || document.fullscreenElement) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isFullscreen]);

  useEffect(() => {
    return () => disposeMusic(audioRef);
  }, []);

  async function start() {
    if (!highlight.media.length) return;
    setOutro(false);
    if (!hasPlayed || outro) setSlideIndex(0);
    setHasPlayed(true);
    setPlaying(true);
    await resumeMusic(audioRef, stableMemorialMusicIndex(petId, period, MUSIC_PATTERNS.length), muted);
  }

  function pause() {
    setPlaying(false);
    suspendMusic(audioRef);
  }

  async function replay() {
    setSlideIndex(0);
    setOutro(false);
    setHasPlayed(true);
    setPlaying(true);
    await resumeMusic(audioRef, stableMemorialMusicIndex(petId, period, MUSIC_PATTERNS.length), muted, true);
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    setMusicMuted(audioRef, next);
  }

  async function fullscreen() {
    if (!playerRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    } else if (isFullscreen) {
      setIsFullscreen(false);
    } else if (playerRef.current.requestFullscreen) {
      await playerRef.current.requestFullscreen().catch(() => undefined);
    } else {
      setIsFullscreen(true);
    }
  }

  return (
    <section className="mt-8 rounded-[24px] border border-[#d6e2df] bg-[#eff3eb] px-4 py-4 sm:mt-10 sm:px-6 sm:py-5" aria-labelledby="memorial-highlights-title">
      <div>
        <p className="st-eyebrow">{ko ? "추모관의 기억" : "A MEMORIAL COLLECTION"}</p>
        <h2 id="memorial-highlights-title" className="st-headline mt-1 text-2xl text-[#163e2e]">
          {ko ? "기억하고 싶은 순간들" : "Moments to remember"}
        </h2>
        <p className="mt-1 text-sm leading-6 text-[color:var(--st-text-soft)]">
          {ko ? "어떤 순간은 오래도록 우리 곁에 머뭅니다." : "Some moments stay with us forever."}
        </p>
      </div>

      <label className="mt-4 block">
        <span className="sr-only">{ko ? "다시 볼 기억 선택" : "Choose a highlight to revisit"}</span>
        <select
          value={`${period.kind}:${period.key}`}
          onChange={(event) => {
            const [kind, key] = event.target.value.split(":");
            if ((kind === "month" || kind === "year") && key) {
              setPeriod({ kind, key });
              setSlideIndex(0);
              setPlaying(false);
              setOutro(false);
              suspendMusic(audioRef);
              if (audioRef.current) audioRef.current.step = 0;
            }
          }}
          className="min-h-11 w-full rounded-xl border border-[#d3ddd2] bg-white/75 px-3 text-sm text-[#315c4d]"
          disabled={loading || periods.length < 2}
        >
          {periods.map((item) => (
            <option key={`${item.kind}:${item.key}`} value={`${item.kind}:${item.key}`}>
              {periodOptionLabel(item, ko)}
            </option>
          ))}
        </select>
      </label>

      {loading ? (
        <div className="mt-4 aspect-[16/10] animate-pulse rounded-2xl bg-[#dfe8de]" aria-label={ko ? "기억을 불러오는 중" : "Loading memories"} />
      ) : loadError ? (
        <p className="mt-4 rounded-2xl border border-[#d6e2df] bg-white/60 px-4 py-5 text-sm leading-6 text-[color:var(--st-text-soft)]">
          {ko ? "기억을 불러오지 못했어요. 잠시 후 다시 찾아 주세요." : "These memories could not be opened just now. Please try again in a little while."}
        </p>
      ) : highlight.media.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-[#d6e2df] bg-white/60 px-4 py-5">
          <p className="st-headline text-lg text-[#315c4d]">{ko ? "마음속 기억은 늘 그 자리에 있어요." : "Your love is remembered here."}</p>
          <p className="mt-1 text-sm leading-6 text-[color:var(--st-text-soft)]">
            {ko ? "아직 이 공간에 간직한 사진이나 영상은 없지만, 함께한 마음은 그대로예요." : "There are no saved photos or videos here yet. The love you shared is still with you."}
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 flex items-end justify-between gap-3">
            <div>
              <h3 className="st-headline text-xl text-[#315c4d]">{title}</h3>
              <p className="mt-1 text-xs leading-5 text-[color:var(--st-text-soft)]">{description}</p>
            </div>
            <span aria-hidden="true" className="pb-1 text-xl text-[#8d8069]">♡</span>
          </div>

          <div ref={playerRef} className={`mt-3 ${isFullscreen ? "fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col justify-center gap-3 bg-[#253b36] p-3 sm:p-6" : ""}`}>
          <div ref={stageRef} className={`relative aspect-[16/10] overflow-hidden rounded-2xl bg-[#253b36] shadow-[0_14px_32px_-20px_rgba(22,62,46,0.8)] ${isFullscreen ? "min-h-0 flex-1 aspect-auto w-full rounded-none" : ""}`}>
            {outro ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_center,#55695a_0%,#263b35_70%)] px-7 text-center text-[#f8f3e8]">
                <span aria-hidden="true" className="text-3xl">♡</span>
                <p className="st-headline mt-3 text-2xl">{ko ? "어떤 순간은 영원히 마음에 남아요." : "Some moments stay with us forever."}</p>
              </div>
            ) : selectedSlide ? (
              <SlideFrame
                key={`${period.kind}:${period.key}:${slideIndex}`}
                slide={selectedSlide}
                media={selectedSlide.media}
                petName={petName}
                ko={ko}
                playing={playing}
                openingMessage={slideIndex === 0 && playing ? (ko ? "늘 마음에 간직하며" : "Held close, always") : null}
              />
            ) : null}
            {!playing && !outro ? (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-4 pb-4 pt-12 text-sm text-white">
                {ko ? "함께했던 날들을 천천히 다시 만나 보세요." : "Take a quiet moment with the days you shared."}
              </div>
            ) : null}
          </div>

          <div className={`grid grid-cols-4 gap-1.5 ${isFullscreen ? "mx-auto w-full max-w-md" : "mt-3"}`} aria-label={ko ? "재생 컨트롤" : "Playback controls"}>
            <ControlButton label={playing ? (ko ? "일시정지" : "Pause") : (ko ? "재생" : "Play")} onClick={playing ? pause : start}>
              {playing ? "Ⅱ" : "▶"}
            </ControlButton>
            <ControlButton label={ko ? "다시 재생" : "Replay"} onClick={replay}>↻</ControlButton>
            <ControlButton label={muted ? (ko ? "음악 켜기" : "Unmute") : (ko ? "음악 끄기" : "Mute")} onClick={toggleMute}>
              {muted ? "♪̸" : "♪"}
            </ControlButton>
            <ControlButton label={isFullscreen ? (ko ? "전체 화면 닫기" : "Exit fullscreen") : (ko ? "전체 화면" : "Fullscreen")} onClick={() => void fullscreen()}>⛶</ControlButton>
          </div>
          </div>
        </>
      )}
    </section>
  );
}

function SlideFrame({ slide, media, petName, ko, playing, openingMessage }: {
  slide: MemorialHighlightSlide;
  media: HighlightMedia[];
  petName: string;
  ko: boolean;
  playing: boolean;
  openingMessage: string | null;
}) {
  if (slide.layout === "pair" || slide.layout === "collage") {
    return (
      <div className={`memorial-slide-enter absolute inset-0 p-3 ${slide.layout === "pair" ? "grid grid-cols-2 gap-2" : ""}`}>
        {media.map((item, index) => (
          <MediaTile key={item.assetId} item={item} index={index} petName={petName} ko={ko} playing={playing}
            className={slide.layout === "collage" ? collageClass(index) : "h-full min-h-0"} />
        ))}
        {openingMessage ? <OpeningMessage text={openingMessage} /> : null}
      </div>
    );
  }
  if (slide.layout === "scrapbook") {
    return (
      <div className="memorial-slide-enter absolute inset-0 flex items-center justify-center bg-[radial-gradient(ellipse_at_center,#63776b_0%,#293c36_75%)] p-6">
        <div className="w-[68%] rotate-[-2deg] rounded-md bg-[#f8f3e8] p-2 pb-8 shadow-xl">
          <MediaTile item={media[0]} index={0} petName={petName} ko={ko} playing={playing} className="aspect-[4/3]" />
          <p className="st-pen mt-2 text-center text-sm text-[#6d695e]">{ko ? "마음에 간직한 하루" : "A day held close"}</p>
        </div>
        {openingMessage ? <OpeningMessage text={openingMessage} /> : null}
      </div>
    );
  }
  return (
    <div className="memorial-slide-enter absolute inset-0">
      <MediaTile item={media[0]} index={0} petName={petName} ko={ko} playing={playing} className="h-full w-full" />
      {openingMessage ? <OpeningMessage text={openingMessage} /> : null}
    </div>
  );
}

function MediaTile({ item, index, petName, ko, playing, className }: {
  item: HighlightMedia;
  index: number;
  petName: string;
  ko: boolean;
  playing: boolean;
  className: string;
}) {
  const label = item.title || (ko ? `${petName}와 함께한 기억` : `A memory with ${petName}`);
  const animation = playing ? `memorial-gentle-zoom-${index % 2}` : "";
  return (
    <div className={`relative overflow-hidden rounded-xl bg-[#344a43] ${className}`}>
      {item.contentType.startsWith("video/") ? (
        // Playback starts only after the user presses Play; the soundtrack carries the audio.
        <video src={item.url} poster={item.posterUrl} muted playsInline preload="metadata" autoPlay={playing} className={`h-full w-full object-cover ${animation}`} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.displayUrl ?? item.thumbUrl ?? item.url} alt={label} className={`h-full w-full object-cover ${animation}`} loading={index === 0 ? "eager" : "lazy"} decoding="async" />
      )}
    </div>
  );
}

function OpeningMessage({ text }: { text: string }) {
  return <p className="absolute left-5 top-5 rounded-full bg-black/35 px-3 py-1.5 text-xs tracking-wide text-white backdrop-blur-sm">{text}</p>;
}

function ControlButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex min-h-11 items-center justify-center rounded-xl border border-[#cfdbd1] bg-white/75 text-lg text-[#315c4d] transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526c55]">
      {children}
    </button>
  );
}

function collageClass(index: number): string {
  return [
    "absolute left-[7%] top-[8%] h-[54%] w-[53%] rotate-[-4deg]",
    "absolute right-[7%] top-[12%] h-[43%] w-[39%] rotate-[4deg]",
    "absolute bottom-[7%] left-[17%] h-[42%] w-[45%] rotate-[2deg]",
    "absolute bottom-[8%] right-[8%] h-[34%] w-[31%] rotate-[-3deg]",
  ][index % 4];
}

function highlightTitle(period: MemorialHighlightPeriod, fallback: boolean, ko: boolean): string {
  if (fallback) return ko ? "언제나 기억할게요" : "Always remembered";
  if (period.kind === "year") return ko ? `${period.key}년, 마음에 새기며` : `${period.key}, remembered`;
  const date = new Date(`${period.key}-01T00:00:00Z`);
  const month = new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", { month: "long", timeZone: "UTC" }).format(date);
  return ko ? `${Number(period.key.slice(5))}월, 마음에 새기며` : `${month}, remembered`;
}

function periodOptionLabel(period: MemorialHighlightPeriod, ko: boolean): string {
  return period.kind === "year"
    ? (ko ? `${period.key}년의 기억` : `${period.key} · A year remembered`)
    : highlightTitle(period, false, ko);
}

type AudioPlayback = { context: AudioContext; gain: GainNode; timer: number | null; step: number };

async function resumeMusic(ref: MutableRefObject<AudioPlayback | null>, index: number, muted: boolean, restart = false) {
  const AudioContextCtor = window.AudioContext;
  if (!AudioContextCtor) return;
  try {
    if (!ref.current) {
      const context = new AudioContextCtor();
      const gain = context.createGain();
      gain.gain.value = muted ? 0 : 0.075;
      gain.connect(context.destination);
      ref.current = { context, gain, timer: null, step: 0 };
    }
    const playback = ref.current;
    if (restart) playback.step = 0;
    if (playback.timer === null) {
      const pattern = MUSIC_PATTERNS[index % MUSIC_PATTERNS.length];
      playback.timer = window.setInterval(() => playSoftNote(playback, pattern), 820);
      playSoftNote(playback, pattern);
    }
    await playback.context.resume();
    playback.gain.gain.setTargetAtTime(muted ? 0 : 0.075, playback.context.currentTime, 0.18);
  } catch {
    // If audio is unavailable, the visual remembrance still plays.
  }
}

function playSoftNote(playback: AudioPlayback, pattern: number[]) {
  const { context, gain } = playback;
  const now = context.currentTime;
  const frequency = pattern[playback.step % pattern.length];
  playback.step += 1;
  for (const [hz, volume, type] of [[frequency, 0.16, "sine"], [frequency / 2, 0.045, "triangle"]] as const) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(hz, now);
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(volume, now + 0.08);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);
    oscillator.connect(envelope);
    envelope.connect(gain);
    oscillator.start(now);
    oscillator.stop(now + 1.3);
  }
}

function suspendMusic(ref: MutableRefObject<AudioPlayback | null>) {
  const playback = ref.current;
  if (!playback) return;
  if (playback.timer !== null) window.clearInterval(playback.timer);
  playback.timer = null;
  void playback.context.suspend().catch(() => undefined);
}

function disposeMusic(ref: MutableRefObject<AudioPlayback | null>) {
  const playback = ref.current;
  if (!playback) return;
  if (playback.timer !== null) window.clearInterval(playback.timer);
  void playback.context.close().catch(() => undefined);
}

function setMusicMuted(ref: MutableRefObject<AudioPlayback | null>, muted: boolean) {
  const playback = ref.current;
  if (!playback) return;
  playback.gain.gain.setTargetAtTime(muted ? 0 : 0.075, playback.context.currentTime, 0.12);
}

