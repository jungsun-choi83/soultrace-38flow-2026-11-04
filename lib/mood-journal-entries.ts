/**
 * Mood Journal entries saved in the pet timeline, before the private journal tables.
 * They are read and deleted where they are; nothing is copied or moved.
 *
 * An entry counts as journal when it carries the durable classification
 * (pet_timeline_private_entries), or, where that migration is not applied yet,
 * the journal title. Every query uses the caller's own session and owner filters.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { MOOD_JOURNAL_TITLE } from "@/lib/memory-library";
import { derivedPathsFor, posterPathFor } from "@/lib/memory-media";
import { forgetSignedMedia } from "@/lib/memory-media-server";

const MISSING_TABLE = ["PGRST205", "42P01"];
/** PGRST200: the classification table does not exist, so it cannot be joined. */
const NOT_CLASSIFIED_YET = ["PGRST200", ...MISSING_TABLE];

export type TimelineJournalRow = { entry_id: string; story: string; created_at: string };

type Row = { entry_id: string; title: string | null; story: string | null; created_at: string };

export async function readTimelineJournal(
  db: SupabaseClient,
  ownerId: string,
  petId: string,
  entryId?: string,
): Promise<{ rows: TimelineJournalRow[]; errorCode: string | null }> {
  const read = (columns: string) => {
    const query = db.from("pet_timeline_entries").select(columns).eq("owner_user_id", ownerId).eq("pet_id", petId);
    return entryId ? query.eq("entry_id", entryId) : query;
  };
  const [titled, classified] = await Promise.all([
    read("entry_id, title, story, created_at").eq("kind", "text").eq("title", MOOD_JOURNAL_TITLE),
    // Finds entries that were renamed or changed kind after being classified.
    read("entry_id, title, story, created_at, pet_timeline_private_entries!inner(entry_id)"),
  ]);
  if (titled.error) {
    if (MISSING_TABLE.includes(titled.error.code)) return { rows: [], errorCode: null };
    return { rows: [], errorCode: titled.error.code || "read_failed" };
  }
  if (classified.error && !NOT_CLASSIFIED_YET.includes(classified.error.code)) {
    return { rows: [], errorCode: classified.error.code || "read_failed" };
  }

  const found = new Map<string, TimelineJournalRow>();
  for (const row of [...(titled.data ?? []), ...(classified.data ?? [])] as unknown as Row[]) {
    // A renamed entry may have been turned into a kind without a story.
    found.set(row.entry_id, { entry_id: row.entry_id, story: row.story ?? row.title ?? "", created_at: row.created_at });
  }
  return { rows: [...found.values()], errorCode: null };
}

/** One list, newest first. An ID present in both places is shown once, from the journal table. */
export function mergeJournalEntries<T extends { entryId: string; createdAt: string }>(journal: T[], timeline: T[]): T[] {
  const ids = new Set(journal.map((entry) => entry.entryId));
  return [...journal, ...timeline.filter((entry) => !ids.has(entry.entryId))]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** Deletes one timeline journal entry at its owner's request, with any media attached to it. */
export async function deleteTimelineJournalEntry(
  db: SupabaseClient,
  ownerId: string,
  petId: string,
  entryId: string,
): Promise<{ status: "deleted"; cleanupPending: boolean } | { status: "not_found" } | { status: "failed"; code?: string }> {
  // Ordinary memories must not be deletable through the journal.
  const journal = await readTimelineJournal(db, ownerId, petId, entryId);
  if (journal.errorCode) return { status: "failed", code: journal.errorCode };
  if (!journal.rows.length) return { status: "not_found" };

  const assets = await db.from("pet_timeline_assets").select("storage_bucket, storage_path")
    .eq("entry_id", entryId).eq("owner_user_id", ownerId).eq("pet_id", petId);
  if (assets.error && !MISSING_TABLE.includes(assets.error.code)) return { status: "failed", code: assets.error.code };

  const deleted = await db.from("pet_timeline_entries").delete()
    .eq("entry_id", entryId).eq("owner_user_id", ownerId).eq("pet_id", petId).select("entry_id");
  if (deleted.error) return { status: "failed", code: deleted.error.code };
  if (!deleted.data?.length) return { status: "not_found" };

  const pathsIn = (bucket: string) => (assets.data ?? [])
    .filter((asset) => asset.storage_bucket === bucket)
    .map((asset) => asset.storage_path as string);
  const photos = pathsIn("life-archive-photos");
  const videos = pathsIn("life-archive-videos");
  const photoFiles = [...photos, ...derivedPathsFor(photos), ...videos.map(posterPathFor)];
  let cleanupPending = false;
  for (const [bucket, paths] of [["life-archive-photos", photoFiles], ["life-archive-videos", videos]] as const) {
    if (!paths.length) continue;
    const removed = await db.storage.from(bucket).remove(paths);
    if (removed.error) cleanupPending = true;
    forgetSignedMedia(ownerId, bucket, paths);
  }
  return { status: "deleted", cleanupPending };
}
