import type { ServerCollarDevice, SyncOutcome } from "./collar-sync.ts";
import type { DeviceSnapshot } from "./collar-transport.ts";

export const COLLAR_LOW_BATTERY_PERCENT = 20;
export const COLLAR_ACTIVITY_SYNC_STALE_MS = 24 * 60 * 60 * 1000;

export type CollarNoticeKind =
  | "low_battery"
  | "unexpected_disconnect"
  | "sync_interrupted"
  | "sync_failed"
  | "activity_sync_stale";

export type CollarNotice = {
  kind: CollarNoticeKind;
  /** Real device percentage, when the notice is about battery. */
  batteryPercent?: number;
  /** True when the battery value is the last reading stored by the server. */
  reported?: boolean;
  reportedAt?: string | null;
  /** Timestamp backing an activity synchronization notice. */
  occurredAt?: string;
};

export function buildCollarNotices(input: {
  device: DeviceSnapshot;
  simulated: boolean;
  pairing: "unknown" | "paired" | "not_paired" | "other_device" | "unavailable";
  serverDevice: ServerCollarDevice | null;
  syncOutcome: SyncOutcome | null;
  now?: number;
}): CollarNotice[] {
  const notices: CollarNotice[] = [];
  const now = input.now ?? Date.now();
  const isRealSession = !input.simulated && !input.device.simulated;
  const isPaired = input.pairing === "paired"
    || Boolean(input.serverDevice && input.device.deviceId && input.serverDevice.deviceId === input.device.deviceId);

  // Live BLE status wins. If disconnected, use only the last real server
  // reading, which the UI labels as a reported reading rather than current.
  const liveBattery = isRealSession && input.device.link === "connected"
    ? input.device.batteryPercent
    : null;
  const storedBattery = input.serverDevice?.batteryPercent ?? null;
  const hasLiveBattery = validBattery(liveBattery);
  const batteryPercent = hasLiveBattery ? liveBattery : validBattery(storedBattery) ? storedBattery : null;
  if (batteryPercent !== null && batteryPercent <= COLLAR_LOW_BATTERY_PERCENT) {
    notices.push({
      kind: "low_battery",
      batteryPercent,
      reported: !hasLiveBattery,
      reportedAt: !hasLiveBattery ? input.serverDevice?.lastSeenAt ?? null : null,
    });
  }

  // A manually unpaired device has no device id. A previous, pet-paired
  // device id is required before a transport error can be called unexpected.
  if (
    isRealSession
    && isPaired
    && input.device.deviceId
    && (input.device.link === "reconnecting" || input.device.link === "error")
  ) {
    notices.push({ kind: "unexpected_disconnect" });
  }

  // Simulation outcomes are never interpreted as real Collar notifications.
  if (isRealSession && isPaired && input.syncOutcome?.kind === "interrupted") {
    notices.push({ kind: "sync_interrupted" });
  } else if (isRealSession && isPaired && input.syncOutcome?.kind === "failed") {
    notices.push({ kind: "sync_failed" });
  }

  const syncedThroughAt = input.serverDevice?.syncedThroughAt;
  const syncTime = syncedThroughAt ? Date.parse(syncedThroughAt) : Number.NaN;
  if (Number.isFinite(syncTime) && now - syncTime > COLLAR_ACTIVITY_SYNC_STALE_MS) {
    notices.push({ kind: "activity_sync_stale", occurredAt: syncedThroughAt! });
  }

  return notices;
}

function validBattery(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}
