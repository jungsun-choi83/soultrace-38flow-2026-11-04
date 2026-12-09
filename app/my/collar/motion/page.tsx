import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CollarStudioRoute } from "@/components/collar-studio";
import { collarStudioPet } from "@/lib/collar-route-pet";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "움직이는 사진 설정",
  robots: noIndexRobots,
};

export default async function CollarMotionPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const pet = await collarStudioPet(params);
  const rawEntry = params.entry;
  const rawAsset = params.asset;
  const entryId = Array.isArray(rawEntry) ? rawEntry[0] : rawEntry;
  const assetId = Array.isArray(rawAsset) ? rawAsset[0] : rawAsset;
  const archivePhoto = pet && entryId && assetId && isUuid(entryId) && isUuid(assetId)
    ? { entryId, assetId }
    : null;
  return <CollarStudioRoute step="motion" pet={pet} archivePhoto={archivePhoto} />;
}
