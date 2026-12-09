import "server-only";

import { collarErrorFromDatabase, type ActivityUpload } from "@/lib/collar-activity";
import type { IngestResult, ServerCollarDevice } from "@/lib/collar-sync";
import { privateJson } from "@/lib/pet-first-archive-server";
import type { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";

type AuthClient = NonNullable<Awaited<ReturnType<typeof createSupabaseAuthServerClient>>>;
type RpcError = { code?: string; message?: string } | null;

const DEVICE_SELECT = "device_id, boot_id, acked_seq, synced_through_at, last_seen_at, battery_percent";

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

export function mapCollarDevice(row: unknown): ServerCollarDevice | null {
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  if (typeof value.device_id !== "string") return null;
  return {
    deviceId: value.device_id,
    bootId: numberOrNull(value.boot_id),
    ackedSeq: numberOrNull(value.acked_seq),
    syncedThroughAt: typeof value.synced_through_at === "string" ? value.synced_through_at : null,
    lastSeenAt: typeof value.last_seen_at === "string" ? value.last_seen_at : null,
    batteryPercent: numberOrNull(value.battery_percent),
  };
}

export type CollarDeviceLoad = { status: "ok"; device: ServerCollarDevice | null } | { status: "not_ready" } | { status: "unavailable" };

/** The collar paired with the pet now, if any. Row access is can_access_pet(). */
export async function loadCollarDevice(supabase: AuthClient, petId: string): Promise<CollarDeviceLoad> {
  const { data, error } = await supabase
    .from("pet_collar_devices")
    .select(DEVICE_SELECT)
    .eq("pet_id", petId)
    .is("unpaired_at", null)
    .maybeSingle();
  if (error) {
    const mapped = collarErrorFromDatabase(error.message, error.code);
    if (mapped.error === "collar_unavailable") return { status: "not_ready" };
    console.error("[collar] device load failed", { code: error.code });
    return { status: "unavailable" };
  }
  return { status: "ok", device: mapCollarDevice(data) };
}

export function collarRpcFailure(error: RpcError) {
  const mapped = collarErrorFromDatabase(error?.message, error?.code);
  if (mapped.status >= 500 && mapped.error !== "collar_unavailable") console.error("[collar] change failed", { code: error?.code });
  return privateJson({ error: mapped.error }, mapped.status);
}

export function mapIngestResult(data: unknown): IngestResult | null {
  if (!data || typeof data !== "object") return null;
  const value = data as Record<string, unknown>;
  return {
    accepted: numberOrNull(value.accepted) ?? 0,
    duplicates: numberOrNull(value.duplicates) ?? 0,
    rejected: numberOrNull(value.rejected) ?? 0,
    ackThroughSeq: numberOrNull(value.ack_through_seq),
    syncedThroughAt: typeof value.synced_through_at === "string" ? value.synced_through_at : null,
  };
}

export function ingestArguments(petId: string, upload: ActivityUpload) {
  return {
    p_pet_id: petId,
    p_device_id: upload.deviceId,
    p_status: upload.status,
    p_records: upload.records,
  };
}
