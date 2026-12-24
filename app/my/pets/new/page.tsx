import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { PetProfileForm } from "@/components/pet-profile-form";
import { StorybookShell } from "@/components/pet-form-shell";
import { FreeTrialHandoffRetry } from "@/components/free-trial-handoff-retry";
import { authEntryForPage, safeAuthReturnPath } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled, type LifeStatus } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { attachClaimedTrialPhotoToPet, getClaimedFreeTrialPet, getClaimedFreeTrialResultId } from "@/lib/free-trial-persistence-server";
import { petHomeHref } from "@/lib/entry-branch";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "우리 아이 등록",
  robots: noIndexRobots,
};

export default async function NewPetPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  const params = await searchParams;
  if (!supabase || !user) redirect(authEntryForPage("/my/pets/new", params));
  const raw = Array.isArray(params.status) ? params.status[0] : params.status;
  const rawContinueTo = Array.isArray(params.continueTo) ? params.continueTo[0] : params.continueTo;
  const rawTrialPetId = Array.isArray(params.trialPetId) ? params.trialPetId[0] : params.trialPetId;
  const continueTo = rawContinueTo ? safeAuthReturnPath(rawContinueTo, "/my/pets") : null;
  const lifeStatus: LifeStatus = raw === "living" || raw === "memorial" ? raw : "unspecified";
  const trialPet = rawTrialPetId ? await getClaimedFreeTrialPet(user.id, rawTrialPetId) : null;
  if (rawTrialPetId && !trialPet) notFound();
  if (trialPet?.registeredPetId) {
    if (trialPet.originalPhotoObjectKey && !await attachClaimedTrialPhotoToPet(user.id, trialPet.petId, trialPet.registeredPetId, supabase)) {
      return <FreeTrialHandoffRetry />;
    }
    redirect(petHomeHref(trialPet.registeredPetId, trialPet.lifeStatus));
  }
  const trialResultId = trialPet ? await getClaimedFreeTrialResultId(user.id, trialPet.petId) : null;

  return (
    <StorybookShell backHref={continueTo ?? "/dashboard"} titleKey="createPet">
      <PetProfileForm
        mode="create"
        backHref={continueTo ?? "/dashboard"}
        continueTo={continueTo}
        sourceTrialPetId={trialPet?.petId ?? null}
        photoPreviewUrl={trialPet?.originalPhotoObjectKey ? `/api/try/pets/${encodeURIComponent(trialPet.petId)}/photo` : null}
        polaroidPreviewUrl={trialResultId ? `/api/try/results/${encodeURIComponent(trialResultId)}` : null}
        initial={{ petName: trialPet?.petName ?? "", lifeStatus: trialPet?.lifeStatus ?? lifeStatus, species: null, birthday: null, adoptedOn: null, traits: null }}
      />
    </StorybookShell>
  );
}
