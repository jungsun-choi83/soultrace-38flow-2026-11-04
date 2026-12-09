import { AuthEntry } from "@/components/auth-entry";
import {
  authenticatedAuthDestination,
  initialAuthMode,
  resolveAuthReturnPath,
} from "@/lib/auth-redirect";
import { backHrefFrom } from "@/lib/back-link";
import type { ServerSearchParams } from "@/lib/search-params";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { noIndexRobots } from "@/lib/site-url";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "계정",
  description: "이메일로 Soul Trace를 이어갑니다.",
  robots: noIndexRobots,
  alternates: { canonical: "/auth" },
  // returnTo can carry an invitation token: never pass it on as a referrer.
  referrer: "no-referrer",
};

export default async function AuthPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  const params = await searchParams;
  const returnTo = resolveAuthReturnPath(params);
  const supabase = await createSupabaseAuthServerClient();
  const { data: userData } = supabase
    ? await supabase.auth.getUser()
    : { data: { user: null } };

  const authenticatedDestination = authenticatedAuthDestination(
    Boolean(userData.user),
    returnTo,
  );
  if (authenticatedDestination) redirect(authenticatedDestination);

  const authError = Array.isArray(params.authError) ? params.authError[0] : params.authError;
  const passwordUpdated = params.passwordUpdated === "1";
  // Sign-in first (protected pages, invitations, expired sessions); a link that
  // asks for registration (the Free Trial save) still opens it.
  const initialMode = initialAuthMode(params.mode);
  // The back arrow returns to the screen before the protected page, never to the
  // page that sent the user here (that would only open sign-in again).
  const backHref = backHrefFrom(new URL(returnTo, "https://soul-trace.invalid").search, "/", returnTo);
  const initialAuthError = authError === "verification_failed"
    ? "invalid_link"
    : authError === "claim_failed"
      ? "request_failed"
      : null;

  return (
    <AuthEntry
      returnTo={returnTo}
      initialAuthError={initialAuthError}
      passwordUpdated={passwordUpdated}
      initialMode={initialMode}
      backHref={backHref}
    />
  );
}
