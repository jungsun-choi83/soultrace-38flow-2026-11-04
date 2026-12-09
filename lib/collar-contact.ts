export const COLLAR_CONTACT_MAX_LENGTH = 40;

export function collarContactStorageKey(ownerUserId: string | null, petId: string | null): string | null {
  if (!ownerUserId || !petId) return null;
  return `soultrace.collar.contact.v1:${ownerUserId}:${petId}`;
}

export function validateCollarContactPhone(value: string): "invalid" | "too_long" | null {
  const phone = value.trim();
  if (!phone) return null;
  if (phone.length > COLLAR_CONTACT_MAX_LENGTH) return "too_long";
  if (!/^[+()\d\s.-]+$/.test(phone)) return "invalid";
  const digits = phone.replace(/\D/g, "").length;
  return digits >= 5 && digits <= 20 ? null : "invalid";
}
