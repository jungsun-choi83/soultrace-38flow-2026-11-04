import {
  parseMoodJournalInput,
  validateMoodJournalPhotos,
} from "@/lib/memory-library";
import { isUuid, photoExtension, seoulToday } from "@/lib/pet-first-archive";
import { forgetSignedMedia, signMediaRefs } from "@/lib/memory-media-server";
import { privateJson, requireMemorialPet } from "@/lib/pet-first-archive-server";
import { deleteTimelineJournalEntry, mergeJournalEntries, readTimelineJournal } from "@/lib/mood-journal-entries";

const PRIVATE_JOURNAL_BUCKET = "private-mood-journal";

function missingJournalSchema(code: string | undefined | null) {
  return code === "PGRST205" || code === "42P01";
}

function missingJournalColumns(code: string | undefined | null) {
  return code === "42703" || code === "PGRST204";
}

function dateFromCreatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return seoulToday();
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

type JournalRow = {
  entry_id: string;
  body: string;
  visibility?: string;
  mood?: string | null;
  journal_date?: string | null;
  created_at: string;
};

type AttachmentRow = {
  attachment_id: string;
  journal_entry_id: string;
  attachment_kind: "photo" | "memory";
  storage_bucket: string | null;
  storage_path: string | null;
  content_type: string | null;
  memory_source: "pet_first" | "legacy_photo" | "legacy_video" | "legacy_text" | null;
  memory_entry_id: string | null;
  created_at: string;
};

type JournalMemoryView = {
  source: "pet_first" | "legacy_photo" | "legacy_video" | "legacy_text";
  entryId: string;
  kind: "photo" | "video" | "text";
  title: string | null;
  story: string | null;
  assets: Array<{ asset_id: string; storage_bucket: string; storage_path: string; content_type: string }>;
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireMemorialPet(petId);
  if (!access.ok) return access.response;

  const full = await access.supabase
    .from("pet_mood_journal")
    .select("entry_id, body, visibility, mood, journal_date, created_at")
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id)
    .eq("visibility", "private")
    .order("created_at", { ascending: false });

  let rows: JournalRow[];
  let supportsDetails = !full.error;
  if (!full.error) {
    rows = (full.data ?? []) as JournalRow[];
  } else if (missingJournalColumns(full.error.code)) {
    const legacyTable = await access.supabase
      .from("pet_mood_journal")
      .select("entry_id, body, visibility, created_at")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .eq("visibility", "private")
      .order("created_at", { ascending: false });
    if (legacyTable.error) return privateJson({ error: "unavailable" }, 503);
    supportsDetails = false;
    rows = (legacyTable.data ?? []) as JournalRow[];
  } else if (missingJournalSchema(full.error.code)) {
    supportsDetails = false;
    rows = [];
  } else {
    console.error("[mood-journal] load failed", { code: full.error.code });
    return privateJson({ error: "unavailable" }, 503);
  }

  // Entries saved in the timeline stay there and are listed with the new ones.
  const history = await readTimelineJournal(access.supabase, access.user.id, access.pet.pet_id);
  if (history.errorCode) {
    console.error("[mood-journal] history load failed", { code: history.errorCode });
    return privateJson({ error: "unavailable" }, 503);
  }

  const entryIds = rows.map((row) => row.entry_id);
  let attachmentRows: AttachmentRow[] = [];
  if (entryIds.length) {
    const result = await access.supabase
      .from("pet_mood_journal_attachments")
      .select("attachment_id, journal_entry_id, attachment_kind, storage_bucket, storage_path, content_type, memory_source, memory_entry_id, created_at")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .in("journal_entry_id", entryIds)
      .order("created_at", { ascending: true });
    if (result.error && !missingJournalSchema(result.error.code)) {
      console.error("[mood-journal] attachments load failed", { code: result.error.code });
      return privateJson({ error: "unavailable" }, 503);
    }
    if (!result.error) attachmentRows = (result.data ?? []) as AttachmentRow[];
  }

  const memoryByKey = new Map<string, JournalMemoryView>();
  const memoryRowsFor = (source: JournalMemoryView["source"]) => attachmentRows.filter((attachment) => attachment.memory_source === source && attachment.memory_entry_id).map((attachment) => attachment.memory_entry_id as string);
  const timelineMemoryIds = [...new Set(memoryRowsFor("pet_first"))];
  if (timelineMemoryIds.length) {
    const memories = await access.supabase
      .from("pet_timeline_entries")
      .select("entry_id, kind, title, story, pet_timeline_assets(asset_id, storage_bucket, storage_path, content_type)")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .in("entry_id", timelineMemoryIds);
    if (memories.error) {
      console.error("[mood-journal] memory attachment load failed", { code: memories.error.code });
      return privateJson({ error: "unavailable" }, 503);
    }
    for (const row of (memories.data ?? []) as Array<{ entry_id: string; kind: string; title: string | null; story: string | null; pet_timeline_assets: Array<{ asset_id: string; storage_bucket: string; storage_path: string; content_type: string }> | null }>) {
      const kind = row.kind === "photo" || row.kind === "video" ? row.kind : "text";
      memoryByKey.set(`pet_first:${row.entry_id}`, { source: "pet_first", entryId: row.entry_id, kind, title: row.title, story: row.story, assets: row.pet_timeline_assets ?? [] });
    }
  }

  const legacyPhotoIds = [...new Set(memoryRowsFor("legacy_photo"))];
  if (legacyPhotoIds.length) {
    const memories = await access.supabase.from("life_archive_photo_moments")
      .select("moment_id, caption, life_archive_photos(photo_id, storage_path, content_type)")
      .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).in("moment_id", legacyPhotoIds);
    if (memories.error) return privateJson({ error: "unavailable" }, 503);
    for (const row of (memories.data ?? []) as Array<{ moment_id: string; caption: string | null; life_archive_photos: Array<{ photo_id: string; storage_path: string; content_type: string }> | null }>) {
      memoryByKey.set(`legacy_photo:${row.moment_id}`, { source: "legacy_photo", entryId: row.moment_id, kind: "photo", title: row.caption, story: null, assets: (row.life_archive_photos ?? []).map((asset) => ({ asset_id: asset.photo_id, storage_bucket: "life-archive-photos", storage_path: asset.storage_path, content_type: asset.content_type })) });
    }
  }
  const legacyVideoIds = [...new Set(memoryRowsFor("legacy_video"))];
  if (legacyVideoIds.length) {
    const memories = await access.supabase.from("life_archive_videos")
      .select("video_id, caption, storage_path, content_type")
      .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).in("video_id", legacyVideoIds);
    if (memories.error) return privateJson({ error: "unavailable" }, 503);
    for (const row of (memories.data ?? []) as Array<{ video_id: string; caption: string | null; storage_path: string; content_type: string }>) {
      memoryByKey.set(`legacy_video:${row.video_id}`, { source: "legacy_video", entryId: row.video_id, kind: "video", title: row.caption, story: null, assets: [{ asset_id: row.video_id, storage_bucket: "life-archive-videos", storage_path: row.storage_path, content_type: row.content_type }] });
    }
  }
  const legacyTextIds = [...new Set(memoryRowsFor("legacy_text"))];
  if (legacyTextIds.length) {
    const memories = await access.supabase.from("life_archive_memories")
      .select("memory_id, title, story")
      .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).in("memory_id", legacyTextIds);
    if (memories.error) return privateJson({ error: "unavailable" }, 503);
    for (const row of (memories.data ?? []) as Array<{ memory_id: string; title: string | null; story: string | null }>) {
      memoryByKey.set(`legacy_text:${row.memory_id}`, { source: "legacy_text", entryId: row.memory_id, kind: "text", title: row.title, story: row.story, assets: [] });
    }
  }

  const refs = attachmentRows.flatMap((attachment) => {
    if (attachment.attachment_kind === "photo" && attachment.storage_bucket && attachment.storage_path) {
      return [{ bucket: attachment.storage_bucket, path: attachment.storage_path }];
    }
    const memory = attachment.memory_source && attachment.memory_entry_id ? memoryByKey.get(`${attachment.memory_source}:${attachment.memory_entry_id}`) : null;
    const asset = memory?.assets[0] ?? null;
    return asset ? [{ bucket: asset.storage_bucket, path: asset.storage_path }] : [];
  });
  const signed = refs.length ? await signMediaRefs(access.supabase, refs, access.user.id) : new Map<string, string | null>();

  const attachmentsByEntry = new Map<string, Array<Record<string, unknown>>>();
  for (const attachment of attachmentRows) {
    const memory = attachment.memory_source && attachment.memory_entry_id ? memoryByKey.get(`${attachment.memory_source}:${attachment.memory_entry_id}`) : null;
    const asset = memory?.assets[0] ?? null;
    const bucket = attachment.attachment_kind === "photo" ? attachment.storage_bucket : asset?.storage_bucket ?? null;
    const path = attachment.attachment_kind === "photo" ? attachment.storage_path : asset?.storage_path ?? null;
    const key = bucket && path ? `${bucket}\n${path}` : null;
    const item = {
      attachmentId: attachment.attachment_id,
      kind: attachment.attachment_kind,
      memorySource: attachment.memory_source,
      memoryEntryId: attachment.memory_entry_id,
      title: memory?.title ?? null,
      story: memory?.story ?? null,
      contentType: attachment.content_type ?? asset?.content_type ?? null,
      url: key ? signed.get(key) ?? null : null,
      createdAt: attachment.created_at,
    };
    const list = attachmentsByEntry.get(attachment.journal_entry_id) ?? [];
    list.push(item);
    attachmentsByEntry.set(attachment.journal_entry_id, list);
  }

  return privateJson({
    entries: mergeJournalEntries(
      rows.map((row) => ({
        entryId: row.entry_id,
        story: row.body,
        mood: row.mood ?? null,
        journalDate: row.journal_date ?? dateFromCreatedAt(row.created_at),
        createdAt: row.created_at,
        visibility: "private" as const,
        attachments: attachmentsByEntry.get(row.entry_id) ?? [],
        persisted: true,
      })),
      history.rows.map((row) => ({
        entryId: row.entry_id,
        story: row.story,
        mood: null,
        journalDate: dateFromCreatedAt(row.created_at),
        createdAt: row.created_at,
        visibility: "private" as const,
        attachments: [],
        persisted: true,
      })),
    ),
    shareEnabled: false,
    alertsEnabled: false,
    supportsDetails,
  }, 200);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireMemorialPet(petId);
  if (!access.ok) return access.response;

  let payload: Record<string, unknown>;
  let files: File[] = [];
  try {
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      const form = await request.formData();
      const rawEntries = form.get("memoryEntries") ?? form.get("memoryEntryIds");
      let memoryEntries: unknown = [];
      if (rawEntries) {
        try { memoryEntries = JSON.parse(String(rawEntries)); } catch { return privateJson({ error: "invalid_memory" }, 400); }
      }
      payload = {
        story: form.get("story"),
        mood: form.get("mood"),
        journalDate: form.get("journalDate"),
        memoryEntries,
      };
      const rawFiles = form.getAll("photos");
      if (rawFiles.some((value) => !(value instanceof File))) return privateJson({ error: "invalid_attachments" }, 400);
      files = rawFiles as File[];
    } else {
      const body = await request.json().catch(() => null);
      payload = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
    }
  } catch {
    return privateJson({ error: "invalid_memory" }, 400);
  }

  const parsed = parseMoodJournalInput(payload);
  if (!parsed.ok || !validateMoodJournalPhotos(files) || parsed.value.memoryEntryIds.length + files.length > 4) {
    return privateJson({ error: "invalid_memory" }, 400);
  }

  const memoryRows: Array<{ entry_id: string; source: "pet_first" | "legacy_photo" | "legacy_video" | "legacy_text" }> = [];
  for (const memory of parsed.value.memoryEntries) {
    let selected: { data: Array<Record<string, unknown>> | null; error: { code?: string } | null };
    if (memory.source === "pet_first") {
      selected = await access.supabase.from("pet_timeline_entries").select("entry_id")
        .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).eq("entry_id", memory.entryId);
    } else if (memory.source === "legacy_photo") {
      selected = await access.supabase.from("life_archive_photo_moments").select("moment_id")
        .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).eq("moment_id", memory.entryId);
    } else if (memory.source === "legacy_video") {
      selected = await access.supabase.from("life_archive_videos").select("video_id")
        .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).eq("video_id", memory.entryId);
    } else {
      selected = await access.supabase.from("life_archive_memories").select("memory_id")
        .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).eq("memory_id", memory.entryId);
    }
    if (selected.error) {
      console.error("[mood-journal] memory attachment validation failed", { code: selected.error.code });
      return privateJson({ error: "unavailable" }, 503);
    }
    if (selected.data?.length !== 1) return privateJson({ error: "invalid_attachments" }, 400);
    memoryRows.push({ entry_id: memory.entryId, source: memory.source });
  }

  const inserted = await access.supabase
    .from("pet_mood_journal")
    .insert({
      owner_user_id: access.user.id,
      pet_id: access.pet.pet_id,
      body: parsed.value.story,
      mood: parsed.value.mood,
      journal_date: parsed.value.journalDate ?? seoulToday(),
      visibility: "private",
    })
    .select("entry_id")
    .single();
  if (inserted.error || !inserted.data) {
    const unavailable = missingJournalSchema(inserted.error?.code) || missingJournalColumns(inserted.error?.code);
    if (!unavailable) console.error("[mood-journal] save failed", { code: inserted.error?.code });
    return privateJson({ error: unavailable ? "unavailable" : "save_failed" }, unavailable ? 503 : 500);
  }
  const journalEntryId = inserted.data.entry_id as string;
  const uploadedPaths: string[] = [];
  try {
    const attachmentRows: Array<Record<string, unknown>> = memoryRows.map((memory) => ({
      owner_user_id: access.user.id,
      pet_id: access.pet.pet_id,
      journal_entry_id: journalEntryId,
      attachment_kind: "memory",
      memory_source: memory.source,
      memory_entry_id: memory.entry_id,
    }));

    for (const file of files) {
      const extension = photoExtension(file.type);
      if (!extension) throw new Error("invalid_photo_type");
      const path = `${access.user.id}/${access.pet.pet_id}/${journalEntryId}/${crypto.randomUUID()}.${extension}`;
      const upload = await access.supabase.storage.from(PRIVATE_JOURNAL_BUCKET).upload(path, file, {
        contentType: file.type,
        upsert: false,
      });
      if (upload.error) throw upload.error;
      uploadedPaths.push(path);
      attachmentRows.push({
        owner_user_id: access.user.id,
        pet_id: access.pet.pet_id,
        journal_entry_id: journalEntryId,
        attachment_kind: "photo",
        storage_bucket: PRIVATE_JOURNAL_BUCKET,
        storage_path: path,
        content_type: file.type,
        byte_size: file.size,
      });
    }

    if (attachmentRows.length) {
      const linked = await access.supabase.from("pet_mood_journal_attachments").insert(attachmentRows);
      if (linked.error) throw linked.error;
    }
  } catch (error) {
    if (uploadedPaths.length) {
      const removed = await access.supabase.storage.from(PRIVATE_JOURNAL_BUCKET).remove(uploadedPaths);
      if (removed.error) console.error("[mood-journal] upload rollback failed");
    }
    const rollback = await access.supabase
      .from("pet_mood_journal")
      .delete()
      .eq("entry_id", journalEntryId)
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id);
    if (rollback.error) console.error("[mood-journal] entry rollback failed", { code: rollback.error.code });
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
    const unavailable = missingJournalSchema(code) || missingJournalColumns(code);
    return privateJson({ error: unavailable ? "unavailable" : "attachment_save_failed" }, unavailable ? 503 : 500);
  }

  return privateJson({
    entryId: journalEntryId,
    mood: parsed.value.mood,
    journalDate: parsed.value.journalDate ?? seoulToday(),
    attachmentCount: memoryRows.length + uploadedPaths.length,
    visibility: "private",
    persisted: true,
  }, 201);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireMemorialPet(petId);
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { entryId?: unknown } | null;
  const entryId = typeof body?.entryId === "string" ? body.entryId : "";
  if (!isUuid(entryId)) return privateJson({ error: "not_found" }, 404);

  const attachments = await access.supabase
    .from("pet_mood_journal_attachments")
    .select("storage_bucket, storage_path")
    .eq("journal_entry_id", entryId)
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id)
    .eq("attachment_kind", "photo");
  if (attachments.error && !missingJournalSchema(attachments.error.code)) {
    console.error("[mood-journal] delete attachment lookup failed", { code: attachments.error.code });
    return privateJson({ error: "delete_failed" }, 500);
  }
  const paths = attachments.error ? [] : (attachments.data ?? [])
    .filter((row) => row.storage_bucket === PRIVATE_JOURNAL_BUCKET && typeof row.storage_path === "string")
    .map((row) => row.storage_path as string);

  const journal = await access.supabase
    .from("pet_mood_journal")
    .delete()
    .eq("entry_id", entryId)
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id)
    .select("entry_id");
  if (journal.error && !missingJournalSchema(journal.error.code)) {
    console.error("[mood-journal] delete failed", { code: journal.error.code });
    return privateJson({ error: "delete_failed" }, 500);
  }
  if (!journal.error && journal.data?.length) {
    let cleanupPending = false;
    if (paths.length) {
      const removed = await access.supabase.storage.from(PRIVATE_JOURNAL_BUCKET).remove(paths);
      cleanupPending = Boolean(removed.error);
      forgetSignedMedia(access.user.id, PRIVATE_JOURNAL_BUCKET, paths);
      if (removed.error) console.error("[mood-journal] deleted entry upload cleanup failed");
    }
    return privateJson({ status: "deleted", cleanupPending }, 200);
  }

  const history = await deleteTimelineJournalEntry(access.supabase, access.user.id, access.pet.pet_id, entryId);
  if (history.status === "not_found") return privateJson({ error: "not_found" }, 404);
  if (history.status === "failed") {
    console.error("[mood-journal] history delete failed", { code: history.code });
    return privateJson({ error: "delete_failed" }, 500);
  }
  return privateJson({ status: "deleted", cleanupPending: history.cleanupPending }, 200);
}
