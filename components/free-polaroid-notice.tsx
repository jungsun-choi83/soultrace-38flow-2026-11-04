"use client";

import { useWithBack } from "@/components/storybook/story-back";
import { polaroidHrefFromArchive } from "@/lib/memory-library";
import Link from "next/link";
import { useEffect, useState } from "react";

export function FreePolaroidNotice({ petId }: { petId: string }) {
  const [remaining, setRemaining] = useState<number | null>(null);
  const withBack = useWithBack();

  useEffect(() => {
    let active = true;
    fetch(`/api/my/pets/${petId}/free-polaroid`)
      .then((response) => response.ok ? response.json() : null)
      .then((payload: { remaining?: number } | null) => {
        if (active && typeof payload?.remaining === "number") setRemaining(payload.remaining);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [petId]);

  if (remaining === null) return null;
  if (remaining > 0) {
    // A signed-in owner makes this pet's free Polaroid in the account's own flow,
    // never in the guest trial (/try), which would start a separate guest pet.
    return <Link href={withBack(polaroidHrefFromArchive(petId))} className="mt-3 block text-sm font-semibold tracking-[-0.03em] text-[#3f5c45] underline decoration-[#9BAA8D] underline-offset-4">우리아이 첫 폴라로이드 만들기</Link>;
  }
  return <Link href="/premium" className="mt-3 block text-sm font-semibold text-[#1e4d3a] underline decoration-[#9BAA8D] underline-offset-4">추가 콘텐츠 만들기</Link>;
}
