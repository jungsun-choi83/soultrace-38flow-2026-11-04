import { EntryChoice } from "@/components/entry-choice";
import { ModeChoice } from "@/components/mode-choice";
import {
  PARTNER_CODE_PARAM,
  looksLikePartnerCode,
  resolvePartnerCode,
} from "@/lib/partner";
import type { ServerSearchParams } from "@/lib/search-params";
import { partnerEntryDestination } from "@/lib/partner-entry";
import { dashboardHomePath } from "@/lib/entry-branch";
import { readPreferredHomePet } from "@/lib/home-preference-server";
import { loadEntryHome } from "@/lib/load-entry-home";
import { requestedPetMissing, MISSING_PET_PATH } from "@/lib/remembered-pet";
import { isPetFirstArchiveEnabled, isUuid } from "@/lib/pet-first-archive";
import { parseServiceChannel } from "@/lib/service-channel";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { PetFirstUnavailable } from "@/components/pet-first-unavailable";
import { WelcomeBack } from "@/components/welcome-back";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "반려동물 편지 만들기",
  description: "지금 곁에 있는 아이와 무지개 다리를 건넌 아이, 두 가지 이야기 중 하나를 선택해 편지를 만듭니다.",
  alternates: { canonical: "/choose" },
};

export default async function ModeChoicePage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  const params = await searchParams;
  const raw = params[PARTNER_CODE_PARAM];
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const code = looksLikePartnerCode(candidate) ? candidate : null;
  const preservedParams = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (key === PARTNER_CODE_PARAM) continue;
    if (Array.isArray(value)) {
      value.forEach((item) => preservedParams.append(key, item));
    } else if (value !== undefined) {
      preservedParams.append(key, value);
    }
  }
  if (code) preservedParams.set(PARTNER_CODE_PARAM, code);
  const preservedQuery = preservedParams.toString();

  const channelRaw = params.ch;
  const channel = parseServiceChannel(Array.isArray(channelRaw) ? channelRaw[0] : channelRaw);
  const petRaw = params.pet ?? params.petId;
  const petValue = Array.isArray(petRaw) ? petRaw[0] : petRaw;
  const petId = petValue && isUuid(petValue) ? petValue : null;
  if (!code && !channel) {
    if (isPetFirstArchiveEnabled()) {
      const home = await loadEntryHome();
      if (home.unavailable) return <PetFirstUnavailable />;
      if (home.signedIn) {
        if (requestedPetMissing(home.pets, petValue)) redirect(MISSING_PET_PATH);
        const selected = home.pets.find((pet) => pet.petId.toLowerCase() === petId?.toLowerCase());
        if (!selected && home.pets.length > 1) {
          const preferred = await readPreferredHomePet(home);
          if (preferred) redirect(dashboardHomePath(home.pets, preferred));
          return <WelcomeBack pets={home.pets} displayName={home.displayName} />;
        }
        // An unset pet still needs this choice; never redirect it back to itself.
        if (!selected || selected.lifeStatus !== "unspecified") {
          redirect(dashboardHomePath(home.pets, selected?.petId));
        }
      }
    }
    return <EntryChoice petId={petId} />;
  }
  if (!code) return <ModeChoice partnerCode={null} preservedQuery={preservedQuery} />;

  const supabase = createSupabaseServerClient();
  const partner = supabase ? await resolvePartnerCode(supabase, code) : null;
  if (!partner) redirect("/");

  // Compatibility for old links that entered through /choose: partner type, never a
  // caller-provided broad mode, is the trusted route source.
  redirect(partnerEntryDestination(partner.partnerType, partner.partnerCode, params));
}
