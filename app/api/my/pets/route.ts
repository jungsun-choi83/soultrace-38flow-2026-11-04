import { parsePetCreateInput, petInsertRow } from "@/lib/pet-first-archive";
import { trialLedger } from "@/lib/pet-free-trial";
import { ensureOwnerRow, privateJson, requirePetFirstUser } from "@/lib/pet-first-archive-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { attachClaimedTrialPhotoToPet, getClaimedFreeTrialPet, registerPetFromClaimedFreeTrial } from "@/lib/free-trial-persistence-server";

const FULL_SELECT = "pet_id, pet_name, life_status, species, birthday, adopted_on, traits, walking_habits, created_at";
const BASE_SELECT = "pet_id, pet_name, created_at";

function publicPet(data: {
  pet_id: string;
  pet_name: string;
  life_status?: string | null;
  species?: string | null;
  birthday?: string | null;
  adopted_on?: string | null;
  traits?: string | null;
  walking_habits?: string | null;
  created_at: string;
}) {
  return {
    petId: data.pet_id,
    petName: data.pet_name,
    lifeStatus: data.life_status ?? "unspecified",
    species: data.species ?? null,
    birthday: data.birthday ?? null,
    adoptedOn: data.adopted_on ?? null,
    traits: data.traits ?? null,
    walkingHabits: data.walking_habits ?? null,
    createdAt: data.created_at,
  };
}

export async function GET() {
  const access = await requirePetFirstUser();
  if (!access.ok) return access.response;
  const full = await access.supabase
    .from("soul_trace_pets")
    .select(FULL_SELECT)
    .eq("owner_user_id", access.user.id)
    .order("created_at", { ascending: false });
  const result = !full.error || full.error.code !== "42703"
    ? full
    : await access.supabase
      .from("soul_trace_pets")
      .select(BASE_SELECT)
      .eq("owner_user_id", access.user.id)
      .order("created_at", { ascending: false });
  if (result.error) {
    console.error("[pet-first] pet list failed", { code: result.error.code });
    return privateJson({ error: "unavailable" }, 503);
  }
  return privateJson({ pets: (result.data ?? []).map(publicPet) }, 200);
}

export async function POST(request: Request) {
  const access = await requirePetFirstUser();
  if (!access.ok) return access.response;
  const unavailable = await ensureOwnerRow(access.supabase, access.user.id);
  if (unavailable) return unavailable;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const parsed = parsePetCreateInput(body);
  if (!parsed.ok) return privateJson({ error: parsed.error, field: parsed.field }, 400);

  const sourceTrialPetId = body && typeof body.sourceTrialPetId === "string" ? body.sourceTrialPetId : null;
  if (sourceTrialPetId) {
    const promoted = await registerPetFromClaimedFreeTrial(access.user.id, sourceTrialPetId, parsed.value);
    if (!promoted.ok) return privateJson({ error: "save_failed" }, 503);
    const sourcePet = await getClaimedFreeTrialPet(access.user.id, sourceTrialPetId);
    if (!sourcePet || (sourcePet.originalPhotoObjectKey && !await attachClaimedTrialPhotoToPet(access.user.id, sourceTrialPetId, promoted.petId, access.supabase))) {
      return privateJson({ error: "photo_save_failed" }, 503);
    }
    trialLedger().attachOwnedPet({
      petId: promoted.petId,
      userId: access.user.id,
      name: parsed.value.petName,
      now: Date.now(),
      enforceCap: true,
      freePolaroidConsumed: true,
    });
    return privateJson({ petId: promoted.petId, petName: parsed.value.petName, lifeStatus: parsed.value.lifeStatus }, promoted.alreadyRegistered ? 200 : 201);
  }

  const row = petInsertRow(access.user.id, parsed.value);
  const admin = createSupabaseServerClient();
  const writer = admin ?? access.supabase;
  const created = await writer.from("soul_trace_pets").insert(row).select(FULL_SELECT).single();
  if (!created.error && created.data) {
    trialLedger().attachOwnedPet({
      petId: created.data.pet_id,
      userId: access.user.id,
      name: created.data.pet_name,
      now: Date.now(),
      enforceCap: true,
    });
    return privateJson(publicPet(created.data), 201);
  }

  // PostgREST can reject an unknown JSON key from its schema cache (PGRST204)
  // before PostgreSQL returns undefined_column (42703). The configured project
  // currently has no walking_habits column, so both codes must enter the same
  // compatibility path.
  const hasDetails = [parsed.value.species, parsed.value.birthday, parsed.value.adoptedOn, parsed.value.traits, parsed.value.walkingHabits].some(Boolean);
  const missingColumn = created.error?.code === "42703" || created.error?.code === "PGRST204";
  if (missingColumn && parsed.value.walkingHabits) {
    console.error("[pet-first] walking habits migration required; refusing to drop the submitted value");
    return privateJson({ error: "save_failed" }, 503);
  }

  // Keep the selected status when this deployment does not yet have the newest
  // optional profile column. First retry without walking_habits so other profile
  // fields remain intact; the status-only compatibility insert is the last path
  // that can still send the new pet to its selected home.
  if (missingColumn) {
    const rowWithoutWalkingHabits = {
      owner_user_id: row.owner_user_id,
      pet_name: row.pet_name,
      life_status: row.life_status,
      species: row.species,
      birthday: row.birthday,
      adopted_on: row.adopted_on,
      traits: row.traits,
    };
    const withoutWalkingHabits = await writer
      .from("soul_trace_pets")
      .insert(rowWithoutWalkingHabits)
      .select("pet_id, pet_name, life_status, species, birthday, adopted_on, traits, created_at")
      .single();
    if (!withoutWalkingHabits.error && withoutWalkingHabits.data) {
      trialLedger().attachOwnedPet({
        petId: withoutWalkingHabits.data.pet_id,
        userId: access.user.id,
        name: withoutWalkingHabits.data.pet_name,
        now: Date.now(),
        enforceCap: true,
      });
      return privateJson(publicPet({ ...withoutWalkingHabits.data, walking_habits: null }), 201);
    }
    console.error(`[pet-first] profile insert without walking_habits failed code=${withoutWalkingHabits.error?.code ?? "unknown"}`);

    // Saving less than the user entered must never look like success.
    if (hasDetails) return privateJson({ error: "save_failed" }, 503);

    const withStatus = await writer
      .from("soul_trace_pets")
      .insert({ owner_user_id: access.user.id, pet_name: parsed.value.petName, life_status: parsed.value.lifeStatus })
      .select("pet_id, pet_name, life_status, created_at")
      .single();
    if (!withStatus.error && withStatus.data) {
      trialLedger().attachOwnedPet({
        petId: withStatus.data.pet_id,
        userId: access.user.id,
        name: withStatus.data.pet_name,
        now: Date.now(),
        enforceCap: true,
      });
      return privateJson(publicPet(withStatus.data), 201);
    }
    console.error(`[pet-first] status-only profile insert failed code=${withStatus.error?.code ?? "unknown"}`);
  }

  // A new onboarding submission always includes a deliberate status. Never
  // report success through the legacy name-only fallback if that status could
  // not be written; the My Pets review state is reserved for old/unset pets.
  if (parsed.value.lifeStatus !== "unspecified") {
    console.error(`[pet-first] selected profile status could not be persisted code=${created.error?.code ?? "unknown"} missingColumn=${missingColumn}`);
    return privateJson({ error: "save_failed" }, 503);
  }

  if (hasDetails) return privateJson({ error: "save_failed" }, 503);

  const fallback = await writer
    .from("soul_trace_pets")
    .insert({ owner_user_id: access.user.id, pet_name: parsed.value.petName })
    .select(BASE_SELECT)
    .single();
  if (!fallback.error && fallback.data) {
    trialLedger().attachOwnedPet({
      petId: fallback.data.pet_id,
      userId: access.user.id,
      name: fallback.data.pet_name,
      now: Date.now(),
      enforceCap: true,
    });
    return privateJson(publicPet({ ...fallback.data, ...parsed.value, adopted_on: parsed.value.adoptedOn, walking_habits: null }), 201);
  }

  console.error("[pet-first] pet create failed", {
    code: fallback.error?.code ?? created.error?.code,
    missingColumn,
  });
  return privateJson({ error: "save_failed" }, 500);
}
