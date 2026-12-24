import { redirect } from "next/navigation";
import { authEntryForPage } from "@/lib/auth-redirect";
import { letterRouteForPetStatus } from "@/lib/entry-branch";
import type { LetterMode } from "@/lib/letter-mode";
import { isUuid, splitPetNotes } from "@/lib/pet-first-archive";
import { loadMemoriesPets, loadPetProfile } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { MemoryLetterComposer } from "./memory-letter-composer";

export async function MemoryLetterEntry({ mode, params }: { mode: LetterMode; params: ServerSearchParams }) {
  const db = await createSupabaseAuthServerClient();
  const user = db && (await db.auth.getUser()).data.user;
  if (!db || !user?.email) redirect(authEntryForPage("/" + mode, params));

  const requested = params.petId ?? params.pet;
  if (requested !== undefined && (typeof requested !== "string" || !isUuid(requested))) redirect("/my/pets");
  const choices = await loadMemoriesPets(db, user.id);
  const pets = (choices ?? []).filter(p => p.lifeStatus === mode || p.lifeStatus === "unspecified");
  const petId = requested ?? pets.find(p => p.lifeStatus === mode)?.petId ?? pets[0]?.petId;
  if (!petId) redirect(choices?.length === 0 ? "/my/pets/new" : "/my/pets");
  const result = await loadPetProfile(db, user.id, petId);
  if (result.status !== "ok") redirect("/my/pets");
  const profile = result.profile;
  const destination = letterRouteForPetStatus(mode, profile.lifeStatus, { ...params, petId });
  if (destination) redirect(destination);
  const selected = pets.find(p => p.petId === petId);
  const pet = { petId, petName: profile.petName, avatarUrl: selected?.avatarUrl ?? null };
  const notes = splitPetNotes(profile.traits);
  return <MemoryLetterComposer key={user.id + mode + petId} mode={mode} pet={pet}
    email={user.email} owner={user.id} description={notes.personality || notes.favorites || profile.species}
    pets={[pet, ...pets.filter(p => p.petId !== petId).map(({ petId, petName, avatarUrl }) => ({ petId, petName, avatarUrl }))]} />;
}
