"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isAiGenerationUnconfirmedError, pollAiGenerationResult, POLL_TIMEOUT_MESSAGE } from "@/lib/ai-generation-polling";
import { memoryLetterTones, type LetterMemory, type MemoryLetterRequest } from "@/lib/memory-letter";
import { isUuid } from "@/lib/pet-first-archive";

type Draft = {
  tone: MemoryLetterRequest["tone"];
  personalMessage: string;
  memories: LetterMemory[];
  consent: boolean;
  expanded: boolean;
  messageOpen: boolean;
};

/** `id` names the letter being asked for. It is replaced only once that letter has arrived. */
type Attempt = { id?: string; turn: number };

function readAttempt(key: string): Attempt {
  try {
    const { id, turn } = JSON.parse(sessionStorage.getItem(key) ?? "{}") as Partial<Attempt>;
    return { id: typeof id === "string" && isUuid(id) ? id : undefined, turn: Number.isInteger(turn) && turn! >= 0 ? turn! % 1000 : 0 };
  } catch {
    return { turn: 0 };
  }
}

type Context = Pick<MemoryLetterRequest, "mode" | "petId" | "locale"> & { owner: string; email: string };

function store(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch { /* State still works when browser storage is disabled. */ }
}

function completedLetterId(data: Record<string, unknown>, petId: string) {
  if (data.persistenceFailed || data.petId !== petId || typeof data.letterId !== "string" || !isUuid(data.letterId) ||
      typeof data.letter !== "string" || !data.letter.trim() || !Array.isArray(data.personalityTags)) {
    throw new Error("letter_unavailable");
  }
  return data.letterId;
}

export function useMemoryLetter({ mode, petId, locale, owner, email }: Context) {
  const key = ["letter", 2, owner, mode, petId].join(":");
  const pendingKey = key + ":pending";
  const attemptKey = key + ":attempt";
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>({
    tone: memoryLetterTones[mode][0].id, personalMessage: "", memories: [],
    consent: false, expanded: false, messageOpen: mode === "memorial",
  });
  const [ready, setReady] = useState(false);
  const [job, setJob] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "writing" | "queued" | "failed" | "limited" | "unconfirmed">("idle");
  const sending = useRef(false);
  const active = useRef(false);
  const attempt = useRef<Attempt>({ turn: 0 });

  const showResult = useCallback((data: Record<string, unknown>) => {
    const letterId = completedLetterId(data, petId);
    store("soultrace:letter-tone:" + letterId, draft.tone);
    store(pendingKey, null);
    // The next request is a new letter, even when nothing in the form changes.
    attempt.current = { turn: (attempt.current.turn + 1) % 1000 };
    store(attemptKey, JSON.stringify(attempt.current));
    sending.current = false;
    setJob(null);
    setStatus("idle");
    router.push("/letter-result?letterId=" + letterId);
  }, [attemptKey, draft.tone, pendingKey, petId, router]);

  useEffect(() => {
    active.current = true;
    attempt.current = readAttempt(attemptKey);
    try {
      const pending = sessionStorage.getItem(pendingKey);
      if (pending && /^[a-f0-9]{64}$/i.test(pending)) {
        setJob(pending);
        setStatus("queued");
      }
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as Draft | null;
      if (saved && memoryLetterTones[mode].some(t => t.id === saved.tone) &&
          typeof saved.personalMessage === "string" && Array.isArray(saved.memories) &&
          saved.memories.every(m => m && typeof m.entryId === "string" && Array.isArray(m.photoIds))) {
        setDraft(saved);
      }
    } catch { /* Keep the empty form if the draft cannot be read. */ }
    setReady(true);
    return () => { active.current = false; };
  }, [attemptKey, key, mode, pendingKey]);

  function update(patch: Partial<Draft>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    store(key, JSON.stringify(next));
  }

  const paused = status === "unconfirmed";
  useEffect(() => {
    if (!job || paused) return;
    const controller = new AbortController();
    const { signal } = controller;
    void pollAiGenerationResult({
      kind: "letter", jobId: job, email,
      onStatus: state => { if (!signal.aborted) setStatus(state === "queued" ? "queued" : "writing"); },
      fetchImpl: (url, init) => fetch(url, { ...init, signal }),
      sleep: async ms => {
        if (signal.aborted) throw new Error("stopped");
        await new Promise(resolve => setTimeout(resolve, ms));
        if (signal.aborted) throw new Error("stopped");
      },
    }).then(data => {
      if (signal.aborted) return;
      showResult(data);
    }).catch(error => {
      if (signal.aborted) return;
      if (isAiGenerationUnconfirmedError(error) || error?.message === POLL_TIMEOUT_MESSAGE) {
        setStatus("unconfirmed");
        return;
      }
      store(pendingKey, null);
      setJob(null);
      setStatus("failed");
    });
    return () => controller.abort();
  }, [job, paused, email, pendingKey, showResult]);

  async function generate() {
    if (job) {
      if (paused) setStatus("queued");
      return;
    }
    if (!ready || sending.current || draft.consent !== true) return;
    sending.current = true;
    setStatus("writing");
    attempt.current.id ??= globalThis.crypto?.randomUUID?.();
    store(attemptKey, JSON.stringify(attempt.current));
    const body: MemoryLetterRequest = {
      version: 2, petId, locale, mode, privacyConsent: true, tone: draft.tone,
      memories: draft.memories, personalMessage: draft.personalMessage.trim() || undefined,
      attemptId: attempt.current.id, turn: attempt.current.turn,
    };
    try {
      const response = await fetch("/api/generate-letter", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (response.status === 429) {
        sending.current = false;
        if (active.current) setStatus("limited");
        return;
      }
      if (!response.ok) throw new Error("generation_failed");
      const data = await response.json();
      if (response.status === 202) {
        if (typeof data.jobId !== "string" || !/^[a-f0-9]{64}$/i.test(data.jobId)) throw new Error("missing_job");
        store(pendingKey, data.jobId);
        if (active.current) {
          setStatus("queued");
          setJob(data.jobId);
          sending.current = false;
        }
      } else if (active.current) {
        showResult(data);
      }
    } catch {
      sending.current = false;
      if (active.current) setStatus("failed");
    }
  }

  return { draft, update, ready, generate, status, busy: status === "queued" || status === "writing" };
}
