import { FamilyJoinScreen } from "@/components/family-sharing";
import { loadAccountDisplayName } from "@/lib/account-name-server";
import { authEntryPath } from "@/lib/auth-redirect";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import { invitationPath, isFamilyStoreMissing, isInvitationToken, sharedPetHomePath } from "@/lib/pet-family";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// The link carries a secret token: never pass it on as a referrer, never index it.
export const metadata: Metadata = { title: "가족 초대", robots: noIndexRobots, referrer: "no-referrer" };

/**
 * Opening an invitation link. Signed-out visitors sign in or register first and
 * come straight back here (also through email OTP confirmation); a new account
 * is never sent to "add a pet" from this link.
 */
export default async function FamilyJoinPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) notFound();
  const params = await searchParams;
  const raw = params.token;
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const token = isInvitationToken(candidate) ? candidate : null;
  if (!token) return <FamilyJoinScreen token={null} preview={{ status: "invalid" }} />;

  const supabase = await createSupabaseAuthServerClient();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect(authEntryPath(invitationPath(token)));

  const { data, error } = await supabase.rpc("preview_pet_invitation", { p_token: token });
  if (error) {
    if (!isFamilyStoreMissing(error.code)) console.error("[family] invitation preview failed", { code: error.code });
    return <FamilyJoinScreen token={null} preview={{ status: isFamilyStoreMissing(error.code) ? "not_ready" : "invalid" }} />;
  }
  const row = (data ?? {}) as { status?: unknown; pet_name?: unknown; pet_id?: unknown; life_status?: unknown };
  if (row.status === "already_member" && typeof row.pet_id === "string") {
    const next = sharedPetHomePath(row.pet_id, typeof row.life_status === "string" ? row.life_status : null);
    return <FamilyJoinScreen token={null} preview={{ status: "already_member", next }} />;
  }
  if (row.status === "valid" && typeof row.pet_name === "string") {
    const accountName = await loadAccountDisplayName(supabase);
    return (
      <FamilyJoinScreen
        token={token}
        preview={{ status: "valid", petName: row.pet_name }}
        defaultName={accountName.available ? accountName.name : null}
      />
    );
  }
  return <FamilyJoinScreen token={null} preview={{ status: "invalid" }} />;
}
