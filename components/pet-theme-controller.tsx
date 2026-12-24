"use client";

import type { LifeStatus } from "@/lib/pet-first-archive";
import { useLayoutEffect } from "react";

function applyTheme(status: LifeStatus | null | undefined) {
  const root = document.documentElement;
  if (status === "memorial") root.dataset.stPetTheme = "memorial";
  else if (status === "living") root.dataset.stPetTheme = "living";
  else delete root.dataset.stPetTheme;
}

/** Applies the shared design tokens from the selected pet's stored status. */
export function PetThemeController({ petId = null, lifeStatus = null }: { petId?: string | null; lifeStatus?: LifeStatus | null }) {
  useLayoutEffect(() => {
    let alive = true;
    const controller = new AbortController();
    if (lifeStatus === "living" || lifeStatus === "memorial") {
      applyTheme(lifeStatus);
    } else if (!petId) {
      applyTheme(null);
    } else {
      applyTheme(null);
      void fetch(`/api/my/pets/${encodeURIComponent(petId)}`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => response.ok ? await response.json() as { lifeStatus?: LifeStatus } : null)
        .then((pet) => { if (alive) applyTheme(pet?.lifeStatus); })
        .catch(() => { if (alive) applyTheme(null); });
    }
    return () => {
      alive = false;
      controller.abort();
    };
  }, [lifeStatus, petId]);

  return null;
}
