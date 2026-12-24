import { isUuid } from "@/lib/pet-first-archive";
import { isMissingRelationError } from "@/lib/pet-first-archive";
import { signMediaRefs } from "@/lib/memory-media-server";
import { storageKey } from "@/lib/memory-media";
import { privateJson, requireMemorialPet } from "@/lib/pet-first-archive-server";

function missingSettingsTable(code: string | undefined) {
  return code === "PGRST205" || code === "42P01";
}

function missingTributeColumn(code: string | undefined, message?: string) {
  return (code === "42703" || code === "PGRST204") && (!message || message.includes("personal_tribute"));
}

type PhotoSource = "pet_first" | "legacy_photo";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireMemorialPet(petId);
  if (!access.ok) return access.response;

  const [timelineResult, legacyResult, settingsResult] = await Promise.all([
    access.supabase.from("pet_timeline_entries")
      .select("entry_id, kind, title, happened_on, created_at, pet_timeline_assets(asset_id, owner_user_id, pet_id, storage_bucket, storage_path, content_type, asset_order)")
      .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id).eq("kind", "photo")
      .order("created_at", { ascending: false }),
    access.supabase.from("life_archive_photo_moments")
      .select("moment_id, caption, memory_date, created_at, life_archive_photos(photo_id, storage_path, content_type, photo_order)")
      .eq("owner_user_id", access.user.id).eq("pet_id", access.pet.pet_id)
      .order("created_at", { ascending: false }),
    access.supabase.from("pet_memorial_hall_settings")
    .select("selected_photo_source, selected_photo_entry_id, personal_tribute")
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id)
    .maybeSingle(),
  ]);
  if (timelineResult.error && !isMissingRelationError(timelineResult.error.code)) {
    console.error("[memorial-hall] pet archive load failed", { code: timelineResult.error.code });
    return privateJson({ error: "archive_load_failed" }, 503);
  }
  if (legacyResult.error && !isMissingRelationError(legacyResult.error.code)) {
    console.error("[memorial-hall] legacy archive load failed", { code: legacyResult.error.code });
    return privateJson({ error: "archive_load_failed" }, 503);
  }
  let settingsData: { selected_photo_source: PhotoSource | null; selected_photo_entry_id: string | null; personal_tribute?: string | null } | null = null;
  let supportsPersonalTribute = true;
  if (!settingsResult.error) {
    settingsData = settingsResult.data;
  } else if (missingTributeColumn(settingsResult.error.code, settingsResult.error.message)) {
    supportsPersonalTribute = false;
    const legacySettings = await access.supabase.from("pet_memorial_hall_settings")
      .select("selected_photo_source, selected_photo_entry_id")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .maybeSingle();
    if (legacySettings.error && !missingSettingsTable(legacySettings.error.code)) {
      console.error("[memorial-hall] legacy settings load failed", { code: legacySettings.error.code });
      return privateJson({ error: "load_failed" }, 500);
    }
    settingsData = legacySettings.data;
  } else if (!missingSettingsTable(settingsResult.error.code)) {
    console.error("[memorial-hall] settings load failed", { code: settingsResult.error.code });
    return privateJson({ error: "load_failed" }, 500);
  } else {
    supportsPersonalTribute = false;
  }
  type TimelineRow = { entry_id: string; kind: string; title: string | null; happened_on: string | null; created_at: string; pet_timeline_assets: Array<{ asset_id: string; owner_user_id: string; pet_id: string; storage_bucket: string; storage_path: string; content_type: string; asset_order: number }> | null };
  type LegacyRow = { moment_id: string; caption: string | null; memory_date: string | null; created_at: string; life_archive_photos: Array<{ photo_id: string; storage_path: string; content_type: string; photo_order: number }> | null };
  const references: Array<{ source: PhotoSource; entryId: string; title: string | null; happenedOn: string | null; createdAt: string; bucket: string; path: string; contentType: string }> = [];
  for (const row of (timelineResult.error ? [] : timelineResult.data ?? []) as TimelineRow[]) {
    const assets = (row.pet_timeline_assets ?? []).filter((asset) => asset.owner_user_id === access.user.id && asset.pet_id === access.pet.pet_id && asset.content_type.startsWith("image/"));
    const asset = assets.sort((left, right) => left.asset_order - right.asset_order)[0];
    if (row.kind === "photo" && asset) references.push({ source: "pet_first", entryId: row.entry_id, title: row.title, happenedOn: row.happened_on, createdAt: row.created_at, bucket: asset.storage_bucket, path: asset.storage_path, contentType: asset.content_type });
  }
  for (const row of (legacyResult.error ? [] : legacyResult.data ?? []) as LegacyRow[]) {
    const asset = (row.life_archive_photos ?? []).sort((left, right) => left.photo_order - right.photo_order)[0];
    if (asset && asset.content_type.startsWith("image/")) references.push({ source: "legacy_photo", entryId: row.moment_id, title: row.caption, happenedOn: row.memory_date, createdAt: row.created_at, bucket: "life-archive-photos", path: asset.storage_path, contentType: asset.content_type });
  }
  references.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const signed = references.length ? await signMediaRefs(access.supabase, references.map((item) => ({ bucket: item.bucket, path: item.path })), access.user.id) : new Map<string, string | null>();
  const photos = references.flatMap((item) => {
    const url = signed.get(storageKey(item.bucket, item.path));
    return url ? [{ source: item.source, entryId: item.entryId, title: item.title, happenedOn: item.happenedOn, createdAt: item.createdAt, contentType: item.contentType, url }] : [];
  });
  if (photos.length !== references.length) {
    console.error("[memorial-hall] photo signing incomplete", { requested: references.length, signed: photos.length });
    return privateJson({ error: "archive_media_unavailable" }, 503);
  }
  return privateJson({
    photos,
    supportsPersonalTribute,
    saved: Boolean(settingsData),
    selection: settingsData ? {
      photoSource: settingsData.selected_photo_source,
      photoEntryId: settingsData.selected_photo_entry_id,
      personalTribute: settingsData.personal_tribute ?? null,
    } : null,
  }, 200);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireMemorialPet(petId);
  if (!access.ok) return access.response;

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || !body.photo || typeof body.photo !== "object"
    || typeof body.personalTribute !== "string" || body.personalTribute.trim().length === 0
    || body.personalTribute.length > 2000) {
    return privateJson({ error: "invalid_selection" }, 400);
  }

  let photoSource: PhotoSource | null = null;
  let photoEntryId: string | null = null;
  {
    const photo = body.photo as Record<string, unknown>;
    if ((photo.source !== "pet_first" && photo.source !== "legacy_photo") || typeof photo.entryId !== "string" || !isUuid(photo.entryId)) {
      return privateJson({ error: "invalid_selection" }, 400);
    }
    photoSource = photo.source;
    photoEntryId = photo.entryId;

    if (photoSource === "pet_first") {
      const found = await access.supabase.from("pet_timeline_entries")
        .select("entry_id, pet_timeline_assets(asset_id, owner_user_id, pet_id, content_type)")
        .eq("entry_id", photoEntryId).eq("owner_user_id", access.user.id)
        .eq("pet_id", access.pet.pet_id).eq("kind", "photo").maybeSingle();
      if (found.error) {
        console.error("[memorial-hall] photo validation failed", { code: found.error.code });
        return privateJson({ error: "validation_unavailable" }, 503);
      }
      if (!found.data || !found.data.pet_timeline_assets?.some((asset: { owner_user_id: string; pet_id: string; content_type: string }) => asset.owner_user_id === access.user.id && asset.pet_id === access.pet.pet_id && asset.content_type.startsWith("image/"))) {
        return privateJson({ error: "invalid_selection" }, 400);
      }
    } else {
      const found = await access.supabase.from("life_archive_photo_moments")
        .select("moment_id, life_archive_photos(photo_id, content_type)")
        .eq("moment_id", photoEntryId).eq("owner_user_id", access.user.id)
        .eq("pet_id", access.pet.pet_id).maybeSingle();
      if (found.error) {
        console.error("[memorial-hall] photo validation failed", { code: found.error.code });
        return privateJson({ error: "validation_unavailable" }, 503);
      }
      if (!found.data || !found.data.life_archive_photos?.some((asset: { content_type: string }) => asset.content_type.startsWith("image/"))) {
        return privateJson({ error: "invalid_selection" }, 400);
      }
    }
  }

  const saved = await access.supabase.from("pet_memorial_hall_settings").upsert({
    owner_user_id: access.user.id,
    pet_id: access.pet.pet_id,
    selected_photo_source: photoSource,
    selected_photo_entry_id: photoEntryId,
    selected_letter_submission_id: null,
    personal_tribute: body.personalTribute.trim(),
    updated_at: new Date().toISOString(),
  }, { onConflict: "pet_id" }).select("pet_id").maybeSingle();
  if (saved.error || !saved.data) {
    const unavailable = missingSettingsTable(saved.error?.code) || missingTributeColumn(saved.error?.code, saved.error?.message);
    console.error("[memorial-hall] settings save failed", { code: saved.error?.code });
    return privateJson({ error: missingTributeColumn(saved.error?.code, saved.error?.message) ? "tribute_migration_required" : unavailable ? "unavailable" : "save_failed" }, unavailable ? 503 : 500);
  }
  return privateJson({ saved: true }, 200);
}
