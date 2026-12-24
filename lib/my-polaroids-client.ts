export type SavedSeasonalPolaroid = {
  source: "seasonal" | "free-trial";
  resultId: string;
  petId: string | null;
  petName: string;
  species: string;
  status: string;
  themeId: string;
  occasionId: string | null;
  costumeId: string;
  presentation?: "composition-v1";
  createdAt: string;
  aspectRatio?: "3:4" | "1:1" | "4:5";
};

export async function fetchMyPolaroids(signal?: AbortSignal, petId?: string | null): Promise<SavedSeasonalPolaroid[]> {
  const endpoint = petId ? `/api/my-polaroids?petId=${encodeURIComponent(petId)}` : "/api/my-polaroids";
  const response = await fetch(endpoint, {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal,
  });
  const body = await response.json().catch(() => null) as { results?: unknown; error?: unknown } | null;
  if (!response.ok) {
    const error = typeof body?.error === "string" ? body.error : "gallery_unavailable";
    throw new Error(error);
  }
  if (!Array.isArray(body?.results)) throw new Error("gallery_invalid_response");

  return body.results.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    if (petId && row.petId !== petId) return [];
    const source = row.source === "free-trial" ? "free-trial" : row.source === "seasonal" || row.source === undefined ? "seasonal" : null;
    const composition = source === "seasonal" && row.presentation === "composition-v1";
    if (
      !source ||
      typeof row.resultId !== "string" ||
      !(typeof row.petId === "string" || row.petId === null || row.petId === undefined) ||
      typeof row.petName !== "string" ||
      typeof row.species !== "string" ||
      typeof row.status !== "string" ||
      typeof row.themeId !== "string" ||
      !(typeof row.occasionId === "string" || row.occasionId === null || row.occasionId === undefined) ||
      typeof row.costumeId !== "string" ||
      typeof row.createdAt !== "string"
    ) return [];
    return [{
      resultId: row.resultId,
      source,
      petId: typeof row.petId === "string" ? row.petId : null,
      petName: row.petName,
      species: row.species,
      status: row.status,
      themeId: row.themeId,
      occasionId: typeof row.occasionId === "string" ? row.occasionId : null,
      costumeId: row.costumeId,
      ...(composition ? { presentation: "composition-v1" as const } : {}),
      createdAt: row.createdAt,
      ...(row.aspectRatio === "3:4" || row.aspectRatio === "1:1" || row.aspectRatio === "4:5" ? { aspectRatio: row.aspectRatio } : {}),
    }];
  });
}

export function myPolaroidImageUrl(resultId: string, source: SavedSeasonalPolaroid["source"]): string {
  return source === "free-trial"
    ? `/api/try/results/${encodeURIComponent(resultId)}`
    : `/api/account-result/seasonal-polaroid?resultId=${encodeURIComponent(resultId)}`;
}
