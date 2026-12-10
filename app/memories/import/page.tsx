import { memoryRecordHref } from "@/lib/memory-library";
import { isUuid } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import { redirect } from "next/navigation";

export default async function MemoryImportAlias({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  redirect(await memoryTarget(await searchParams, "compose"));
}

async function memoryTarget(params: ServerSearchParams, hash: string) {
  const raw = params.pet;
  const pet = Array.isArray(raw) ? raw[0] : raw;
  // Importing is "Keep today's memory": the pet's recording screen.
  return pet && isUuid(pet) ? (hash === "compose" ? memoryRecordHref(pet) : `/memories?pet=${encodeURIComponent(pet)}#${hash}`) : "/memories";
}
