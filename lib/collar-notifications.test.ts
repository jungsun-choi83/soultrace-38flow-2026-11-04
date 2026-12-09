import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildCollarNotices,
  COLLAR_ACTIVITY_SYNC_STALE_MS,
  COLLAR_LOW_BATTERY_PERCENT,
} from "./collar-notifications.ts";
import type { DeviceSnapshot } from "./collar-transport.ts";
import type { ServerCollarDevice, SyncOutcome } from "./collar-sync.ts";

const NOW = Date.parse("2026-12-09T03:00:00.000Z");
const unpaired: DeviceSnapshot = {
  link: "unpaired", deviceId: null, batteryPercent: null, firmware: null, simulated: false,
};
const pairedDevice: ServerCollarDevice = {
  deviceId: "1234567890abcdef",
  bootId: 3,
  ackedSeq: 10,
  syncedThroughAt: new Date(NOW - COLLAR_ACTIVITY_SYNC_STALE_MS - 1).toISOString(),
  lastSeenAt: new Date(NOW - 60_000).toISOString(),
  batteryPercent: 19,
};

function notices(overrides: Partial<Parameters<typeof buildCollarNotices>[0]> = {}) {
  return buildCollarNotices({
    device: unpaired,
    simulated: false,
    pairing: "not_paired",
    serverDevice: null,
    syncOutcome: null,
    now: NOW,
    ...overrides,
  });
}

test("an unpaired Collar with no readings shows no notices", () => {
  assert.deepEqual(notices(), []);
});

test("real battery notices use actual valid readings and the 20% threshold", () => {
  assert.equal(COLLAR_LOW_BATTERY_PERCENT, 20);
  assert.deepEqual(notices({
    device: { ...unpaired, link: "connected", deviceId: pairedDevice.deviceId, batteryPercent: 20 },
    pairing: "paired",
  }), [{ kind: "low_battery", batteryPercent: 20, reported: false, reportedAt: null }]);
  assert.deepEqual(notices({
    device: { ...unpaired, link: "connected", batteryPercent: 21 },
  }), []);
  assert.deepEqual(notices({
    serverDevice: { ...pairedDevice, batteryPercent: 101 },
  }), [{ kind: "activity_sync_stale", occurredAt: pairedDevice.syncedThroughAt! }]);
});

test("a stored low battery is identified as a last report, not a live reading", () => {
  assert.deepEqual(notices({
    pairing: "paired",
    serverDevice: pairedDevice,
  }), [
    { kind: "low_battery", batteryPercent: 19, reported: true, reportedAt: pairedDevice.lastSeenAt },
    { kind: "activity_sync_stale", occurredAt: pairedDevice.syncedThroughAt! },
  ]);
});

test("simulation readings and outcomes never produce real Collar notices", () => {
  const simulatedOutcome: SyncOutcome = {
    kind: "simulated", read: 1, uploaded: 0, duplicates: 0, rejected: 0,
    summary: { walkingSeconds: 0, strollerSeconds: 0, stillSeconds: 0, unknownSeconds: 0, recordedSeconds: 0, recordCount: 0 },
  };
  assert.deepEqual(notices({
    device: { ...unpaired, link: "connected", deviceId: "sim", batteryPercent: 1, simulated: true },
    simulated: true,
    pairing: "paired",
    syncOutcome: simulatedOutcome,
  }), []);
});

test("only a paired real Collar with a retained device id can be unexpectedly disconnected", () => {
  assert.deepEqual(notices({ device: { ...unpaired, link: "error" } }), []);
  assert.deepEqual(notices({
    device: { ...unpaired, link: "reconnecting", deviceId: pairedDevice.deviceId },
    pairing: "not_paired",
  }), []);
  assert.deepEqual(notices({
    device: { ...unpaired, link: "reconnecting", deviceId: pairedDevice.deviceId },
    pairing: "paired",
    serverDevice: null,
  }), [{ kind: "unexpected_disconnect" }]);
  assert.deepEqual(notices({
    device: { ...unpaired, link: "unpaired", deviceId: null },
    pairing: "paired",
  }), []);
});

test("incomplete and failed real syncs surface; simulated, not-paired and complete syncs do not", () => {
  const base = {
    device: { ...unpaired, link: "connected" as const, deviceId: pairedDevice.deviceId },
    pairing: "paired" as const,
    serverDevice: null,
  };
  assert.deepEqual(notices({ ...base, syncOutcome: { kind: "interrupted", read: 2, uploaded: 1, duplicates: 0, rejected: 0 } }), [{ kind: "sync_interrupted" }]);
  assert.deepEqual(notices({ ...base, syncOutcome: { kind: "failed", error: "offline" } }), [{ kind: "sync_failed" }]);
  assert.deepEqual(notices({ ...base, syncOutcome: { kind: "not_paired" } }), []);
  assert.deepEqual(notices({ ...base, syncOutcome: { kind: "synced", syncedThroughAt: null, read: 0, uploaded: 0, duplicates: 0, rejected: 0 } }), []);
});

test("stale activity is reported only from a known server sync time older than 24 hours", () => {
  assert.deepEqual(notices({ serverDevice: null }), []);
  assert.deepEqual(notices({ serverDevice: { ...pairedDevice, batteryPercent: 60, syncedThroughAt: null } }), []);
  assert.deepEqual(notices({ serverDevice: { ...pairedDevice, batteryPercent: 60, syncedThroughAt: new Date(NOW - COLLAR_ACTIVITY_SYNC_STALE_MS).toISOString() } }), []);
  assert.deepEqual(notices({ serverDevice: pairedDevice }), [{ kind: "low_battery", batteryPercent: 19, reported: true, reportedAt: pairedDevice.lastSeenAt }, { kind: "activity_sync_stale", occurredAt: pairedDevice.syncedThroughAt! }]);
});

test("panel is fed from the selected Collar provider and has localized empty states", () => {
  const studio = readFileSync("components/collar-studio.tsx", "utf8");
  const provider = readFileSync("components/collar/collar-provider.tsx", "utf8");
  assert.match(studio, /<CollarNotificationsPanel t=\{t\} id="collar-alerts" \/>/);
  assert.match(studio, /noNotifications: "No notifications yet"/);
  assert.match(studio, /noNotifications: "아직 알림이 없어요\./);
  assert.match(studio, /serverDevice: collar\.serverDevice/);
  assert.doesNotMatch(studio, /id="collar-alerts" className="st-card[^>]*>\{t\.unavailable\}/);
  assert.match(provider, /api\.loadDevice\(petId\)/);
  assert.match(provider, /serverDevice: serverDevicePetId === pet\?\.petId \? serverDevice : null/);
});
