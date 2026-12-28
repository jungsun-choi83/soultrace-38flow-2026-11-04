import "server-only";

import { GUEST_PREVIEW_PET_ID, isMissingRelationError, seoulToday, type LifeStatus } from "@/lib/pet-first-archive";
import { takeRecentRowsPerPet } from "@/lib/home-memory-preview";
import type { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { canHaveThumbnail, storageKey, thumbnailPathFor, type StorageRef } from "@/lib/memory-media";
import { backfillThumbnails, signMediaRefs } from "@/lib/memory-media-server";
import { after } from "next/server";
import { loadSharedPetRows, resolvePetRole, selectSharedPet } from "@/lib/pet-family-server";
import type { PetRole } from "@/lib/pet-family";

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
  adoptedOn?: string | null;
  createdAt: string;
  entryDays: string[];
  letterCount: number;
  /** Small display copy for avatars and cards (falls back to the original). */
  avatarUrl: string | null;
  /** Full-resolution original, for full-bleed backgrounds. */
  avatarFullUrl?: string | null;
  /** "family" for a pet shared with this user; owned pets are "owner". */
  access?: PetRole;
};

/**
 * Opt in to pets shared with the user. Only screens family members may open pass it.
 * `strictShared` fails the whole load when the shared list could not be read in full.
 */
export type PetListOptions = { includeShared?: boolean; strictShared?: boolean };

type PetListRow = { pet_id: string; pet_name: string; created_at: string; life_status?: string | null; species?: string | null; birthday?: string | null };

/** Owned pets, then (when asked) pets shared with the user, each with its role. */
async function loadPetRowsFor(supabase: AuthClient, userId: string, options?: PetListOptions) {
  const [owned, shared] = await Promise.all([
    loadOwnedPetRows(supabase, userId),
    options?.includeShared ? loadSharedPetRows(supabase) : Promise.resolve({ rows: [], error: null }),
  ]);
  if (owned.error) return { error: owned.error, rows: [] as (PetListRow & { access: PetRole })[], sharedCount: 0 };
  if (shared.error && options?.strictShared) return { error: shared.error, rows: [] as (PetListRow & { access: PetRole })[], sharedCount: 0 };
  const ownedRows = ((owned.data ?? []) as PetListRow[]).map((row) => ({ ...row, access: "owner" as PetRole }));
  const ownedIds = new Set(ownedRows.map((row) => row.pet_id));
  const sharedRows = shared.rows
    .filter((row) => !ownedIds.has(row.pet_id))
    .map((row) => ({ ...row, access: "family" as PetRole }));
  return { error: null, rows: [...ownedRows, ...sharedRows], sharedCount: sharedRows.length };
}

/**
 * Only the owner's own uploads get missing thumbnails written; a family member
 * can read a shared pet's files but never writes into the owner's folder.
 */
function ownFiles(userId: string, refs: StorageRef[]) {
  return refs.filter((ref) => ref.path.startsWith(`${userId}/`));
}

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
  imageAssetId?: string | null;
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
  pet_timeline_assets: { asset_id: string; storage_bucket: string; storage_path: string; content_type: string; asset_order: number }[] | null;
};

async function loadOwnedPetRows(supabase: AuthClient, userId: string) {
  const petsFull = await supabase
    .from("soul_trace_pets")
    .select("pet_id, pet_name, life_status, species, birthday, adopted_on, created_at")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false });
  if (!petsFull.error || petsFull.error.code !== "42703") return petsFull;
  const withoutBirthday = await supabase
    .from("soul_trace_pets")
    .select("pet_id, pet_name, life_status, species, adopted_on, created_at")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false });
  if (!withoutBirthday.error || withoutBirthday.error.code !== "42703") return withoutBirthday;
  const base = await supabase
    .from("soul_trace_pets")
    .select("pet_id, pet_name, life_status, species, birthday, created_at")
    .eq("owner_user_id", userId)
    .order("created_at", { ascending: false });
  if (!base.error || base.error.code !== "42703") return base;
  return await supabase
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
  const ownMissing = ownFiles(userId, [...missingThumbnails.values()]);
  if (ownMissing.length) {
    after(() => backfillThumbnails(supabase, ownMissing));
  }
  return { displayUrl, originalUrl };
}

export type MemoriesPetChoice = Pick<HomePet, "petId" | "petName" | "lifeStatus" | "species" | "avatarUrl" | "avatarFullUrl" | "access">;

/**
 * The Memories screen only needs the pet list and avatars. Letters, Polaroids, recent covers,
 * and memory text are not read here; the screen loads its folder data separately.
 */
export async function loadMemoriesPets(supabase: AuthClient, userId: string, options?: PetListOptions): Promise<MemoriesPetChoice[] | null> {
  const petsResult = await loadPetRowsFor(supabase, userId, options);
  const avatarEntries = supabase
    .from("pet_timeline_entries")
    .select("pet_id, pet_timeline_assets(asset_id, storage_bucket, storage_path, content_type, asset_order)");
  const entriesResult = timelineRelationMissing || petsResult.error
    ? { data: [] as Pick<EntryRow, "pet_id" | "pet_timeline_assets">[], error: null }
    : await (petsResult.sharedCount
      ? avatarEntries.in("pet_id", petsResult.rows.map((pet) => pet.pet_id))
      : avatarEntries.eq("owner_user_id", userId))
      .order("created_at", { ascending: false })
      .limit(400);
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
  const petRows = petsResult.rows;
  const avatars = petRows.map((pet) => avatarImageFor(pet.pet_id, entries));
  const { displayUrl, originalUrl } = await signPetImages(supabase, userId, avatars);
  return petRows.map((pet, index) => ({
    access: pet.access,
    petId: pet.pet_id,
    petName: pet.pet_name,
    lifeStatus: ((pet as { life_status?: LifeStatus }).life_status ?? "unspecified") as LifeStatus,
    species: (pet as { species?: string | null }).species ?? null,
    avatarUrl: displayUrl(avatars[index]),
    avatarFullUrl: originalUrl(avatars[index]),
  }));
}

export async function loadPetHome(supabase: AuthClient, userId: string, options?: PetListOptions) {
  const petsResult = await loadPetRowsFor(supabase, userId, options);
  if (petsResult.error) {
    console.error("[pet-first] home load failed", { pets: petsResult.error.code });
    return null;
  }
  // Memories of every listed pet: the owner's own rows, or (with shared pets) by
  // pet, where the database's family read policy limits what is returned.
  const petIds = petsResult.rows.map((pet) => pet.pet_id);
  const timelineFor = (select: string) => {
    const query = supabase.from("pet_timeline_entries").select(select);
    return (petsResult.sharedCount ? query.in("pet_id", petIds) : query.eq("owner_user_id", userId))
      .order("created_at", { ascending: false })
      .limit(400);
  };

  const [lettersResult, entriesResult, polaroidResult] = await Promise.all([
    supabase
      .from("soul_trace_submissions")
      .select("pet_id")
      .eq("owner_user_id", userId),
    timelineRelationMissing
      ? Promise.resolve({ data: [] as EntryRow[], error: null })
      : timelineFor("entry_id, pet_id, kind, title, story, happened_on, created_at, favorite, pet_timeline_assets(asset_id, storage_bucket, storage_path, content_type, asset_order)"),
    supabase
      .from("seasonal_polaroid_results")
      .select("result_id, pet_id, pet_name, created_at")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const entriesResultResolved = entriesResult.error?.code === "42703" && !timelineRelationMissing
    ? await timelineFor("entry_id, pet_id, kind, title, story, happened_on, created_at, pet_timeline_assets(asset_id, storage_bucket, storage_path, content_type, asset_order)")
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

  const entries = (entriesResultResolved.error ? [] : entriesResultResolved.data ?? []) as unknown as EntryRow[];
  const letters = lettersResult.data ?? [];

  const firstImage = (assets: TimelineAssetRow[]) => [...assets]
    .sort((a, b) => a.asset_order - b.asset_order)
    .find((asset) => asset.content_type.startsWith("image/"));
  const petRows = petsResult.rows;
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
    access: pet.access,
    petId: pet.pet_id,
    petName: pet.pet_name,
    lifeStatus: ((pet as { life_status?: LifeStatus }).life_status ?? "unspecified") as LifeStatus,
    species: (pet as { species?: string | null }).species ?? null,
    birthday: (pet as { birthday?: string | null }).birthday ?? null,
    adoptedOn: (pet as { adopted_on?: string | null }).adopted_on ?? null,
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
    imageAssetId: recentImages[index]?.asset_id ?? null,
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
      imageAssetId: null,
      favorite: false,
    }];
  });

  return { pets, recent: [...recent, ...polaroidRecent] };
}

export async function loadPetProfile(supabase: AuthClient, userId: string, petId: string) {
  const [petResult, lettersResult] = await Promise.all([
    (async () => {
      // Optional profile columns can be deployed independently. Retry narrower
      // projections while retaining life_status for the Screen 35 branch.
      const projections = [
        "pet_id, pet_name, life_status, species, birthday, adopted_on, traits, walking_habits, special_behaviors, family_stories",
        "pet_id, pet_name, life_status, species, birthday, adopted_on, traits",
        "pet_id, pet_name, life_status, species, birthday, adopted_on",
        "pet_id, pet_name, life_status, species, traits",
        "pet_id, pet_name, life_status, species",
        "pet_id, pet_name, life_status",
        "pet_id, pet_name, created_at",
      ];
      let lastError: { code?: string } | null = null;
      for (const columns of projections) {
        const result = await supabase
          .from("soul_trace_pets")
          .select(columns)
          .eq("pet_id", petId)
          .eq("owner_user_id", userId)
          .maybeSingle();
        if (!result.error) return { data: result.data as Record<string, unknown> | null, error: null };
        lastError = result.error;
        if (result.error.code !== "42703") return { data: null, error: result.error };
      }
      return { data: null, error: lastError };
    })(),
    supabase
      .from("soul_trace_submissions")
      .select("submission_id", { count: "exact", head: true })
      .eq("pet_id", petId)
      .eq("owner_user_id", userId),
  ]);
  const pet = petResult;
  if (pet.error) {
    console.error("[pet-first] profile load failed", { code: pet.error.code });
    return { status: "unavailable" as const };
  }
  if (!pet.data || pet.data.pet_id !== petId) return { status: "not_found" as const };
  const row = pet.data as {
    pet_id: string;
    pet_name: string;
    life_status?: LifeStatus | null;
    species?: string | null;
    birthday?: string | null;
    adopted_on?: string | null;
    traits?: string | null;
    walking_habits?: string | null;
    special_behaviors?: string | null;
    family_stories?: string | null;
  };
  return {
    status: "ok" as const,
    profile: {
      petId: row.pet_id,
      petName: row.pet_name,
      lifeStatus: row.life_status ?? "unspecified",
      species: row.species ?? null,
      birthday: row.birthday ?? null,
      adoptedOn: row.adopted_on ?? null,
      traits: row.traits ?? null,
      walkingHabits: row.walking_habits ?? null,
      specialBehaviors: row.special_behaviors ?? null,
      familyStories: row.family_stories ?? null,
      letterCount: lettersResult.error ? 0 : lettersResult.count ?? 0,
      access: "owner" as PetRole,
    },
  };
}

/**
 * The profile of an owned pet, or of a pet shared with this user (access
 * "family"). Only screens family members may open use this; every other screen
 * keeps loadPetProfile, which finds owned pets only. Letters stay the owner's.
 */
export async function loadAccessiblePetProfile(supabase: AuthClient, userId: string, petId: string) {
  const owned = await loadPetProfile(supabase, userId, petId);
  if (owned.status !== "not_found") return owned;
  const role = await resolvePetRole(supabase, userId, petId);
  if (role === "unavailable") return { status: "unavailable" as const };
  if (role !== "family") return { status: "not_found" as const };
  const shared = await selectSharedPet(supabase, petId);
  if (shared.error) {
    console.error("[family] shared profile load failed", { code: shared.error.code });
    return { status: "unavailable" as const };
  }
  if (!shared.data) return { status: "not_found" as const };
  const lifeStatus = shared.data.life_status;
  return {
    status: "ok" as const,
    profile: {
      petId: shared.data.pet_id,
      petName: shared.data.pet_name,
      lifeStatus: (lifeStatus === "living" || lifeStatus === "memorial" ? lifeStatus : "unspecified") as LifeStatus,
      species: shared.data.species ?? null,
      birthday: shared.data.birthday ?? null,
      adoptedOn: shared.data.adopted_on ?? null,
      traits: shared.data.traits ?? null,
      walkingHabits: shared.data.walking_habits ?? null,
      specialBehaviors: shared.data.special_behaviors ?? null,
      familyStories: shared.data.family_stories ?? null,
      letterCount: 0,
      access: "family" as PetRole,
    },
  };
}

/** `access` is "family" for a pet shared with the viewer; absent or "owner" for their own pet. */
export type PetProfile = Omit<Extract<Awaited<ReturnType<typeof loadPetProfile>>, { status: "ok" }>["profile"], "access"> & { access?: PetRole };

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
    walkingHabits: null,
    specialBehaviors: null,
    familyStories: null,
    letterCount: 0,
    access: "owner",
  };
}

/** The owner's pets, newest first, with only what a route needs to choose one. Null when unreadable. */
export async function listOwnedPetRefs(supabase: AuthClient, userId: string) {
  const petsResult = await loadOwnedPetRows(supabase, userId);
  if (petsResult.error) {
    console.error("[pet-first] pet list failed", { code: petsResult.error.code });
    return null;
  }
  return (petsResult.data ?? []).map((pet) => ({
    petId: pet.pet_id as string,
    petName: pet.pet_name as string,
    lifeStatus: ((pet as { life_status?: LifeStatus }).life_status ?? "unspecified") as LifeStatus,
  }));
}

export async function pickOwnedPet(
  supabase: AuthClient,
  userId: string,
  prefer?: LifeStatus,
) {
  const pets = await listOwnedPetRefs(supabase, userId);
  if (!pets) return null;
  if (prefer) return pets.find((pet) => pet.lifeStatus === prefer) ?? null;
  return pets[0] ?? null;
}
