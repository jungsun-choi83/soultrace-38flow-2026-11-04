import "server-only";
import { createSupabaseServerClient } from "./supabase-server";

export function missingLetterArchiveColumns(error: { code?: string; message: string }) {
  return ["42703", "PGRST204"].includes(error.code ?? "") && /letter_tone|letter_archived_at/.test(error.message);
}

/** Call only with letters already selected through the owner's session. */
export async function readLetterArchiveStates(letterIds: string[]) {
  if (!letterIds.length) return [];
  const db = createSupabaseServerClient();
  if (!db) throw new Error("storage_unavailable");
  const rows: Array<{ letter_id: string; letter_tone: string | null; letter_archived_at: string | null }> = [];
  for (let offset = 0; offset < letterIds.length; offset += 100) {
    const { data, error } = await db.from("soul_trace_profiles")
      .select("letter_id,letter_tone,letter_archived_at").in("letter_id", letterIds.slice(offset, offset + 100));
    if (error) {
      if (missingLetterArchiveColumns(error)) return [];
      throw new Error("letter_archive_unavailable");
    }
    rows.push(...data);
  }
  return rows;
}

export async function visibleArchiveLetters<T extends { letter_id: string }>(letters: T[]) {
  const states = await readLetterArchiveStates(letters.map(letter => letter.letter_id));
  const drafts = new Set(states.filter(row => row.letter_tone && !row.letter_archived_at).map(row => row.letter_id));
  return letters.filter(letter => !drafts.has(letter.letter_id));
}
