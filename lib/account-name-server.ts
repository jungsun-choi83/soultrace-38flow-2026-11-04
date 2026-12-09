import "server-only";

import { accountNameErrorFromDatabase } from "@/lib/account-name";
import type { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

type AuthClient = NonNullable<Awaited<ReturnType<typeof createSupabaseAuthServerClient>>>;

export type AccountNameLoad = { available: true; name: string | null } | { available: false };

/** The signed-in user's account name; unavailable before the migration is applied. */
export async function loadAccountDisplayName(supabase: AuthClient): Promise<AccountNameLoad> {
  const { data, error } = await supabase.rpc("account_display_name");
  if (error) {
    const mapped = accountNameErrorFromDatabase(error.message, error.code);
    if (mapped.error !== "account_name_unavailable") console.error("[account] display name failed", { code: error.code });
    return { available: false };
  }
  return { available: true, name: typeof data === "string" && data.trim() ? data : null };
}
