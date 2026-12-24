import { SoulTraceFlow } from "@/components/soul-trace-flow";
import { MemoryLetterEntry } from "@/components/memory-letter-entry";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import { parseServiceChannel } from "@/lib/service-channel";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ETERNAL_BEAM_ACCESS_COOKIE, verifyEternalBeamAccessSession } from "@/lib/eternal-beam-access";
import { redirectLetterToPetStatus } from "@/lib/letter-route-guard";

export const metadata: Metadata = {
  title: "지금 곁에 있는 아이, 오늘의 편지",
  description: "오늘 하루 아이가 무슨 생각을 했는지, 아이의 목소리로 들어보세요.",
  alternates: { canonical: "/living" },
};

export default async function LivingPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  if (isPetFirstArchiveEnabled() && !parseServiceChannel(params.ch) && !params.p) {
    return <MemoryLetterEntry mode="living" params={params} />;
  }
  await redirectLetterToPetStatus("living", params);
  const initialServiceChannel = parseServiceChannel(params.ch);
  const initialPetId = typeof params.petId === "string" ? params.petId : null;
  const cookieStore = await cookies();
  const hasEternalBeamAccess = await verifyEternalBeamAccessSession(cookieStore.get(ETERNAL_BEAM_ACCESS_COOKIE)?.value);

  return <SoulTraceFlow mode="living" initialServiceChannel={initialServiceChannel} initialPetId={initialPetId} hasEternalBeamAccess={hasEternalBeamAccess} />;
}
