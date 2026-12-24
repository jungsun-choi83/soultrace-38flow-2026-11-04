import { entryHomePath, petHomeHref } from "./entry-branch.ts";
import { memorialJourneyHref, memoriesHref, memoriesMonthHref, memoriesTimelineHref } from "./memory-library.ts";
import type { LifeStatus } from "@/lib/pet-first-archive";
import type { PetFirstCopy } from "@/lib/storybook-copy";

export type StoryTab = "home" | "journey" | "memories" | "create" | "pet";

/**
 * Where Home (the tab and the logo) goes from a screen.
 * - With a pet: that pet's own Home; a pet whose status is not set goes to the
 *   status choice for that pet (never assumed living).
 * - Without a pet on a living or memorial screen: that Home, which opens the
 *   remembered pet when it belongs there.
 * - Without a pet otherwise: /dashboard when signed in (remembered pet, then the
 *   usual rules), the living Home for guests.
 */
export function storyHomeHref(
  petId: string | null,
  signedIn = false,
  lifeStatus: LifeStatus | null = null,
): string {
  if (petId) return petHomeHref(petId, lifeStatus);
  if (lifeStatus === "living" || lifeStatus === "memorial") return entryHomePath(lifeStatus);
  return signedIn ? "/dashboard" : "/dashboard/living";
}

export function storyTabHrefs(
  petId: string | null,
  signedIn = false,
  lifeStatus: LifeStatus | null = null,
) {
  const status = lifeStatus ?? "unspecified";
  const createQuery = new URLSearchParams();
  if (petId) createQuery.set("pet", petId);
  if (status === "living" || status === "memorial") createQuery.set("branch", status);
  return {
    home: storyHomeHref(petId, signedIn, lifeStatus),
    journey: memorialJourneyHref(petId),
    memories: lifeStatus === "living"
      ? memoriesTimelineHref(petId, "living")
      : lifeStatus === "memorial"
        ? memoriesHref(petId, "memorial")
        : memoriesMonthHref(petId),
    create: createQuery.size ? `/create?${createQuery.toString()}` : "/create",
    pet: petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets",
  };
}

export function storyTabLabels(
  copy: Pick<PetFirstCopy, "tabs" | "myPets">,
  lifeStatus: LifeStatus | null = null,
): Record<StoryTab, string> {
  const korean = copy.tabs.home === "홈";
  return {
    home: copy.tabs.home,
    journey: korean ? "여정" : "Journey",
    memories: lifeStatus === "living" ? (korean ? "여정" : "Journey") : copy.tabs.memories,
    create: copy.tabs.create,
    pet: lifeStatus === "living" || lifeStatus === "memorial" ? (korean ? copy.tabs.pet : "My Pet") : copy.myPets,
  };
}

export function storyTabProps(
  copy: Pick<PetFirstCopy, "tabs" | "myPets">,
  petId: string | null,
  signedIn = false,
  lifeStatus: LifeStatus | null = null,
) {
  return {
    labels: storyTabLabels(copy, lifeStatus),
    hrefs: storyTabHrefs(petId, signedIn, lifeStatus),
    petId,
    lifeStatus: (lifeStatus ?? "unspecified") as LifeStatus,
  };
}
