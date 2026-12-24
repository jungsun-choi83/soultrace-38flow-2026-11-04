import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CollarStudioRoute } from "@/components/collar-studio";
import { collarStudioPet } from "@/lib/collar-route-pet";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "목걸이로 보내기",
  robots: noIndexRobots,
};

export default async function CollarSendPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const pet = await collarStudioPet(params);
  const rawResult = params.result;
  const result = Array.isArray(rawResult) ? rawResult[0] : rawResult;
  return <CollarStudioRoute step="send" pet={pet} result={result ?? null} />;
}
