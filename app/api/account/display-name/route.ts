import { accountNameErrorFromDatabase, accountNameInput } from "@/lib/account-name";
import { privateJson, requirePetFirstUser } from "@/lib/pet-first-archive-server";

/**
 * Set or clear the signed-in user's own account name (shown to family in
 * Family Sharing and walk history). Only ever the caller's own row: the
 * database function uses auth.uid(), never an id from the request.
 */
export async function PATCH(request: Request) {
  const access = await requirePetFirstUser();
  if (!access.ok) return access.response;
  const body = (await request.json().catch(() => null)) as { displayName?: unknown } | null;
  const input = accountNameInput(body?.displayName ?? null);
  if (!input.ok) return privateJson({ error: "invalid_display_name" }, 400);

  const { data, error } = await access.supabase.rpc("set_account_display_name", { p_display_name: input.name });
  if (error) {
    const mapped = accountNameErrorFromDatabase(error.message, error.code);
    if (mapped.status >= 500 && mapped.error !== "account_name_unavailable") console.error("[account] display name save failed", { code: error.code });
    return privateJson({ error: mapped.error }, mapped.status);
  }
  return privateJson({ displayName: typeof data === "string" && data ? data : null }, 200);
}
