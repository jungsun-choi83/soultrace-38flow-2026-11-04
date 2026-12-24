import { NextResponse } from "next/server";

import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { requireOwnedPet } from "@/lib/pet-first-archive-server";
import { persistedPolaroidOccasionId } from "@/lib/seasonal-polaroid-occasion";
import { freeTrialResultObjectKey } from "@/lib/free-trial-persistence-contract";
import { freeTrialPersistenceEnabled } from "@/lib/free-trial-persistence-server";

export const dynamic = "force-dynamic";

// A direct link must still open after the first hundred newer creations.
// Order by ID as well so equal creation dates do not shift between pages.
async function readPages<T>(query: {
  range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code: string } | null }>;
}) {
  const data: T[] = [];
  for (;;) {
    const page = await query.range(data.length, data.length + 99);
    if (page.error) return { data: null, error: page.error };
    data.push(...(page.data ?? []));
    if (!page.data || page.data.length < 100) return { data, error: null };
  }
}

/**
 * Returns only the authenticated user's safe Seasonal Polaroid metadata.
 * Image object keys are deliberately kept server-side; the existing private
 * result endpoint is used to retrieve each image after authentication.
 */
export async function GET(request: Request): Promise<Response> {
  const auth = await createSupabaseAuthServerClient();
  const user = auth ? (await auth.auth.getUser()).data.user : null;
  if (!user) return NextResponse.json({ error: "authentication_required" }, { status: 401 });

  const requestedPetId = new URL(request.url).searchParams.get("petId")?.trim() ?? "";
  if (requestedPetId) {
    const petAccess = await requireOwnedPet(requestedPetId);
    if (!petAccess.ok || petAccess.user.id !== user.id) {
      return NextResponse.json({ error: "pet_not_found" }, { status: 404 });
    }
  }

  const db = createSupabaseServerClient();
  if (!db) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });

  let query = db
    .from("seasonal_polaroid_results")
    .select(
      "result_id, pet_id, pet_name, species, status, theme_id, costume_id, generation_metadata, memo_line_1, memo_line_2, memo_line_3, memo_line_4, memo_locale, created_at",
    )
    .eq("owner_user_id", user.id);
  if (requestedPetId) query = query.eq("pet_id", requestedPetId);
  const full = await readPages(query.order("created_at", { ascending: false }).order("result_id"));

  let data = full.data;
  let error = full.error;
  if ((error?.code === "42703" || error?.code === "PGRST204") && !requestedPetId) {
    const legacy = await readPages(db.from("seasonal_polaroid_results")
      .select("result_id, pet_name, species, status, theme_id, costume_id, generation_metadata, memo_line_1, memo_line_2, memo_line_3, memo_line_4, memo_locale, created_at")
      .eq("owner_user_id", user.id)
      .order("created_at", { ascending: false })
      .order("result_id"));
    data = legacy.data?.map((row) => ({ ...row, pet_id: null })) ?? null;
    error = legacy.error;
  }

  if (error) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });

  let trialResults: Array<{ result_id: string; pet_id: string; registered_pet_id: string | null; style: string; theme: string; aspect_ratio: string; created_at: string; pet_name: string; life_status: string }> = [];
  if (freeTrialPersistenceEnabled()) {
    let trialPetsQuery = db.from("free_trial_pets")
      .select("pet_id, registered_pet_id, pet_name, life_status")
      .eq("owner_user_id", user.id)
      .is("guest_session_hash", null);
    if (requestedPetId) trialPetsQuery = trialPetsQuery.eq("registered_pet_id", requestedPetId);
    const { data: trialPets, error: trialPetError } = await trialPetsQuery;
    if (trialPetError) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    const trialPetsById = new Map((trialPets ?? []).map((pet) => [pet.pet_id, pet]));
    const trialPetIds = [...trialPetsById.keys()];
    if (trialPetIds.length) {
      const { data: rows, error: trialResultError } = await readPages(db.from("free_trial_results")
        .select("result_id, pet_id, registered_pet_id, object_key, style, theme, aspect_ratio, created_at")
        .eq("owner_user_id", user.id)
        .is("guest_session_hash", null)
        .in("pet_id", trialPetIds)
        .order("created_at", { ascending: false })
        .order("result_id"));
      if (trialResultError) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      trialResults = (rows ?? []).flatMap((row) => {
        const pet = trialPetsById.get(row.pet_id);
        // Registration links the trial pet and its results. Older rows can
        // lack the second link, but conflicting IDs must never be reconciled by name.
        if (!pet?.registered_pet_id || typeof pet.pet_name !== "string") return [];
        if (row.registered_pet_id && row.registered_pet_id !== pet.registered_pet_id) return [];
        if (!row.object_key || row.object_key !== freeTrialResultObjectKey(row.result_id)) return [];
        return [{ ...row, registered_pet_id: pet.registered_pet_id, pet_name: pet.pet_name, life_status: pet.life_status }];
      });
    }
  }

  return NextResponse.json({
    results: [
      ...(data ?? []).map((row) => ({
      source: "seasonal" as const,
      resultId: row.result_id,
      petId: row.pet_id ?? null,
      petName: row.pet_name,
      species: row.species,
      status: row.status,
      themeId: row.theme_id,
      occasionId: persistedPolaroidOccasionId(row.generation_metadata, row.theme_id),
      costumeId: row.costume_id,
      ...(row.generation_metadata?.presentation === "composition-v1"
        ? { presentation: "composition-v1", createdAt: row.generation_metadata.generatedAt ?? row.created_at }
        : {
            memoLines: [row.memo_line_1, row.memo_line_2, row.memo_line_3, row.memo_line_4],
            memoLocale: row.memo_locale,
            createdAt: row.created_at,
          }),
      })),
      ...trialResults.map((row) => ({
        source: "free-trial" as const,
        resultId: row.result_id,
        aspectRatio: row.aspect_ratio,
        petId: row.registered_pet_id,
        petName: row.pet_name,
        species: "",
        status: row.life_status === "memorial" ? "passed" : "living",
        themeId: row.style,
        occasionId: row.theme,
        costumeId: "",
        memoLines: [row.pet_name, "", "", ""],
        memoLocale: "en",
        createdAt: row.created_at,
      })),
    ].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt)),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
