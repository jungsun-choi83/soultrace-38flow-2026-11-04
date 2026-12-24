import { createGeneratedLetterStructure, serializeGeneratedLetter } from "@/lib/generated-letter";
import { readLetterArchiveStates } from "@/lib/letter-archive-state";
import { resolveLetterLanguage } from "@/lib/letter-language";
import { isUuid } from "@/lib/pet-first-archive";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export async function PATCH(request: Request, { params }: { params: Promise<{ letterId: string }> }) {
  const { letterId } = await params;
  const input = await request.json().catch(() => null);
  if (!isUuid(letterId) || (input?.action !== "archive" && input?.action !== "edit")) {
    return Response.json({ error: "invalid_request" }, { status: 400 });
  }
  const auth = await createSupabaseAuthServerClient();
  const user = auth && (await auth.auth.getUser()).data.user;
  if (!auth || !user) return Response.json({ error: "authentication_required" }, { status: 401 });
  const { data: letter, error: readError } = await auth.from("soul_trace_submissions")
    .select("letter_id,generated_letter,letter_title,letter_ending_phrase,generation_locale")
    .eq("owner_user_id", user.id).eq("letter_id", letterId).maybeSingle();
  if (readError) return Response.json({ error: "storage_unavailable" }, { status: 503 });
  if (!letter) return Response.json({ error: "letter_not_found" }, { status: 404 });

  const db = createSupabaseServerClient();
  if (!db) return Response.json({ error: "storage_unavailable" }, { status: 503 });

  if (input.action === "archive") {
    try {
      const [state] = await readLetterArchiveStates([letterId]);
      if (!state?.letter_tone || state.letter_archived_at) return Response.json({ archived: true });
      const { error } = await db.from("soul_trace_profiles")
        .update({ letter_archived_at: new Date().toISOString() })
        .eq("letter_id", letterId).is("letter_archived_at", null);
      if (error) throw error;
      return Response.json({ archived: true });
    } catch {
      return Response.json({ error: "archive_unavailable" }, { status: 503 });
    }
  }

  if (typeof input.body !== "string" || !input.body.trim() || input.body.length > 20000 ||
      typeof input.original !== "string") {
    return Response.json({ error: "invalid_letter" }, { status: 400 });
  }

  const structure = createGeneratedLetterStructure(
    letter.letter_title ?? "", input.body.trim(), letter.letter_ending_phrase ?? "",
    resolveLetterLanguage(letter.generation_locale),
  );
  const text = serializeGeneratedLetter(structure);
  if (text === letter.generated_letter) return Response.json({ text, structure });
  if (input.original !== letter.generated_letter) return Response.json({ error: "letter_changed" }, { status: 409 });

  // Update the canonical row. The existing database trigger syncs the archive
  // submission and shared letter reads continue to use the same identity.
  const { data: updated, error } = await db.from("soul_trace_profiles")
    .update({ generated_letter: text }).eq("letter_id", letterId)
    .eq("generated_letter", input.original).select("letter_id").maybeSingle();
  if (error) return Response.json({ error: "storage_unavailable" }, { status: 503 });
  if (!updated) return Response.json({ error: "letter_changed" }, { status: 409 });
  return Response.json({ text, structure });
}
