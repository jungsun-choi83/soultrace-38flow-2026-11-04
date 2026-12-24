import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { getClaimedFreeTrialPet } from "@/lib/free-trial-persistence-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";

export async function GET(_request: Request, { params }: { params: Promise<{ petId: string }> }) {
  const { petId } = await params;
  const auth = await createSupabaseAuthServerClient();
  const user = auth ? (await auth.auth.getUser()).data.user : null;
  if (!user) return new Response(null, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  const pet = await getClaimedFreeTrialPet(user.id, petId);
  const supabase = createSupabaseServerClient();
  if (!pet?.originalPhotoObjectKey || !pet.originalPhotoContentType || !supabase) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  const { data, error } = await supabase.storage.from("free-trial-results").download(pet.originalPhotoObjectKey);
  if (error || !data) return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return new Response(data, {
    status: 200,
    headers: {
      "Content-Type": pet.originalPhotoContentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
