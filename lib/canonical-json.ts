/**
 * JSON with object keys in a fixed order. Postgres jsonb does not keep key order, so a
 * queued payload must hash the same after it is stored and read back.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, (item as Record<string, unknown>)[key]]))
      : item,
  );
}
