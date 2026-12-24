/**
 * The browser-safe half of lib/partner.ts: reading a partner code from the address.
 * Browser code imports this file, because lib/partner.ts uses node:crypto and would
 * pull a crypto polyfill into the page.
 */

/** URL 쿼리 파라미터 이름. 짧게 — QR 에 들어가는 문자 수가 곧 조밀도다. */
export const PARTNER_CODE_PARAM = "p";

/** 발급 코드 모양: base64url 16자(96비트). 추측 불가하고 QR 에 부담이 없다. */
const CODE_RE = /^[A-Za-z0-9_-]{8,64}$/;

/** 모양 검사. DB 를 때리기 전에 쓰레기를 거른다. */
export function looksLikePartnerCode(value: unknown): value is string {
  return typeof value === "string" && CODE_RE.test(value);
}

/** URL 쿼리에서 코드를 꺼낸다. 없거나 모양이 틀리면 null. */
export function readPartnerCode(search: string): string | null {
  try {
    const raw = new URLSearchParams(search).get(PARTNER_CODE_PARAM)?.trim() ?? "";
    return looksLikePartnerCode(raw) ? raw : null;
  } catch {
    return null;
  }
}
