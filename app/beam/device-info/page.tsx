import { notFound, redirect } from "next/navigation";
import { singleParam, withBack } from "@/lib/back-link";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";

export default async function BeamDeviceInfoPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const rawPet = Array.isArray(params.pet) ? params.pet[0] : params.pet;
  if (rawPet && !isUuid(rawPet)) notFound();
  const target = rawPet ? `/beam-scene?pet=${encodeURIComponent(rawPet)}&stage=intro` : "/beam-scene?stage=intro";
  redirect(withBack(target, singleParam(params.back)));
}
