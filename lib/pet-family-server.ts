import "server-only";

import { isUuid } from "@/lib/pet-first-archive";
import { privateJson, requirePetFirstUser, selectOwnedPet } from "@/lib/pet-first-archive-server";
import {
  familyErrorFromDatabase,
  isFamilyStoreMissing,
  mapFamilyOverview,
  type FamilyOverview,
  type PetPerson,
  type PetRole,
} from "@/lib/pet-family";
import type { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

type AuthClient = NonNullable<Awaited<ReturnType<typeof createSupabaseAuthServerClient>>>;

const SHARED_PET_SELECT = "pet_id, owner_user_id, pet_name, life_status, species, birthday, adopted_on, traits, walking_habits, special_behaviors, family_stories, created_at";

export type SharedPetRow = {
  pet_id: string;
  owner_user_id: string;
  pet_name: string;
  life_status: string | null;
  species: string | null;
  birthday: string | null;
  adopted_on: string | null;
  traits: string | null;
  walking_habits: string | null;
  special_behaviors: string | null;
  family_stories: string | null;
  created_at: string;
};

/**
 * Pets shared with this user (not their own), newest membership first.
 * Empty without an error when the family migration is not applied or nothing is
 * shared. Any other failure, or a shared pet whose row did not come back, sets
 * `error`, so a caller can tell an incomplete list from an empty one.
 */
export async function loadSharedPetRows(supabase: AuthClient): Promise<{ rows: SharedPetRow[]; error: { code: string } | null }> {
  const shared = await supabase.rpc("list_shared_pets");
  if (shared.error) {
    if (isFamilyStoreMissing(shared.error.code)) return { rows: [], error: null };
    console.error("[family] shared pets failed", { code: shared.error.code });
    return { rows: [], error: { code: shared.error.code || "shared_pets_failed" } };
  }
  const ids = ((shared.data ?? []) as { pet_id?: unknown }[])
    .map((row) => row.pet_id)
    .filter((id): id is string => typeof id === "string" && isUuid(id));
  if (!ids.length) return { rows: [], error: null };
  // Row access for these is the "Family can read shared pets" policy.
  const pets = await supabase.from("soul_trace_pets").select(SHARED_PET_SELECT).in("pet_id", ids);
  if (pets.error) {
    console.error("[family] shared pet rows failed", { code: pets.error.code });
    return { rows: [], error: { code: pets.error.code || "shared_pet_rows_failed" } };
  }
  const found = (pets.data ?? []) as SharedPetRow[];
  const rows = ids.flatMap((id) => found.filter((row) => row.pet_id === id));
  if (rows.length === ids.length) return { rows, error: null };
  console.error("[family] shared pet rows incomplete", { expected: ids.length, received: rows.length });
  return { rows, error: { code: "shared_pets_incomplete" } };
}

/** True once the family migration is applied (its functions answer). */
export async function isFamilySharingAvailable(supabase: AuthClient): Promise<boolean> {
  const probe = await supabase.rpc("list_shared_pets");
  return !probe.error || !isFamilyStoreMissing(probe.error.code);
}

/** The caller's role for a pet: owner, family, or null (no access). */
export async function resolvePetRole(supabase: AuthClient, userId: string, petId: string): Promise<PetRole | null | "unavailable"> {
  if (!isUuid(petId)) return null;
  const owned = await selectOwnedPet(supabase, userId, petId);
  if (owned.error) return "unavailable";
  if (owned.data) return "owner";
  const role = await supabase.rpc("pet_access_role", { p_pet_id: petId });
  if (role.error) {
    if (isFamilyStoreMissing(role.error.code)) return null;
    console.error("[family] role lookup failed", { code: role.error.code });
    return "unavailable";
  }
  return role.data === "family" ? "family" : null;
}

/** A shared pet's row, read through the family read policy. */
export async function selectSharedPet(supabase: AuthClient, petId: string) {
  const { data, error } = await supabase.from("soul_trace_pets").select(SHARED_PET_SELECT).eq("pet_id", petId).maybeSingle();
  return { data: data as SharedPetRow | null, error };
}

/**
 * API guard for features family members may use (reading the pet, walks).
 * Owner-only actions keep using requireOwnedPet.
 */
export async function requirePetAccess(petId: string) {
  const access = await requirePetFirstUser();
  if (!access.ok) return access;
  if (!isUuid(petId)) return { ok: false as const, response: privateJson({ error: "not_found" }, 404) };
  const role = await resolvePetRole(access.supabase, access.user.id, petId);
  if (role === "unavailable") return { ok: false as const, response: privateJson({ error: "unavailable" }, 503) };
  if (!role) return { ok: false as const, response: privateJson({ error: "not_found" }, 404) };
  const pet = role === "owner"
    ? await selectOwnedPet(access.supabase, access.user.id, petId)
    : await selectSharedPet(access.supabase, petId);
  if (pet.error || !pet.data) {
    if (pet.error) console.error("[family] pet read failed", { code: pet.error.code });
    return { ok: false as const, response: privateJson({ error: pet.error ? "unavailable" : "not_found" }, pet.error ? 503 : 404) };
  }
  return {
    ok: true as const,
    supabase: access.supabase,
    user: access.user,
    role,
    pet: {
      pet_id: pet.data.pet_id,
      owner_user_id: pet.data.owner_user_id,
      pet_name: pet.data.pet_name,
      life_status: pet.data.life_status ?? null,
    },
  };
}

/** Everyone who has or had access to the pet; empty before the family migration. */
export async function loadPetPeople(supabase: AuthClient, petId: string): Promise<PetPerson[]> {
  const people = await supabase.rpc("pet_people", { p_pet_id: petId });
  if (people.error) {
    if (!isFamilyStoreMissing(people.error.code)) console.error("[family] people failed", { code: people.error.code });
    return [];
  }
  return ((people.data ?? []) as Record<string, unknown>[]).flatMap((row) => {
    if (typeof row.user_id !== "string" || (row.role !== "owner" && row.role !== "family")) return [];
    return [{
      userId: row.user_id,
      displayName: typeof row.display_name === "string" ? row.display_name : null,
      role: row.role,
      active: row.active !== false,
    }];
  });
}

export type FamilyLoad = { status: "ok"; overview: FamilyOverview } | { status: "not_ready" } | { status: "not_found" } | { status: "unavailable" };

export async function loadFamilyOverview(supabase: AuthClient, petId: string): Promise<FamilyLoad> {
  const family = await supabase.rpc("pet_family", { p_pet_id: petId });
  if (family.error) {
    const mapped = familyErrorFromDatabase(family.error.message, family.error.code);
    if (mapped.error === "family_unavailable") return { status: "not_ready" };
    if (mapped.error === "not_found") return { status: "not_found" };
    console.error("[family] overview failed", { code: family.error.code });
    return { status: "unavailable" };
  }
  const overview = mapFamilyOverview(family.data);
  return overview ? { status: "ok", overview } : { status: "unavailable" };
}

type RpcError = { code?: string; message?: string } | null;

export function familyRpcFailure(error: RpcError) {
  const mapped = familyErrorFromDatabase(error?.message, error?.code);
  if (mapped.status >= 500 && mapped.error !== "family_unavailable") console.error("[family] change failed", { code: error?.code });
  return privateJson({ error: mapped.error }, mapped.status);
}
