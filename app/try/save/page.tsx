import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { FreeTrialHandoffRetry } from "@/components/free-trial-handoff-retry";
import { FREE_TRIAL_GUEST_COOKIE, attachClaimedTrialPhotoToPet, claimDurableFreeTrial, freeTrialGuestHash, getClaimedFreeTrialPet } from "@/lib/free-trial-persistence-server";
import { ensureOwnerRow } from "@/lib/pet-first-archive-server";
import { freeTrialSaveDestination } from "@/lib/free-trial-onboarding";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { petHomeHref } from "@/lib/entry-branch";

export const dynamic = "force-dynamic";

export default async function SaveTrialPage() {
  const auth = await createSupabaseAuthServerClient();
  const user = auth ? (await auth.auth.getUser()).data.user : null;
  if (!auth || !user) redirect(freeTrialSaveDestination(false));

  const ownerReady = await ensureOwnerRow(auth, user.id);
  if (ownerReady) return <FreeTrialHandoffRetry />;

  const cookie = (await cookies()).get(FREE_TRIAL_GUEST_COOKIE)?.value;
  if (!await claimDurableFreeTrial(cookie, user.id)) return <FreeTrialHandoffRetry />;
  const guestHash = freeTrialGuestHash(cookie);
  const pet = await getClaimedFreeTrialPet(user.id, null, guestHash);
  if (!pet) return <FreeTrialHandoffRetry />;

  if (pet.registeredPetId) {
    if (pet.originalPhotoObjectKey && !await attachClaimedTrialPhotoToPet(user.id, pet.petId, pet.registeredPetId, auth)) return <FreeTrialHandoffRetry />;
    redirect(petHomeHref(pet.registeredPetId, pet.lifeStatus));
  }
  redirect(`/my/pets/new?trialPetId=${encodeURIComponent(pet.petId)}`);
}
