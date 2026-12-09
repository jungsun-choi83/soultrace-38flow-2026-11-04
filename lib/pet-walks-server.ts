import "server-only";

import type { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
export { nameWalk, nameWalks } from "@/lib/pet-walks";

import {
  isWalkStoreMissing,
  mapWalkActivityRow,
  mapWalkRow,
  withWalkActivity,
  type WalkActivityResult,
  WALK_HISTORY_LIMIT,
  walkErrorFromDatabase,
  type PetWalk,
  type PetWalkState,
} from "@/lib/pet-walks";

type AuthClient = NonNullable<Awaited<ReturnType<typeof createSupabaseAuthServerClient>>>;

const WALK_SELECT =
  "walk_id, pet_id, started_at, ended_at, duration_seconds, started_by_user_id, ended_by_user_id, source, activity_sync_status";

export type WalkLoadResult =
  | { status: "ok"; state: PetWalkState }
  | { status: "not_ready" }
  | { status: "unavailable" };

/**
 * The pet's walk in progress plus its latest finished walks. Row access is the
 * database's can_access_pet() rule; callers have already checked the pet.
 */
export async function loadPetWalkState(supabase: AuthClient, petId: string): Promise<WalkLoadResult> {
  const [active, history] = await Promise.all([
    supabase
      .from("pet_walk_sessions")
      .select(WALK_SELECT)
      .eq("pet_id", petId)
      .is("ended_at", null)
      .maybeSingle(),
    supabase
      .from("pet_walk_sessions")
      .select(WALK_SELECT)
      .eq("pet_id", petId)
      .not("ended_at", "is", null)
      .order("started_at", { ascending: false })
      .limit(WALK_HISTORY_LIMIT),
  ]);
  const error = active.error ?? history.error;
  if (error) {
    if (isWalkStoreMissing(error.code)) return { status: "not_ready" };
    console.error("[walks] load failed", { code: error.code });
    return { status: "unavailable" };
  }
  const activeWalk = mapWalkRow(active.data);
  const walks = (history.data ?? []).map(mapWalkRow).filter((walk): walk is PetWalk => walk !== null);
  const activity = await loadWalkActivity(supabase, [...(activeWalk ? [activeWalk] : []), ...walks].map((walk) => walk.walkId));
  return {
    status: "ok",
    state: {
      active: activeWalk ? withWalkActivity(activeWalk, activity) : null,
      history: walks.map((walk) => withWalkActivity(walk, activity)),
      serverNow: new Date().toISOString(),
    },
  };
}

/**
 * Collar totals for these walks. Empty before migration_collar_activity.sql
 * (its columns do not exist yet) or when no collar records were stored.
 */
async function loadWalkActivity(supabase: AuthClient, walkIds: string[]): Promise<Map<string, WalkActivityResult>> {
  const result = new Map<string, WalkActivityResult>();
  if (!walkIds.length) return result;
  const { data, error } = await supabase
    .from("pet_walk_activity")
    .select("walk_id, walking_seconds, stroller_seconds, still_seconds, unknown_seconds, record_count")
    .in("walk_id", walkIds);
  if (error) {
    if (!isWalkStoreMissing(error.code) && error.code !== "42703" && error.code !== "PGRST204") {
      console.error("[walks] activity load failed", { code: error.code });
    }
    return result;
  }
  for (const row of data ?? []) {
    const mapped = mapWalkActivityRow(row);
    if (mapped) result.set(mapped.walkId, mapped.activity);
  }
  return result;
}

export type WalkChangeResult =
  | { ok: true; walk: PetWalk; already: boolean; serverNow: string }
  | { ok: false; status: number; error: string };

function changeResult(
  data: unknown,
  error: { code?: string; message?: string } | null,
  alreadyKey: "already_active" | "already_ended",
): WalkChangeResult {
  if (error) {
    const mapped = walkErrorFromDatabase(error.message, error.code);
    if (mapped.status >= 500 && mapped.error !== "walks_unavailable") {
      console.error("[walks] change failed", { code: error.code });
    }
    return { ok: false, ...mapped };
  }
  const walk = mapWalkRow(data);
  if (!walk) return { ok: false, status: 500, error: "walk_failed" };
  const value = data as Record<string, unknown>;
  return {
    ok: true,
    walk,
    already: value[alreadyKey] === true,
    serverNow: typeof value.server_now === "string" ? value.server_now : new Date().toISOString(),
  };
}

/** Starts a walk on the database clock, or returns the pet's walk already in progress. */
export async function startPetWalk(supabase: AuthClient, petId: string): Promise<WalkChangeResult> {
  const { data, error } = await supabase.rpc("start_pet_walk", { p_pet_id: petId });
  return changeResult(data, error, "already_active");
}

/** Ends the walk on the database clock. A walk that already ended is returned unchanged. */
export async function endPetWalk(supabase: AuthClient, petId: string, walkId: string): Promise<WalkChangeResult> {
  const { data, error } = await supabase.rpc("end_pet_walk", { p_pet_id: petId, p_walk_id: walkId });
  return changeResult(data, error, "already_ended");
}
