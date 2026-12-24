import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { isMissingRelationError } from "@/lib/pet-first-archive";
import { privateJson } from "@/lib/pet-first-archive-server";

export const dynamic = "force-dynamic";

type ExportError = { code?: string; message?: string };
type ExportResult = { data: unknown; error: ExportError | null };
type ExportQuery = PromiseLike<ExportResult> & {
  select(columns: string): ExportQuery;
  eq(column: string, value: string): ExportQuery;
  ilike(column: string, value: string): ExportQuery;
  in(column: string, values: string[]): ExportQuery;
  order(column: string, options: { ascending: boolean }): ExportQuery;
  range(from: number, to: number): ExportQuery;
};
type ExportClient = { from(table: string): ExportQuery };
type Filter = { column: string; value: string };
type SetFilter = { column: string; values: string[] };

const PAGE_SIZE = 500;

async function readRows(
  db: ExportClient,
  table: string,
  filters: Filter[],
  orderBy: string,
  setFilters: SetFilter[] = [],
  caseInsensitive: Filter[] = [],
): Promise<{ rows: Record<string, unknown>[]; missing: boolean }> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = db.from(table).select("*");
    for (const filter of filters) query = query.eq(filter.column, filter.value);
    for (const filter of caseInsensitive) query = query.ilike(filter.column, filter.value);
    for (const filter of setFilters) {
      if (!filter.values.length) return { rows, missing: false };
      query = query.in(filter.column, filter.values);
    }
    const { data, error } = await query.order(orderBy, { ascending: true }).range(from, from + PAGE_SIZE - 1);
    if (error) {
      if (isMissingRelationError(error.code)) return { rows, missing: true };
      throw new Error(`${table}:${error.code ?? "query_failed"}`);
    }
    const page = Array.isArray(data)
      ? data.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
      : [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return { rows, missing: false };
  }
}

function exactIlike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

export async function GET() {
  const auth = await createSupabaseAuthServerClient();
  const user = auth ? (await auth.auth.getUser()).data.user : null;
  if (!auth || !user) return privateJson({ error: "authentication_required" }, 401);

  const db = auth as unknown as ExportClient;
  const unavailableSections: string[] = [];
  try {
    const [ownerResult, petsResult] = await Promise.all([
      readRows(db, "soul_trace_owners", [{ column: "user_id", value: user.id }], "user_id"),
      readRows(db, "soul_trace_pets", [{ column: "owner_user_id", value: user.id }], "created_at"),
    ]);
    if (ownerResult.missing || petsResult.missing) {
      console.error("[account-export] required account tables unavailable");
      return privateJson({ error: "export_unavailable" }, 503);
    }
    const pets = petsResult.rows;
    const petIds = pets.map((pet) => pet.pet_id).filter((id): id is string => typeof id === "string");
    const ownedAndPetScoped = (table: string, orderBy: string) => petIds.length
      ? readRows(db, table, [{ column: "owner_user_id", value: user.id }], orderBy, [{ column: "pet_id", values: petIds }])
      : Promise.resolve({ rows: [], missing: false });
    const ownerScoped = (table: string, orderBy: string) => readRows(
      db,
      table,
      [{ column: "owner_user_id", value: user.id }],
      orderBy,
    );

    // The journal tables hide entries of pets that are no longer memorial. An owner's
    // export must still include them, so it reads through an owner-only function.
    const journalRecords = (async () => {
      const { data, error } = await auth.rpc("export_my_mood_journal");
      if (!error) {
        const found = data as { entries: Record<string, unknown>[]; attachments: Record<string, unknown>[] };
        return [{ rows: found.entries, missing: false }, { rows: found.attachments, missing: false }] as const;
      }
      if (error.code !== "PGRST202" && error.code !== "42883") {
        throw new Error(`export_my_mood_journal:${error.code ?? "query_failed"}`);
      }
      // The function is not installed yet: read what the tables allow.
      return Promise.all([
        ownedAndPetScoped("pet_mood_journal", "entry_id"),
        ownedAndPetScoped("pet_mood_journal_attachments", "attachment_id"),
      ]);
    })();

    const [timelineEntries, timelineAssets, archiveMemories, photoMoments, archiveVideos,
      submissions, polaroids, [moodJournal, moodJournalAttachments], beamScenes, walks, walkActivity, collarDevices,
      collarActivity, legacyLinks] = await Promise.all([
      ownedAndPetScoped("pet_timeline_entries", "entry_id"),
      ownedAndPetScoped("pet_timeline_assets", "asset_id"),
      ownedAndPetScoped("life_archive_memories", "memory_id"),
      ownedAndPetScoped("life_archive_photo_moments", "moment_id"),
      ownedAndPetScoped("life_archive_videos", "video_id"),
      ownedAndPetScoped("soul_trace_submissions", "submission_id"),
      ownerScoped("seasonal_polaroid_results", "result_id"),
      journalRecords,
      ownedAndPetScoped("beam_scene_previews", "scene_id"),
      ownedAndPetScoped("pet_walk_sessions", "walk_id"),
      petIds.length ? readRows(db, "pet_walk_activity", [], "walk_id", [{ column: "pet_id", values: petIds }]) : Promise.resolve({ rows: [], missing: false }),
      ownedAndPetScoped("pet_collar_devices", "pairing_id"),
      petIds.length ? readRows(db, "pet_collar_activity_records", [], "record_id", [{ column: "pet_id", values: petIds }]) : Promise.resolve({ rows: [], missing: false }),
      petIds.length ? readRows(db, "soul_trace_legacy_links", [], "letter_id", [{ column: "pet_id", values: petIds }]) : Promise.resolve({ rows: [], missing: false }),
    ]);

    const submissionIds = submissions.rows.map((row) => row.submission_id).filter((id): id is string => typeof id === "string");
    const momentIds = photoMoments.rows.map((row) => row.moment_id).filter((id): id is string => typeof id === "string");
    const [submissionAnswers, archivePhotos, legacyProfiles, legacyAnswers] = await Promise.all([
      submissionIds.length ? readRows(db, "soul_trace_submission_answers", [], "answer_id", [{ column: "submission_id", values: submissionIds }]) : Promise.resolve({ rows: [], missing: false }),
      momentIds.length ? ownerScoped("life_archive_photos", "photo_id").then((result) => ({ ...result, rows: result.rows.filter((row) => typeof row.moment_id === "string" && momentIds.includes(row.moment_id)) })) : Promise.resolve({ rows: [], missing: false }),
      (async () => {
        const admin = createSupabaseServerClient();
        if (!admin || !user.email || !user.email_confirmed_at) return { rows: [], missing: true };
        return readRows(admin as unknown as ExportClient, "soul_trace_profiles", [], "created_at", [], [{ column: "user_email", value: exactIlike(user.email) }]);
      })(),
      (async () => {
        const admin = createSupabaseServerClient();
        if (!admin || !user.email || !user.email_confirmed_at) return { rows: [], missing: true };
        return readRows(admin as unknown as ExportClient, "soul_trace_answers", [], "id", [], [{ column: "user_email", value: exactIlike(user.email) }]);
      })(),
    ]);

    const records = {
      pets,
      letters: submissions.rows,
      letterAnswers: submissionAnswers.rows,
      legacyLetters: legacyProfiles.rows,
      legacyLetterAnswers: legacyAnswers.rows,
      memories: archiveMemories.rows,
      photoMoments: photoMoments.rows,
      photos: archivePhotos.rows,
      videos: archiveVideos.rows,
      timelineEntries: timelineEntries.rows,
      timelineAssets: timelineAssets.rows,
      polaroids: polaroids.rows,
      moodJournal: moodJournal.rows,
      moodJournalAttachments: moodJournalAttachments.rows,
      beamScenes: beamScenes.rows,
      walks: walks.rows,
      walkActivity: walkActivity.rows,
      collarDevices: collarDevices.rows,
      collarActivity: collarActivity.rows,
      legacyLinks: legacyLinks.rows,
    };
    const sections = [
      ["letters", submissions], ["letterAnswers", submissionAnswers], ["legacyLetters", legacyProfiles],
      ["legacyLetterAnswers", legacyAnswers], ["memories", archiveMemories], ["photoMoments", photoMoments],
      ["photos", archivePhotos], ["videos", archiveVideos], ["timelineEntries", timelineEntries],
      ["timelineAssets", timelineAssets], ["polaroids", polaroids], ["moodJournal", moodJournal], ["moodJournalAttachments", moodJournalAttachments],
      ["beamScenes", beamScenes], ["walks", walks], ["walkActivity", walkActivity],
      ["collarDevices", collarDevices], ["collarActivity", collarActivity], ["legacyLinks", legacyLinks],
    ] as const;
    unavailableSections.push(...sections.filter(([, result]) => result.missing).map(([name]) => name));

    const date = new Date().toISOString().slice(0, 10);
    const payload = JSON.stringify({
      format: "soultrace-records",
      version: 1,
      exportedAt: new Date().toISOString(),
      account: {
        email: user.email ?? null,
        createdAt: user.created_at ?? null,
        displayName: typeof ownerResult.rows[0]?.display_name === "string" ? ownerResult.rows[0].display_name : null,
      },
      records,
      unavailableSections,
    }, null, 2);
    return new Response(payload, {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "Content-Disposition": `attachment; filename="soultrace-records-${date}.json"`,
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[account-export] export query failed", { code: error instanceof Error ? error.message.split(":").at(-1) : "unknown" });
    return privateJson({ error: "export_unavailable" }, 503);
  }
}
