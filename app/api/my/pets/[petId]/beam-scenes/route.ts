import { beamDualDisplay, createBeamSceneDraft, isBeamPlace } from "@/lib/memory-library";
import { isUuid } from "@/lib/pet-first-archive";
import { privateJson, requireOwnedPet } from "@/lib/pet-first-archive-server";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;

  const result = await access.supabase
    .from("beam_scene_previews")
    .select("scene_id, title, happened_on, place_kind, original_asset_id, derivative_asset_id, dual_display, playback_ready, created_at")
    .eq("owner_user_id", access.user.id)
    .eq("pet_id", access.pet.pet_id)
    .order("created_at", { ascending: false });

  if (result.error) {
    if (result.error.code === "PGRST205" || result.error.code === "42P01") {
      return privateJson({ scenes: [], persistAvailable: false, hardwarePlayback: false }, 200);
    }
    console.error("[beam-scene] load failed", { code: result.error.code });
    return privateJson({ error: "unavailable" }, 503);
  }

  return privateJson({
    scenes: result.data ?? [],
    persistAvailable: true,
    hardwarePlayback: false,
  }, 200);
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ petId: string }> },
) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return privateJson({ error: "invalid_scene" }, 400);
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 80) : "";
  const place = isBeamPlace(body.place) ? body.place : "home";
  const happenedOn = typeof body.happenedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.happenedOn) ? body.happenedOn : null;
  const originalAssetId = typeof body.originalAssetId === "string" && isUuid(body.originalAssetId) ? body.originalAssetId : null;
  const backgroundAssetId = typeof body.backgroundAssetId === "string" && isUuid(body.backgroundAssetId) ? body.backgroundAssetId : null;
  const requestedAssetIds = [...new Set([originalAssetId, backgroundAssetId].filter((value): value is string => Boolean(value)))];
  if (requestedAssetIds.length) {
    const timelineAssets = await access.supabase
      .from("pet_timeline_assets")
      .select("asset_id, content_type")
      .eq("owner_user_id", access.user.id)
      .eq("pet_id", access.pet.pet_id)
      .in("asset_id", requestedAssetIds);
    if (timelineAssets.error && timelineAssets.error.code !== "42P01" && timelineAssets.error.code !== "PGRST205") {
      console.error("[beam-scene] selected asset validation failed", { code: timelineAssets.error.code });
      return privateJson({ error: "unavailable" }, 503);
    }
    const validIds = new Set((timelineAssets.data ?? []).filter((row) => row.content_type.startsWith("image/")).map((row) => row.asset_id));
    const remaining = requestedAssetIds.filter((assetId) => !validIds.has(assetId));
    if (remaining.length) {
      const legacyAssets = await access.supabase
        .from("life_archive_photos")
        .select("photo_id, moment_id")
        .eq("owner_user_id", access.user.id)
        .in("photo_id", remaining);
      if (legacyAssets.error && legacyAssets.error.code !== "42P01" && legacyAssets.error.code !== "PGRST205") {
        console.error("[beam-scene] legacy asset validation failed", { code: legacyAssets.error.code });
        return privateJson({ error: "unavailable" }, 503);
      }
      const moments = (legacyAssets.data ?? []).map((row) => row.moment_id);
      if (moments.length) {
        const ownedMoments = await access.supabase
          .from("life_archive_photo_moments")
          .select("moment_id")
          .eq("owner_user_id", access.user.id)
          .eq("pet_id", access.pet.pet_id)
          .in("moment_id", moments);
        if (ownedMoments.error) {
          console.error("[beam-scene] legacy memory validation failed", { code: ownedMoments.error.code });
          return privateJson({ error: "unavailable" }, 503);
        }
        const validMoments = new Set((ownedMoments.data ?? []).map((row) => row.moment_id));
        for (const row of legacyAssets.data ?? []) if (validMoments.has(row.moment_id)) validIds.add(row.photo_id);
      }
    }
    if (requestedAssetIds.some((assetId) => !validIds.has(assetId))) return privateJson({ error: "invalid_asset" }, 400);
  }
  const draft = createBeamSceneDraft({
    petId: access.pet.pet_id,
    title,
    place,
    happenedOn,
    assetId: originalAssetId,
  });
  const dual = beamDualDisplay(draft);

  const inserted = await access.supabase
    .from("beam_scene_previews")
    .insert({
      owner_user_id: access.user.id,
      pet_id: access.pet.pet_id,
      title: draft.title || null,
      happened_on: draft.happenedOn,
      place_kind: draft.place,
      original_asset_id: originalAssetId,
      derivative_asset_id: null,
      dual_display: {
        ...dual,
        left: {
          ...dual.left,
          source: backgroundAssetId ? "archive_photo" : "place",
          assetId: backgroundAssetId,
        },
      },
      playback_ready: false,
    })
    .select("scene_id")
    .single();

  if (inserted.error) {
    if (inserted.error.code === "PGRST205" || inserted.error.code === "42P01") {
      return privateJson({ persisted: false, hardwarePlayback: false, dualDisplay: dual }, 200);
    }
    console.error("[beam-scene] save failed", { code: inserted.error.code });
    return privateJson({ error: "save_failed" }, 500);
  }
  return privateJson({
    sceneId: inserted.data?.scene_id,
    persisted: true,
    hardwarePlayback: false,
    dualDisplay: dual,
  }, 201);
}
