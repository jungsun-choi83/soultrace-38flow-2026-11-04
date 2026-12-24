export type ClaimedPhotoLinkStage = "entry_upsert" | "entry_verify" | "asset_upsert";

export type ClaimedPhotoLinkOperationResult =
  | { ok: true }
  | { ok: false; code?: string };

export async function ensureClaimedPhotoLinks(operations: {
  upsertEntry: () => Promise<ClaimedPhotoLinkOperationResult>;
  verifyEntry: () => Promise<ClaimedPhotoLinkOperationResult>;
  upsertAsset: () => Promise<ClaimedPhotoLinkOperationResult>;
}): Promise<{ ok: true } | { ok: false; stage: ClaimedPhotoLinkStage; code: string }> {
  const stages: [ClaimedPhotoLinkStage, () => Promise<ClaimedPhotoLinkOperationResult>][] = [
    ["entry_upsert", operations.upsertEntry],
    ["entry_verify", operations.verifyEntry],
    ["asset_upsert", operations.upsertAsset],
  ];

  for (const [stage, operation] of stages) {
    try {
      const result = await operation();
      if (!result.ok) return { ok: false, stage, code: result.code ?? "operation_failed" };
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "operation_failed";
      return { ok: false, stage, code };
    }
  }

  return { ok: true };
}
