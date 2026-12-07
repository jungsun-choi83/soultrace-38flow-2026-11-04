import "server-only";

import { GUEST_PREVIEW_PET_ID, isMissingRelationError, seoulToday, type LifeStatus } from "@/lib/pet-first-archive";
import { takeRecentRowsPerPet } from "@/lib/home-memory-preview";
import type { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { canHaveThumbnail, storageKey, thumbnailPathFor, type StorageRef } from "@/lib/memory-media";
import { backfillThumbnails, signMediaRefs } from "@/lib/memory-media-server";
import { after } from "next/server";

let timelineRelationMissing = false;

function noteTimelineAvailability(code: string | undefined | null) {
  if (isMissingRelationError(code)) timelineRelationMissing = true;
}

export function skipPetTimelineQuery() {
  return timelineRelationMissing;
}

export function rememberMissingTimeline(code: string | undefined | null) {
  noteTimelineAvailability(code);
}

type AuthClient = NonNullable<Awaited<ReturnType<typeof createSupabaseAuthServerClient>>>;

export type HomePet = {
  petId: string;
  petName: string;
  lifeStatus: LifeStatus;
  species: string | null;
  birthday: string | null;
  createdAt: string;
  entryDays: string[];
  letterCount: number;
  /** Small display copy for avatars and cards (falls back to the original). */
  avatarUrl: string | null;
  /** Full-resolution original, for full-bleed backgrounds. */
  avatarFullUrl?: string | null;
};

export type HomeRecent = {
  entryId: string;
  petId: string;
  petName: string;
  kind: "photo" | "video" | "text";
  title: string | null;
  story: string | null;
  happenedOn: string | null;
  createdAt: string;
  imageUrl: string | null;
  favorite: boolean;
};

type EntryRow = {
  entry_id: string;
  pet_id: string;
  kind: "photo" | "video" | "text";
  title: string | null;
  story: string | null;
  happened_on: string | null;
  created_at: string;
  favorite?: boolean | null;
  pet_timeline_assets: { storage_bucket: string; storage_path: string; content_type: string; asset_order: number }[] | null;
};

async function loadOwnedPetRows(supabase: AuthClient, userId: string) {
  const petsFull = await supabase
    .from("soul_trace_pets")
    .select("pet_id, pet_name, life_status, species, birthday, created_at")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false });
  if (!petsFull.error || petsFull.error.code !== "42703") return petsFull;
  const withoutBirthday = await supabase
    .from("soul_trace_pets")
    .select("pet_id, pet_name, life_status, species, created_at")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false });
  return !withoutBirthday.error || withoutBirthday.error.code !== "42703"
    ? withoutBirthday
    : await supabase
      .from("soul_trace_pets")
      .select("pet_id, pet_name, created_at")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: false });
}

type TimelineAssetRow = NonNullable<EntryRow["pet_timeline_assets"]>[number];

/** The avatar is the first image of the pet's newest memories, as before. */
function avatarImageFor(petId: string, entries: readonly Pick<EntryRow, "pet_id" | "pet_timeline_assets">[]) {
  return entries
    .filter((entry) => entry.pet_id === petId)
    .flatMap((entry) => entry.pet_timeline_assets ?? [])
    .filter((asset) => asset.content_type.startsWith("image/"))
    .sort((a, b) => a.asset_order - b.asset_order)[0];
}

/**
 * Signs pet images for display in one batch per bucket, reusing this owner's still-fresh links.
 * `displayUrl` prefers the small thumbnail; `originalUrl` is the full-resolution original.
 */
async function signPetImages(supabase: AuthClient, userId: string, images: readonly (TimelineAssetRow | undefined)[]) {
  const shown = images.filter((asset): asset is TimelineAssetRow => Boolean(asset));
  const signed = await signMediaRefs(supabase, shown.flatMap((asset) => canHaveThumbnail(asset.content_type, asset.storage_path)
    ? [{ bucket: asset.storage_bucket, path: asset.storage_path }, { bucket: asset.storage_bucket, path: thumbnailPathFor(asset.storage_path) }]
    : [{ bucket: asset.storage_bucket, path: asset.storage_path }]), userId);
  const missingThumbnails = new Map<string, StorageRef>();
  const originalUrl = (asset: TimelineAssetRow | undefined) => asset ? signed.get(storageKey(asset.storage_bucket, asset.storage_path)) ?? null : null;
  const displayUrl = (asset: TimelineAssetRow | undefined) => {
    const original = originalUrl(asset);
    if (!asset || !original || !canHaveThumbnail(asset.content_type, asset.storage_path)) return original;
    const thumb = signed.get(storageKey(asset.storage_bucket, thumbnailPathFor(asset.storage_path))) ?? null;
    if (!thumb) missingThumbnails.set(storageKey(asset.storage_bucket, asset.storage_path), { bucket: asset.storage_bucket, path: asset.storage_path });
    return thumb ?? original;
  };
  for (const asset of shown) displayUrl(asset);
  if (missingThumbnails.size) {
    after(() => backfillThumbnails(supabase, [...missingThumbnails.values()]));
  }
  return { displayUrl, originalUrl };
}

export type MemoriesPetChoice = Pick<HomePet, "petId" | "petName" | "lifeStatus" | "species" | "avatarUrl" | "avatarFullUrl">;

/**
 * The Memories screen only needs the pet list and avatars. Letters, Polaroids, recent covers,
 * and memory text are not read here; the screen loads its folder data separately.
 */
export async function loadMemoriesPets(supabase: AuthClient, userId: string): Promise<MemoriesPetChoice[] | null> {
  const [petsResult, entriesResult] = await Promise.all([
    loadOwnedPetRows(supabase, userId),
    timelineRelationMissing
      ? Promise.resolve({ data: [] as Pick<EntryRow, "pet_id" | "pet_timeline_assets">[], error: null })
      : supabase
        .from("pet_timeline_entries")
        .select("pet_id, pet_timeline_assets(storage_bucket, storage_path, content_type, asset_order)")
        .eq("owner_user_id", userId)
        .order("created_at", { ascending: false })
        .limit(400),
  ]);
  if (petsResult.error) {
    console.error("[pet-first] memories pet list failed", { code: petsResult.error.code });
    return null;
  }
  noteTimelineAvailability(entriesResult.error?.code);
  if (entriesResult.error && !isMissingRelationError(entriesResult.error.code)) {
    console.error("[pet-first] timeline unavailable", { code: entriesResult.error.code });
    return null;
  }
  const entries = (entriesResult.error ? [] : entriesResult.data ?? []) as Pick<EntryRow, "pet_id" | "pet_timeline_assets">[];
  const petRows = petsResult.data ?? [];
  const avatars = petRows.map((pet) => avatarImageFor(pet.pet_id, entries));
  const { displayUrl, originalUrl } = await signPetImages(supabase, userId, avatars);
  return petRows.map((pet, index) => ({
    petId: pet.pet_id,
    petName: pet.pet_name,
    lifeStatus: ((pet as { life_status?: LifeStatus }).life_status ?? "unspecified") as LifeStatus,
    species: (pet as { species?: string | null }).species ?? null,
    avatarUrl: displayUrl(avatars[index]),
    avatarFullUrl: originalUrl(avatars[index]),
  }));
}

export async function loadPetHome(supabase: AuthClient, userId: string) {
  const petsResult = await loadOwnedPetRows(supabase, userId);
  if (petsResult.error) {
    console.error("[pet-first] home load failed", { pets: petsResult.error.code });
    return null;
  }

  const [lettersResult, entriesResult, polaroidResult] = await Promise.all([
    supabase
      .from("soul_trace_submissions")
      .select("pet_id")
      .eq("owner_user_id", userId),
    timelineRelationMissing
      ? Promise.resolve({ data: [] as EntryRow[], error: null })
      : supabase
        .from("pet_timeline_entries")
        .select("entry_id, pet_id, kind, title, story, happened_on, created_at, favorite, pet_timeline_assets(storage_bucket, storage_path, content_type, asset_order)")
        .eq("owner_user_id", userId)
        .order("created_at", { ascending: false })
        .limit(400),
    supabase
      .from("seasonal_polaroid_results")
      .select("result_id, pet_id, pet_name, created_at")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const entriesResultResolved = entriesResult.error?.code === "42703" && !timelineRelationMissing
    ? await supabase
      .from("pet_timeline_entries")
      .select("entry_id, pet_id, kind, title, story, happened_on, created_at, pet_timeline_assets(storage_bucket, storage_path, content_type, asset_order)")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: false })
      .limit(400)
    : entriesResult;

  noteTimelineAvailability(entriesResultResolved.error?.code);

  if (lettersResult.error) {
    console.error("[pet-first] letters unavailable", { code: lettersResult.error.code });
    return null;
  }

  if (entriesResultResolved.error && !isMissingRelationError(entriesResultResolved.error.code)) {
    console.error("[pet-first] timeline unavailable", { code: entriesResultResolved.error.code });
    return null;
  }

  const entries = (entriesResultResolved.error ? [] : entriesResultResolved.data ?? []) as EntryRow[];
  const letters = lettersResult.data ?? [];

  const firstImage = (assets: TimelineAssetRow[]) => [...assets]
    .sort((a, b) => a.asset_order - b.asset_order)
    .find((asset) => asset.content_type.startsWith("image/"));
  const petRows = petsResult.data ?? [];
  const avatarImages = petRows.map((pet) => avatarImageFor(pet.pet_id, entries));
  const monthKey = seoulToday().slice(0, 7);

  const coverIds = new Set(petRows.flatMap((pet) => {
    const shots = entries.filter((entry) =>
      entry.pet_id === pet.pet_id &&
      entry.kind === "photo" &&
      (entry.happened_on ?? entry.created_at).slice(0, 7) === monthKey &&
      (entry.pet_timeline_assets ?? []).some((asset) => asset.content_type.startsWith("image/"))
    );
    const best = shots.find((entry) => entry.favorite) ?? shots[0];
    return best ? [best.entry_id] : [];
  }));

  const prioritizedEntries = [
    ...entries.filter((entry) => coverIds.has(entry.entry_id)),
    ...entries.filter((entry) => !coverIds.has(entry.entry_id)),
  ];

  const recentEntries = takeRecentRowsPerPet(prioritizedEntries, (entry) => entry.pet_id, 6);
  const recentImages = recentEntries.map((entry) => firstImage(entry.pet_timeline_assets ?? []));

  // Avatars and recent covers, signed in one batch per bucket (originals plus their display thumbnails).
  const { displayUrl, originalUrl } = await signPetImages(supabase, userId, [...avatarImages, ...recentImages]);

  const pets: HomePet[] = petRows.map((pet, index) => ({
    petId: pet.pet_id,
    petName: pet.pet_name,
    lifeStatus: ((pet as { life_status?: LifeStatus }).life_status ?? "unspecified") as LifeStatus,
    species: (pet as { species?: string | null }).species ?? null,
    birthday: (pet as { birthday?: string | null }).birthday ?? null,
    createdAt: pet.created_at,
    entryDays: entries
      .filter((entry) => entry.pet_id === pet.pet_id)
      .map((entry) => entry.happened_on ?? entry.created_at.slice(0, 10)),
    letterCount: letters.filter((letter) => letter.pet_id === pet.pet_id).length,
    avatarUrl: displayUrl(avatarImages[index]),
    avatarFullUrl: originalUrl(avatarImages[index]),
  }));
  const names = new Map(pets.map((pet) => [pet.petId, pet.petName]));

  const recent: HomeRecent[] = recentEntries.map((entry, index) => ({
    entryId: entry.entry_id,
    petId: entry.pet_id,
    petName: names.get(entry.pet_id) ?? "",
    kind: entry.kind,
    title: entry.title,
    story: entry.story,
    happenedOn: entry.happened_on,
    createdAt: entry.created_at,
    imageUrl: displayUrl(recentImages[index]),
    favorite: Boolean(entry.favorite),
  }));
  if (polaroidResult.error && !isMissingRelationError(polaroidResult.error.code) && polaroidResult.error.code !== "42703" && polaroidResult.error.code !== "PGRST204") {
    console.error("[pet-first] optional Polaroid home read failed", { code: polaroidResult.error.code });
  }
  const polaroidRecent: HomeRecent[] = (polaroidResult.error ? [] : polaroidResult.data ?? []).flatMap((row) => {
    if (!row.pet_id || !row.result_id || !row.created_at) return [];
    const created = new Date(row.created_at);
    if (Number.isNaN(created.getTime())) return [];
    return [{
      entryId: `polaroid:${row.result_id}`,
      petId: row.pet_id,
      petName: row.pet_name ?? names.get(row.pet_id) ?? "",
      kind: "photo" as const,
      title: row.pet_name ?? null,
      story: null,
      happenedOn: seoulToday(created),
      createdAt: row.created_at,
      imageUrl: `/api/account-result/seasonal-polaroid?resultId=${encodeURIComponent(row.result_id)}`,
      favorite: false,
    }];
  });

  return { pets, recent: [...recent, ...polaroidRecent] };
}

export async function loadPetProfile(supabase: AuthClient, userId: string, petId: string) {
  const [petResult, lettersResult] = await Promise.all([
    supabase
      .from("soul_trace_pets")
      .select("pet_id, pet_name, life_status, species, birthday, adopted_on, traits")
      .eq("pet_id", petId)
      .eq("owner_user_id", userId)
      .maybeSingle(),
    supabase
      .from("soul_trace_submissions")
      .select("submission_id", { count: "exact", head: true })
      .eq("pet_id", petId)
      .eq("owner_user_id", userId),
  ]);
  const pet = !petResult.error || petResult.error.code !== "42703"
    ? petResult
    : await supabase
      .from("soul_trace_pets")
      .select("pet_id, pet_name, created_at")
      .eq("pet_id", petId)
      .eq("owner_user_id", userId)
      .maybeSingle();
  if (pet.error) {
    console.error("[pet-first] profile load failed", { code: pet.error.code });
    return { status: "unavailable" as const };
  }
  if (!pet.data || pet.data.pet_id !== petId) return { status: "not_found" as const };
  return {
    status: "ok" as const,
    profile: {
      petId: pet.data.pet_id,
      petName: pet.data.pet_name,
      lifeStatus: ((pet.data as { life_status?: LifeStatus }).life_status ?? "unspecified") as LifeStatus,
      species: (pet.data as { species?: string | null }).species ?? null,
      birthday: (pet.data as { birthday?: string | null }).birthday ?? null,
      adoptedOn: (pet.data as { adopted_on?: string | null }).adopted_on ?? null,
      traits: (pet.data as { traits?: string | null }).traits ?? null,
      letterCount: lettersResult.error ? 0 : lettersResult.count ?? 0,
    },
  };
}

export type PetProfile = Extract<Awaited<ReturnType<typeof loadPetProfile>>, { status: "ok" }>["profile"];

/** Layout-only pet so screens can open before a session exists. Not a database row. */
export function guestPreviewProfile(lifeStatus: LifeStatus = "living"): PetProfile {
  return {
    petId: GUEST_PREVIEW_PET_ID,
    petName: "우리 아이",
    lifeStatus,
    species: null,
    birthday: null,
    adoptedOn: null,
    traits: null,
    letterCount: 0,
  };
}

export async function pickOwnedPet(
  supabase: AuthClient,
  userId: string,
  prefer?: LifeStatus,
) {
  const petsResult = await loadOwnedPetRows(supabase, userId);
  if (petsResult.error) {
    console.error("[pet-first] pet list failed", { code: petsResult.error.code });
    return null;
  }
  const pets = (petsResult.data ?? []).map((pet) => ({
    petId: pet.pet_id as string,
    petName: pet.pet_name as string,
    lifeStatus: ((pet as { life_status?: LifeStatus }).life_status ?? "unspecified") as LifeStatus,
  }));
  if (prefer) return pets.find((pet) => pet.lifeStatus === prefer) ?? null;
  return pets[0] ?? null;
}
