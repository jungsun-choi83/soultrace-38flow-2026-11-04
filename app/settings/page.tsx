import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AccountSettings, type AccountSettingsScreen } from "@/components/account-settings";
import { loadAccountDisplayName } from "@/lib/account-name-server";
import { authEntryForPage } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { loadPetHome } from "@/lib/pet-first-archive-data";
import { familyPagePath } from "@/lib/pet-family";
import { isFamilySharingAvailable } from "@/lib/pet-family-server";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "설정",
  robots: noIndexRobots,
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  const params = await searchParams;
  const rawScreen = Array.isArray(params.screen) ? params.screen[0] : params.screen;
  const screen: AccountSettingsScreen = rawScreen === "language" || rawScreen === "data" || rawScreen === "delete" ? rawScreen : "account";
  const raw = params.pet;
  const requested = Array.isArray(raw) ? raw[0] : raw;
  const requestedPetId = requested && isUuid(requested) ? requested : null;

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryForPage("/settings", params));

  if (!isPetFirstArchiveEnabled()) {
    return <AccountSettings email={user.email ?? null} petId={null} screen={screen} />;
  }

  // The pet the user came from (owned or shared), so Home, the tabs and Family
  // invites stay on it; otherwise the first pet, as before.
  const [home, familyAvailable, accountName] = await Promise.all([
    loadPetHome(supabase, user.id, { includeShared: true }),
    isFamilySharingAvailable(supabase),
    loadAccountDisplayName(supabase),
  ]);
  const pets = home?.pets ?? [];
  const pet = pets.find((item) => item.petId === requestedPetId) ?? pets[0] ?? null;

  return (
    <AccountSettings
      email={user.email ?? null}
      petId={pet?.petId ?? null}
      screen={screen}
      lifeStatus={pet?.lifeStatus ?? null}
      ownsPet={Boolean(pet) && pet?.access !== "family"}
      familyHref={familyAvailable && pet ? familyPagePath(pet.petId) : null}
      accountName={accountName}
    />
  );
}
