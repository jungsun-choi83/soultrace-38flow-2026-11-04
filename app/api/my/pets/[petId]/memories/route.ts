import { isMissingRelationError, isUuid, parseTextMemory } from "@/lib/pet-first-archive";
import { rememberMissingTimeline, skipPetTimelineQuery } from "@/lib/pet-first-archive-data";
import {
  isMoodJournalItem,
  memoryPatchRow,
  parseMemoryPatch,
  readOptionalMemoryRows,
} from "@/lib/memory-library";
import {
  assetsForScope,
  displayRefsFor,
  missingDerivedItems,
  parseMemoryScope,
  wantsLargeDisplay,
  summarizeMemoryMedia,
  derivedPathsFor,
  posterPathFor,
  toDisplayAssets,
  type SignableAsset,
  type StorageRef,
} from "@/lib/memory-media";
import { backfillDerived, forgetSignedMedia, signMediaRefs } from "@/lib/memory-media-server";
import { after } from "next/server";
import { privateJson, requireOwnedPet } from "@/lib/pet-first-archive-server";
import { requirePetAccess } from "@/lib/pet-family-server";
import { persistedPolaroidOccasionId } from "@/lib/seasonal-polaroid-occasion";
import { visibleArchiveLetters } from "@/lib/letter-archive-state";

type AssetRow = {
  asset_id: string;
  storage_bucket: string;
  storage_path: string;
  content_type: string;
  asset_order: number;
};

type EntryRow = {
  entry_id: string;
  kind: "photo" | "video" | "text";
  title: string | null;
  story: string | null;
  place?: string | null;
  favorite?: boolean | null;
  happened_on: string | null;
  created_at: string;
  origin: string;
  pet_timeline_assets: AssetRow[] | null;
};

const ENTRY_SELECT_FULL =
  "entry_id, kind, title, story, place, favorite, happened_on, created_at, origin, pet_timeline_assets(asset_id, storage_bucket, storage_path, content_type, asset_order)";
const ENTRY_SELECT_BASE =
  "entry_id, kind, title, story, happened_on, created_at, origin, pet_timeline_assets(asset_id, storage_bucket, storage_path, content_type, asset_order)";

function logSigningFailures(failedCount: number) {
  if (failedCount > 0) {
    console.error("[pet-first] memory asset signing partially failed", { failedCount });
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  // Owners and family members may read; every change below stays requireOwnedPet.
  const access = await requirePetAccess(petId);
  if (!access.ok) return access.response;
  const isOwner = access.role === "owner";
  // Memories belong to the pet's owner. A family member reads them through the
  // database's family read policy; letters, Polaroids and the older life archive
  // stay the owner's only and are not read for them.
  const ownerId = access.pet.owner_user_id;
  const ownerOnly = <T,>(read: () => T, empty: T) => (isOwner ? read() : empty);
  const NO_OPTIONAL_ROWS = Promise.resolve({ rows: [] as never[], errorCode: null as string | null });

  const searchParams = new URL(request.url).searchParams;
  const scope = parseMemoryScope(searchParams.get("scope"));
  // Screens that show photos wide ask for large display copies instead of the originals.
  const displayOptions = { large: wantsLargeDisplay(searchParams.get("display")) };
  // The Polaroid and Letter folders do not show the timeline, so it is not read for them.
  const lettersOnly = scope === "meta" && searchParams.get("only") === "letters";
  const journeyOnly = scope === "all" && searchParams.get("only") === "journey";
  const readTimeline = scope !== "meta";
  const noRows = { data: [] as never[], error: null };
  const readEntries = (select: string) => access.supabase
    .from("pet_timeline_entries")
    .select(select)
    .eq("owner_user_id", ownerId)
    .eq("pet_id", access.pet.pet_id)
    .order("created_at", { ascending: false });

  const [full, legacyPhotos, legacyVideos, legacyTexts, savedLetters, polaroidsRead] = await Promise.all([
    !readTimeline || skipPetTimelineQuery() ? Promise.resolve(noRows) : readEntries(ENTRY_SELECT_FULL),
    !readTimeline || !isOwner ? Promise.resolve(noRows) : access.supabase
      .from("life_archive_photo_moments")
      .select("moment_id, caption, memory_date, created_at, life_archive_photos(photo_id, storage_path, photo_order, content_type)")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .order("created_at", { ascending: false }),
    !readTimeline || !isOwner ? Promise.resolve(noRows) : access.supabase
      .from("life_archive_videos")
      .select("video_id, storage_path, caption, memory_date, created_at, content_type")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .order("created_at", { ascending: false }),
    !readTimeline || !isOwner ? Promise.resolve(noRows) : access.supabase
      .from("life_archive_memories")
      .select("memory_id, title, story, memory_date, created_at")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .order("created_at", { ascending: false }),
    journeyOnly ? NO_OPTIONAL_ROWS : ownerOnly(() => readOptionalMemoryRows(() => access.supabase
      .from("soul_trace_submissions")
      .select("submission_id, letter_id, letter_title, generated_letter, generation_locale, created_at")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .order("created_at", { ascending: false })), NO_OPTIONAL_ROWS),
    lettersOnly || journeyOnly ? NO_OPTIONAL_ROWS : ownerOnly(() => readOptionalMemoryRows(() => access.supabase
      .from("seasonal_polaroid_results")
      .select("result_id, pet_id, pet_name, theme_id, generation_metadata, memo_line_1, memo_line_2, memo_line_3, memo_line_4, created_at")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .order("created_at", { ascending: false })), NO_OPTIONAL_ROWS),
  ]);
  const entriesResult = !full.error || full.error.code !== "42703"
    ? full
    : await readEntries(ENTRY_SELECT_BASE);
  rememberMissingTimeline(entriesResult.error?.code);
  if (entriesResult.error && !isMissingRelationError(entriesResult.error.code)) {
    console.error("[pet-first] timeline failed", { code: entriesResult.error.code });
    return privateJson({ error: "unavailable" }, 503);
  }
  const entryRows = (entriesResult.error ? [] : entriesResult.data ?? []) as unknown as EntryRow[];
  // Classified journal entries stay out of Memories even after a rename. Only the
  // owner can read the classification; family rows are withheld by the database.
  const journalMarks = !readTimeline || !isOwner ? noRows : await access.supabase
    .from("pet_timeline_private_entries")
    .select("entry_id")
    .eq("owner_user_id", access.user.id);
  if (journalMarks.error && !isMissingRelationError(journalMarks.error.code)) {
    console.error("[pet-first] journal classification failed", { code: journalMarks.error.code });
    return privateJson({ error: "unavailable" }, 503);
  }
  const journalIds = new Set(((journalMarks.data ?? []) as { entry_id: string }[]).map((mark) => mark.entry_id));

  const polaroidSchemaMissing = polaroidsRead.errorCode === "42703"
    || polaroidsRead.errorCode === "PGRST204"
    || isMissingRelationError(polaroidsRead.errorCode);
  if (savedLetters.errorCode) {
    console.error("[pet-first] optional Letter read failed", { code: savedLetters.errorCode });
  }
  if (polaroidsRead.errorCode && !polaroidSchemaMissing) {
    console.error("[pet-first] optional Polaroid read failed", { code: polaroidsRead.errorCode });
  }
  const legacyReadError = legacyPhotos.error ?? legacyVideos.error ?? legacyTexts.error;
  if (legacyReadError) {
    console.error("[pet-first] historical memory read failed", { code: legacyReadError.code });
    return privateJson({ error: "unavailable" }, 503);
  }

  type MomentRow = { moment_id: string; caption: string | null; memory_date: string | null; created_at: string; life_archive_photos: { photo_id: string; storage_path: string; photo_order: number; content_type: string }[] | null };
  type VideoRow = { video_id: string; storage_path: string; caption: string | null; memory_date: string | null; created_at: string; content_type: string };
  type TextRow = { memory_id: string; title: string | null; story: string | null; memory_date: string | null; created_at: string };

  // Every memory with its private media, newest first, before anything is signed.
  const rawEntries = entryRows
    // Older Mood Journal installations stored private notes in the timeline as
    // specially titled text entries. Never include those in a family archive.
    .filter((entry) => !journalIds.has(entry.entry_id) && (isOwner || !isMoodJournalItem(entry)))
    .map((entry) => ({
    entryId: entry.entry_id,
    kind: entry.kind,
    title: entry.title,
    story: entry.story,
    place: entry.place ?? null,
    favorite: Boolean(entry.favorite),
    happenedOn: entry.happened_on,
    createdAt: entry.created_at,
    origin: "pet_first" as const,
    // Only the owner may edit or delete; a family member's screen shows no controls.
    deletable: isOwner,
    assets: [...(entry.pet_timeline_assets ?? [])].sort((a, b) => a.asset_order - b.asset_order) as SignableAsset[],
    }));
  const rawLegacy = [
    ...((legacyPhotos.data ?? []) as MomentRow[]).map((moment) => ({
      entryId: moment.moment_id,
      kind: "photo" as const,
      title: moment.caption,
      story: null,
      place: null,
      favorite: false,
      happenedOn: moment.memory_date,
      createdAt: moment.created_at,
      origin: "legacy" as const,
      deletable: false,
      assets: [...(moment.life_archive_photos ?? [])]
        .sort((a, b) => a.photo_order - b.photo_order)
        .map((photo): SignableAsset => ({
          asset_id: photo.photo_id,
          storage_bucket: "life-archive-photos",
          storage_path: photo.storage_path,
          content_type: photo.content_type,
          asset_order: photo.photo_order,
        })),
    })),
    ...((legacyVideos.data ?? []) as VideoRow[]).map((video) => ({
      entryId: video.video_id,
      kind: "video" as const,
      title: video.caption,
      story: null,
      place: null,
      favorite: false,
      happenedOn: video.memory_date,
      createdAt: video.created_at,
      origin: "legacy" as const,
      deletable: false,
      assets: [{
        asset_id: video.video_id,
        storage_bucket: "life-archive-videos",
        storage_path: video.storage_path,
        content_type: video.content_type,
        asset_order: 0,
      }] as SignableAsset[],
    })),
    ...((legacyTexts.data ?? []) as TextRow[]).map((memory) => ({
      entryId: memory.memory_id,
      kind: "text" as const,
      title: memory.title,
      story: memory.story,
      place: null,
      favorite: false,
      happenedOn: memory.memory_date,
      createdAt: memory.created_at,
      origin: "legacy" as const,
      deletable: false,
      assets: [] as SignableAsset[],
    })),
  ];
  const rawTimeline = [...rawEntries, ...rawLegacy].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // The folder index needs counts and one cover; a folder needs only its own kind of media.
  const folderSummary = scope === "summary" ? summarizeMemoryMedia(rawTimeline) : null;
  const shownTimeline = scope === "summary" || scope === "meta"
    ? []
    : rawTimeline
      .map((item) => ({ ...item, assets: assetsForScope(item.assets, scope) }))
      .filter((item) => scope === "all" || item.assets.length > 0);
  const toSign = [...shownTimeline.flatMap((item) => item.assets), ...(folderSummary?.cover ? [folderSummary.cover] : [])];

  // Only the media this screen shows, signed in one batch per bucket (reusing this owner's fresh links).
  const signedUrls = toSign.length
    ? await signMediaRefs(access.supabase, displayRefsFor(toSign, displayOptions), access.user.id)
    : new Map<string, string | null>();
  let failedAssetSigningCount = 0;
  const missingThumbnails: StorageRef[] = [];
  const missingDisplays: StorageRef[] = [];
  const display = (assets: SignableAsset[]) => {
    const signed = toDisplayAssets(assets, signedUrls, displayOptions);
    failedAssetSigningCount += signed.failedCount;
    missingThumbnails.push(...signed.missingThumbnails);
    missingDisplays.push(...signed.missingDisplays);
    return signed.assets;
  };
  const timeline = shownTimeline.map((item) => ({ ...item, assets: display(item.assets) }));
  const summary = folderSummary
    ? {
      ...folderSummary.summary,
      memoryCount: rawTimeline.length,
      cover: folderSummary.cover ? display([folderSummary.cover])[0] ?? null : null,
    }
    : undefined;
  logSigningFailures(failedAssetSigningCount);
  if (isOwner && (missingThumbnails.length || missingDisplays.length)) {
    // Older uploads get their smaller copies after this response, a few at a time.
    after(() => backfillDerived(access.supabase, missingDerivedItems({ thumb: missingThumbnails, display: missingDisplays })));
  }
  if (lettersOnly && savedLetters.errorCode) return privateJson({ error: "letters_unavailable" }, 503);
  const archivedLetters = await visibleArchiveLetters(savedLetters.rows).catch(() => null);
  if (lettersOnly && !archivedLetters) return privateJson({ error: "letters_unavailable" }, 503);
  const letters = (archivedLetters ?? []).map((letter) => ({
    petId,
    submissionId: letter.submission_id,
    letterId: letter.letter_id,
    title: letter.letter_title,
    content: letter.generated_letter,
    locale: letter.generation_locale,
    createdAt: letter.created_at,
  }));
  const polaroids = polaroidsSchemaRows(polaroidsRead.rows, polaroidSchemaMissing).map((result) => ({
    resultId: result.result_id,
    petName: result.pet_name,
    themeId: result.theme_id,
    occasionId: persistedPolaroidOccasionId(result.generation_metadata, result.theme_id),
    memo: [result.memo_line_1, result.memo_line_2, result.memo_line_3, result.memo_line_4].filter(Boolean).join("\n"),
    createdAt: result.created_at,
    imageUrl: `/api/account-result/seasonal-polaroid?resultId=${encodeURIComponent(result.result_id)}`,
  }));
  if (summary) return privateJson({ timeline, letters, polaroids, summary }, 200);
  return privateJson({ timeline, letters, polaroids }, 200);
}

function polaroidsSchemaRows<T>(rows: T[] | null, schemaMissing: boolean): T[] {
  return schemaMissing ? [] : rows ?? [];
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  const parsed = parseTextMemory(await request.json().catch(() => null));
  if (!parsed.ok) return privateJson({ error: parsed.error }, 400);
  const { data, error } = await access.supabase
    .from("pet_timeline_entries")
    .insert({
      owner_user_id: access.user.id,
      pet_id: access.pet.pet_id,
      kind: "text",
      title: parsed.value.title,
      story: parsed.value.story,
      happened_on: parsed.value.happenedOn,
      visibility: "private",
      origin: "pet_first_archive",
    })
    .select("entry_id")
    .single();
  if (error || !data) {
    console.error("[pet-first] text entry failed", { code: error?.code });
    return privateJson({ error: "save_failed" }, 500);
  }
  return privateJson({ entryId: data.entry_id }, 201);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const entryId = typeof body?.entryId === "string" ? body.entryId : "";
  if (!isUuid(entryId)) return privateJson({ error: "not_found" }, 404);
  const parsed = parseMemoryPatch(body);
  if (!parsed.ok) return privateJson({ error: parsed.error }, 400);
  if (Object.prototype.hasOwnProperty.call(parsed.value, "story") && parsed.value.story === null) {
    const { data: current, error } = await access.supabase
      .from("pet_timeline_entries")
      .select("kind")
      .eq("entry_id", entryId)
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .maybeSingle();
    if (error) {
      console.error("[pet-first] memory kind lookup failed", { code: error.code });
      return privateJson({ error: "save_failed" }, 500);
    }
    if (!current) return privateJson({ error: "not_found" }, 404);
    if (current.kind === "text") return privateJson({ error: "invalid_memory" }, 400);
  }
  const row = memoryPatchRow(parsed.value, new Date().toISOString());
  const full = await access.supabase
    .from("pet_timeline_entries")
    .update(row)
    .eq("entry_id", entryId)
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id)
    .select("entry_id")
    .maybeSingle();
  const updated = !full.error || full.error.code !== "42703"
    ? full
    : await access.supabase
      .from("pet_timeline_entries")
      .update({
        ...(Object.prototype.hasOwnProperty.call(parsed.value, "title") ? { title: parsed.value.title ?? null } : {}),
        ...(Object.prototype.hasOwnProperty.call(parsed.value, "story") ? { story: parsed.value.story ?? null } : {}),
        ...(Object.prototype.hasOwnProperty.call(parsed.value, "happenedOn") ? { happened_on: parsed.value.happenedOn ?? null } : {}),
        updated_at: row.updated_at,
      })
      .eq("entry_id", entryId)
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .select("entry_id")
      .maybeSingle();
  if (updated.error) {
    console.error("[pet-first] memory patch failed", { code: updated.error.code });
    return privateJson({ error: "save_failed" }, 500);
  }
  if (!updated.data) return privateJson({ error: "not_found" }, 404);
  return privateJson({ entryId: updated.data.entry_id, ...parsed.value }, 200);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as { entryId?: unknown } | null;
  const entryId = typeof body?.entryId === "string" ? body.entryId : "";
  if (!isUuid(entryId)) return privateJson({ error: "not_found" }, 404);
  const { data: assets, error: assetError } = await access.supabase
    .from("pet_timeline_assets")
    .select("storage_bucket, storage_path")
    .eq("entry_id", entryId)
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id);
  if (assetError) {
    console.error("[pet-first] asset lookup failed", { code: assetError.code });
    return privateJson({ error: "delete_failed" }, 500);
  }
  const { data: deleted, error } = await access.supabase
    .from("pet_timeline_entries")
    .delete()
    .eq("entry_id", entryId)
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id)
    .select("entry_id");
  if (error) {
    console.error("[pet-first] entry delete failed", { code: error.code });
    return privateJson({ error: "delete_failed" }, 500);
  }
  if (!deleted?.length) return privateJson({ error: "not_found" }, 404);
  const photoPaths = (assets ?? []).filter((asset) => asset.storage_bucket === "life-archive-photos").map((asset) => asset.storage_path);
  const videoPaths = (assets ?? []).filter((asset) => asset.storage_bucket === "life-archive-videos").map((asset) => asset.storage_path);
  // Smaller display copies sit beside their originals and are removed with them.
  if (photoPaths.length) await access.supabase.storage.from("life-archive-photos").remove([...photoPaths, ...derivedPathsFor(photoPaths)]);
  if (videoPaths.length) await access.supabase.storage.from("life-archive-videos").remove(videoPaths);
  // Video still frames live in the photo bucket and go with their video.
  if (videoPaths.length) await access.supabase.storage.from("life-archive-photos").remove(videoPaths.map(posterPathFor));
  forgetSignedMedia(access.user.id, "life-archive-photos", [...photoPaths, ...derivedPathsFor(photoPaths)]);
  forgetSignedMedia(access.user.id, "life-archive-videos", videoPaths);
  forgetSignedMedia(access.user.id, "life-archive-photos", videoPaths.map(posterPathFor));
  return privateJson({ status: "deleted" }, 200);
}
