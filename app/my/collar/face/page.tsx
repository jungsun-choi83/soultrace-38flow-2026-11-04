import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CollarStudioRoute } from "@/components/collar-studio";
import { collarStudioPet } from "@/lib/collar-route-pet";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";

export const metadata: Metadata = {
  title: "목걸이 페이스 고르기",
  robots: noIndexRobots,
};

export default async function CollarFacePage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const pet = await collarStudioPet(params);
  const rawEntry = params.entry;
  const rawAsset = params.asset;
  const rawPolaroid = params.polaroid ?? params.draftPolaroid;
  const rawDraftEntry = params.draftEntry;
  const rawDraftAsset = params.draftAsset;
  const entryId = Array.isArray(rawEntry) ? rawEntry[0] : rawEntry;
  const assetId = Array.isArray(rawAsset) ? rawAsset[0] : rawAsset;
  const polaroidValue = Array.isArray(rawPolaroid) ? rawPolaroid[0] : rawPolaroid;
  const draftEntryId = Array.isArray(rawDraftEntry) ? rawDraftEntry[0] : rawDraftEntry;
  const draftAssetId = Array.isArray(rawDraftAsset) ? rawDraftAsset[0] : rawDraftAsset;
  const polaroidResultId = polaroidValue && isUuid(polaroidValue) ? polaroidValue : null;
  const draftArchivePhoto = draftEntryId && draftAssetId && isUuid(draftEntryId) && isUuid(draftAssetId)
    ? { entryId: draftEntryId, assetId: draftAssetId }
    : null;
  const archivePhoto = pet && entryId && assetId && isUuid(entryId) && isUuid(assetId)
    ? { entryId, assetId }
    : null;
  return <CollarStudioRoute step="face" pet={pet} archivePhoto={archivePhoto} draftArchivePhoto={draftArchivePhoto} polaroidResultId={polaroidResultId} />;
}
