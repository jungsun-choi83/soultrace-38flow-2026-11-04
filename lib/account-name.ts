// Account display name: one name per account, set in Settings and shown to
// family in Family Sharing and walk history. Same rule as the per-pet family
// name (parseDisplayName); the database checks it again
// (supabase/migration_account_display_name.sql).

import { isFamilyStoreMissing, parseDisplayName } from "./pet-family.ts";

export { parseDisplayName as parseAccountName };

/** Blank clears the name; anything else must be a valid display name. */
export function accountNameInput(value: unknown): { ok: true; name: string | null } | { ok: false } {
  if (value === null || (typeof value === "string" && !value.trim())) return { ok: true, name: null };
  const name = parseDisplayName(value);
  return name ? { ok: true, name } : { ok: false };
}

export function accountNameErrorFromDatabase(message: string | null | undefined, code: string | null | undefined) {
  if (isFamilyStoreMissing(code) || code === "42703") return { status: 503, error: "account_name_unavailable" } as const;
  const text = message ?? "";
  if (text.includes("authentication_required")) return { status: 401, error: "authentication_required" } as const;
  if (text.includes("invalid_display_name") || code === "23514") return { status: 400, error: "invalid_display_name" } as const;
  return { status: 500, error: "account_name_failed" } as const;
}

export const ACCOUNT_NAME_COPY = {
  ko: {
    label: "이름",
    notSet: "설정 안 함",
    hint: "가족 공유와 산책 기록에서 가족에게 보이는 이름이에요.",
    placeholder: "예: 민지, 엄마 (30자 이내)",
    edit: "변경",
    save: "저장",
    saving: "저장하는 중…",
    cancel: "취소",
    saved: "이름을 저장했어요.",
    invalid: "이름을 30자 이내로 입력해 주세요.",
    failed: "잠시 후 다시 시도해 주세요.",
  },
  en: {
    label: "Name",
    notSet: "Not set",
    hint: "Shown to your family in Family Sharing and walk history.",
    placeholder: "e.g. Minji, Mom (up to 30 characters)",
    edit: "Edit",
    save: "Save",
    saving: "Saving…",
    cancel: "Cancel",
    saved: "Your name is saved.",
    invalid: "Enter a name of up to 30 characters.",
    failed: "Please try again in a moment.",
  },
} as const;
