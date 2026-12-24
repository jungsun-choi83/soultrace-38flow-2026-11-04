import { PersistentLetterUnavailable } from "@/components/persistent-letter-unavailable";
import { SoulTraceFlow } from "@/components/soul-trace-flow";
import { loadLetterArchiveState, loadPersistentLetterResult } from "@/lib/persistent-letter-result";
import { LetterResult } from "@/components/letter-result";
import { noIndexRobots } from "@/lib/site-url";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ETERNAL_BEAM_ACCESS_COOKIE, verifyEternalBeamAccessSession } from "@/lib/eternal-beam-access";

export const metadata: Metadata = {
  title: "편지",
  description: "저장된 Soul Trace 편지입니다.",
  robots: noIndexRobots,
};

export default async function LetterResultPage({ searchParams }: {
  searchParams: Promise<{ letterId?: string | string[] }>;
}) {
  const { letterId } = await searchParams;
  const saved = Array.isArray(letterId) ? null : await loadPersistentLetterResult(letterId);
  if (!saved) return <PersistentLetterUnavailable />;
  if (typeof letterId === "string" && saved.result.petId) {
    const state = await loadLetterArchiveState(letterId).catch(() => null);
    return <LetterResult key={letterId} result={saved.result} mode={saved.mode}
      petId={saved.result.petId} letterId={letterId} state={state} avatarUrl={saved.avatarUrl} />;
  }
  const cookieStore = await cookies();
  const hasEternalBeamAccess = await verifyEternalBeamAccessSession(cookieStore.get(ETERNAL_BEAM_ACCESS_COOKIE)?.value);
  return <SoulTraceFlow mode={saved.mode} initialResult={saved.result} hasEternalBeamAccess={hasEternalBeamAccess} />;
}
