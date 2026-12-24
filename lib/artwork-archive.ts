import type { SavedSeasonalPolaroid } from "./my-polaroids-client";

export type SavedLetter = {
  petId: string;
  submissionId: string;
  letterId?: string | null;
  title: string | null;
  content: string;
  createdAt: string;
};
export type Creation =
  | { kind: "letter"; key: string; item: SavedLetter }
  | { kind: "polaroid"; key: string; item: SavedSeasonalPolaroid };

export function archiveItems(petId: string, letters: SavedLetter[], photos: SavedSeasonalPolaroid[]) {
  const entries = new Map<string, Creation>();
  for (const item of letters) {
    if (item.petId !== petId || !item.submissionId || !item.content?.trim()) continue;
    const key = "letter:" + item.submissionId;
    entries.set(key, { kind: "letter", key, item });
  }
  for (const item of photos) {
    if (item.petId !== petId || !item.resultId) continue;
    const key = item.source + ":" + item.resultId;
    entries.set(key, { kind: "polaroid", key, item });
  }
  return [...entries.values()].sort((a, b) => Date.parse(b.item.createdAt) - Date.parse(a.item.createdAt));
}

export function resolveArtwork(entries: Creation[], id: string) {
  const matches = entries.filter(entry => entry.kind === "polaroid" &&
    (entry.key === id || entry.item.resultId === id));
  return matches.length === 1 && matches[0].kind === "polaroid" ? matches[0].item : null;
}
