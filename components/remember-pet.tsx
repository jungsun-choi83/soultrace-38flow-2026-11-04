"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import { REMEMBERED_PET_COOKIE, petIdForShownPage, rememberedPetCookie } from "@/lib/remembered-pet";

/**
 * Remembers the pet of the page being shown. Runs only after a page has really
 * been shown in this tab, so link prefetches, server redirects and background
 * requests never change the remembered pet.
 */
export function RememberPet() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    const petId = petIdForShownPage(pathname, search);
    if (!petId) return;
    if (document.cookie.split("; ").includes(`${REMEMBERED_PET_COOKIE}=${petId}`)) return;
    const cookie = rememberedPetCookie(petId, window.location.protocol === "https:");
    if (cookie) document.cookie = cookie;
  }, [pathname, search]);

  return null;
}
