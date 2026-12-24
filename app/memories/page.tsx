import { MemoriesArchive, type MemoriesPet } from "@/components/memories-archive";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadMemoriesPets } from "@/lib/pet-first-archive-data";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { memoriesMonthHref } from "@/lib/memory-library";
import { MyPolaroidsPage } from "@/components/my-polaroids-page";
import { isCollarGallerySource } from "@/lib/back-link";
import { authEntryForPage } from "@/lib/auth-redirect";
import { readRememberedPet } from "@/lib/remembered-pet-server";
import { MemorialMemoriesHub } from "@/components/memorial-memories-hub";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "우리아이의 여정",
  description: "반려동물의 사진, 영상, 폴라로이드, 편지를 모아 봅니다.",
  robots: noIndexRobots,
};

export default async function MemoriesPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  const params = await searchParams;
  const raw = params.pet;
  const requested = Array.isArray(raw) ? raw[0] : raw ?? null;
  const requestedPetId = requested && isUuid(requested) ? requested : null;
  const viewRaw = params.view;
  const viewValue = Array.isArray(viewRaw) ? viewRaw[0] : viewRaw;
  const view = viewValue === "months" || viewValue === "timeline" ? viewValue : "archive";
  const monthRaw = params.month;
  const monthValue = Array.isArray(monthRaw) ? monthRaw[0] : monthRaw;
  const month = monthValue && /^\d{4}-\d{2}$/.test(monthValue) ? monthValue : null;
  const categoryRaw = params.category;
  const categoryValue = Array.isArray(categoryRaw) ? categoryRaw[0] : categoryRaw;
  const category = categoryValue === "photo" || categoryValue === "video" || categoryValue === "polaroid" || categoryValue === "letter" ? categoryValue : null;
  const branchRaw = params.branch;
  const branchValue = Array.isArray(branchRaw) ? branchRaw[0] : branchRaw;
  const branch = branchValue === "memorial" || branchValue === "living" ? branchValue : null;
  const artwork = view === "months" && !month && (category === "polaroid" || category === "letter") && !isCollarGallerySource(params);
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) {
    if (artwork) redirect(authEntryForPage("/memories", params));
    return <MemoriesArchive access="guest" pets={[]} selectedPetId={requestedPetId} view={view} month={month} category={category} branch={branch} />;
  }
  if (!isPetFirstArchiveEnabled()) {
    return <MemoriesArchive access="unavailable" pets={[]} selectedPetId={null} view={view} month={month} category={category} branch={branch} />;
  }

  // Owned pets and pets shared with this user; shared ones are view-only.
  const choices = await loadMemoriesPets(supabase, user.id, { includeShared: true });
  if (!choices) return <MemoriesArchive access="unavailable" pets={[]} selectedPetId={null} view={view} month={month} category={category} branch={branch} />;

  const pets: MemoriesPet[] = choices.map((pet) => ({
    petId: pet.petId,
    petName: pet.petName,
    lifeStatus: pet.lifeStatus,
    species: pet.species,
    avatarUrl: pet.avatarUrl,
    heroUrl: pet.avatarFullUrl ?? pet.avatarUrl,
    access: pet.access,
  }));
  if (artwork) {
    const owned = pets.filter(pet => pet.access !== "family");
    const remembered = requested ? null : await readRememberedPet();
    const candidates = branch ? owned.filter(pet => pet.lifeStatus === branch) : owned;
    const pet = requested ? owned.find(item => item.petId === requestedPetId)
      : candidates.find(item => item.petId === remembered) ?? candidates[0];
    if (!pet) redirect("/my/pets");
    return <MyPolaroidsPage key={user.id + ":" + pet.petId} pet={pet} pets={owned} viewerKey={user.id} />;
  }
  const selected = requested
    ? requestedPetId ? pets.find((pet) => pet.petId === requestedPetId) ?? null : null
    : branch === "memorial"
      ? pets.find((pet) => pet.lifeStatus === "memorial") ?? null
      : pets[0] ?? null;
  // Only for the pet the address names (or none named): a pet this account cannot
  // open is never swapped for another one here.
  if (view === "archive" && !category && selected?.lifeStatus === "memorial" && (!requested || selected.petId === requestedPetId)) {
    return <MemorialMemoriesHub pets={pets} selectedPetId={selected.petId} viewerKey={user.id} />;
  }
  if (view === "archive" && selected && (!requested || selected.petId === requestedPetId)) {
    // The old import screen is now the unified Memories page (its "Keep today's
    // memory" opens the recording screen). Same pet, branch and way back.
    const target = new URL(memoriesMonthHref(selected.petId, null, branch), "https://soul-trace.invalid");
    const back = Array.isArray(params.back) ? params.back[0] : params.back;
    if (back) target.searchParams.set("back", back);
    redirect(`${target.pathname}${target.search}`);
  }
  return <MemoriesArchive key={user.id + ":" + selected?.petId + ":" + selected?.access} access="owner" viewerKey={user.id} pets={pets} selectedPetId={selected?.petId ?? null} view={view} month={month} category={category} branch={branch} />;
}
