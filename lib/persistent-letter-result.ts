import "server-only";

import type { GeneratedResult } from "@/components/soul-trace-flow";
import {
  createGeneratedLetterStructure,
  splitBodyParagraphs,
} from "@/lib/generated-letter";
import { HERO_BUCKET } from "@/lib/hero-image-store";
import { ACTIVE_SUBMISSION_COOKIE } from "@/lib/life-archive-session";
import { resolveLetterLanguage } from "@/lib/letter-language";
import type { LetterMode } from "@/lib/letter-mode";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { cookies } from "next/headers";
import { isUuid } from "@/lib/pet-first-archive";
import { readLetterArchiveStates } from "@/lib/letter-archive-state";
import { createResultSaveProof, resultSaveSecret } from "@/lib/result-save-proof";
import { loadMemoriesPets } from "@/lib/pet-first-archive-data";

export type PersistentLetterResult = {
  mode: LetterMode;
  result: GeneratedResult;
  avatarUrl?: string | null;
};

export async function loadPersistentLetterResult(letterId?: string): Promise<PersistentLetterResult | null> {
  const supabase = await createSupabaseAuthServerClient();
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;

  const cookieStore = await cookies();
  const submissionId = cookieStore.get(ACTIVE_SUBMISSION_COOKIE)?.value;
  if (letterId === undefined ? !submissionId : !isUuid(letterId)) return null;

  const { data: submission, error } = await supabase
    .from("soul_trace_submissions")
    .select(
      "submission_id, pet_id, letter_id, generated_letter, letter_title, letter_ending_phrase, letter_mode, personality_type, generation_locale, hero_image_url, hero_image_ref, created_at",
    )
    .eq(letterId ? "letter_id" : "submission_id", letterId ?? submissionId!)
    .eq("owner_user_id", userData.user.id)
    .maybeSingle();
  if (error || !submission) return null;

  const { data: pet } = await supabase
    .from("soul_trace_pets")
    .select("pet_name")
    .eq("pet_id", submission.pet_id)
    .eq("owner_user_id", userData.user.id)
    .maybeSingle();
  if (!pet) return null;

  const generationLocale = resolveLetterLanguage(submission.generation_locale);
  const mode: LetterMode = submission.letter_mode === "memorial" ? "memorial" : "living";
  const endingPhrase = submission.letter_ending_phrase?.trim() ?? "";
  const paragraphs = splitBodyParagraphs(submission.generated_letter);
  if (endingPhrase && paragraphs.at(-1)?.trim() === endingPhrase) paragraphs.pop();

  const fallbackTitle = generationLocale === "ko"
    ? `${pet.pet_name}가 보내는 편지`
    : `A letter from ${pet.pet_name}`;
  const letterStructure = createGeneratedLetterStructure(
    submission.letter_title?.trim() || fallbackTitle,
    paragraphs.join("\n\n"),
    endingPhrase,
    generationLocale,
  );

  let heroImageUrl = submission.hero_image_url as string | null;
  if (submission.hero_image_ref) {
    const admin = createSupabaseServerClient();
    if (admin) {
      const { data } = await admin.storage
        .from(HERO_BUCKET)
        .createSignedUrl(submission.hero_image_ref, 60 * 60);
      heroImageUrl = data?.signedUrl ?? heroImageUrl;
    }
  }

  return {
    mode,
    avatarUrl: letterId ? (await loadMemoriesPets(supabase, userData.user.id))
      ?.find(item => item.petId === submission.pet_id)?.avatarUrl : null,
    result: {
      personalityType: submission.personality_type,
      personalitySummary: "",
      personalityTags: [],
      letter: submission.generated_letter,
      letterStructure,
      heroImageUrl,
      heroImageSkipped: !heroImageUrl,
      savedPetName: pet.pet_name,
      createdAt: typeof submission.created_at === "string" ? submission.created_at : null,
      letterId: submission.letter_id,
      petId: submission.pet_id,
      saveProof: letterId ? createResultSaveProof("letter", submission.letter_id, resultSaveSecret()) : null,
      persistenceFailed: false,
      generationLocale,
    },
  };
}

export async function loadLetterArchiveState(letterId: string) {
  const [state] = await readLetterArchiveStates([letterId]);
  return { tone: state?.letter_tone ?? null, archived: !state?.letter_tone || Boolean(state.letter_archived_at) };
}
