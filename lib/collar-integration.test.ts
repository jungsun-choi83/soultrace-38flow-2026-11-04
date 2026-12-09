import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  contiguousThrough,
  deriveWalkSyncStatus,
  fromWireRecord,
  parseActivityUpload,
  prepareActivityBatch,
  resumeFromSeq,
  summarizeWalkActivity,
  validateActivityRecord,
  type ActivityRecord,
  type ActivityUpload,
} from "./collar-activity.ts";
import { DEFAULT_COLLAR_CONFIG } from "./collar-config.ts";
import {
  ACTIVITY_CLASSIFICATION_VALIDATED,
  COLLAR_BLE_PROFILE,
  COMMAND,
  decodeFrame,
  encodeAckRecords,
  encodeActivityFrame,
  encodeCommandResultFrame,
  encodeDeviceInfoFrame,
  encodeEndOfRecordsFrame,
  encodeRequestRecords,
  encodeSetTime,
  encodeStatusFrame,
  encodeWriteConfig,
  isHardwareId,
  type CollarBleProfile,
  type WireActivityRecord,
} from "./collar-protocol.ts";
import { runCollarSync, type CollarSyncApi, type IngestResult, type ServerCollarDevice } from "./collar-sync.ts";
import { createSimulatedCollarTransport, SIMULATED_DEVICE_ID, simulatedOutingRecords } from "./collar-transport.ts";
import {
  createWebBluetoothCollarTransport,
  detectBluetoothSupport,
  type BleCharacteristic,
  type BleDevice,
  type BluetoothLike,
} from "./collar-web-bluetooth.ts";
import { mapWalkActivityRow, mapWalkRow, withWalkActivity } from "./pet-walks.ts";

const read = (path: string) => readFileSync(path, "utf8");
const NOW = Date.parse("2026-12-09T03:00:00Z");
const NOW_S = NOW / 1000;
const HW = "a1b2c3d4e5f60718";

// ---------------------------------------------------------------------------
// Protocol codec
// ---------------------------------------------------------------------------

test("every collar frame round-trips through the provisional binary codec", () => {
  const record: WireActivityRecord = { bootId: 7, seq: 42, startEpoch: NOW_S - 600, durationSeconds: 60, activity: "stroller", steps: null, confidence: 88 };
  assert.deepEqual(decodeFrame(encodeActivityFrame(record)), { type: "activity", record });
  assert.deepEqual(decodeFrame(encodeActivityFrame({ ...record, activity: "walking", steps: 120, confidence: null })), {
    type: "activity", record: { ...record, activity: "walking", steps: 120, confidence: null },
  });
  const status = { batteryPercent: 64, charging: true, clockSet: true, bootId: 7, oldestSeq: 3, newestSeq: 42, deviceEpoch: NOW_S };
  assert.deepEqual(decodeFrame(encodeStatusFrame(status)), { type: "status", status });
  assert.deepEqual(decodeFrame(encodeStatusFrame({ ...status, batteryPercent: null, oldestSeq: null, newestSeq: null })), {
    type: "status", status: { ...status, batteryPercent: null, oldestSeq: null, newestSeq: null },
  });
  assert.deepEqual(decodeFrame(encodeDeviceInfoFrame({ protocolVersion: 1, hardwareId: HW, firmware: "0.3.12" })), {
    type: "deviceInfo", info: { protocolVersion: 1, hardwareId: HW, firmware: "0.3.12" },
  });
  assert.deepEqual(decodeFrame(encodeCommandResultFrame(COMMAND.writeConfig, "ok", 9)), { type: "commandResult", result: { command: 4, result: "ok", value: 9 } });
  assert.deepEqual(decodeFrame(encodeEndOfRecordsFrame(7, 42)), { type: "endOfRecords", end: { bootId: 7, lastSeq: 42 } });
  // Every frame fits one default-MTU notification.
  for (const frame of [encodeActivityFrame(record), encodeStatusFrame(status), encodeRequestRecords(7, 1), encodeWriteConfig({ ...DEFAULT_COLLAR_CONFIG })]) {
    assert.ok(frame.length <= 20, String(frame.length));
  }
  assert.deepEqual([...encodeSetTime(1)], [COMMAND.setTime, 1, 0, 0, 0]);
  assert.deepEqual([...encodeAckRecords(1, 2)].slice(0, 1), [COMMAND.ackRecords]);
});

test("malformed or unknown frames are ignored, unknown activity codes stay unknown", () => {
  assert.equal(decodeFrame(new Uint8Array()), null);
  assert.equal(decodeFrame(Uint8Array.of(0x99, 1, 2)), null);
  assert.equal(decodeFrame(encodeActivityFrame({ bootId: 1, seq: 1, startEpoch: NOW_S, durationSeconds: 60, activity: "walking", steps: null, confidence: null }).slice(0, 18)), null);
  const odd = encodeActivityFrame({ bootId: 1, seq: 1, startEpoch: NOW_S, durationSeconds: 60, activity: "walking", steps: null, confidence: null });
  odd[1] = 42;
  assert.equal(decodeFrame(odd)?.type === "activity" && decodeFrame(odd)?.type === "activity" ? (decodeFrame(odd) as { record: { activity: string } }).record.activity : null, "unknown");
});

test("real Bluetooth stays off until the hardware contract is confirmed", () => {
  assert.equal(COLLAR_BLE_PROFILE, null);
  assert.equal(ACTIVITY_CLASSIFICATION_VALIDATED, false);
  assert.equal(isHardwareId(HW), true);
  assert.equal(isHardwareId(SIMULATED_DEVICE_ID), false, "a simulated id can never look like hardware");
  assert.equal(isHardwareId("A1B2C3D4E5F60718"), false);
});

// ---------------------------------------------------------------------------
// Validation, duplicates, sequence tracking
// ---------------------------------------------------------------------------

const rec = (seq: number, minutesAgo: number, activity: ActivityRecord["activity"] = "walking", bootId = 7): ActivityRecord => ({
  bootId,
  seq,
  measuredFrom: new Date(NOW - minutesAgo * 60_000).toISOString(),
  measuredTo: new Date(NOW - (minutesAgo - 1) * 60_000).toISOString(),
  activity,
  steps: null,
  confidence: null,
});

test("invalid measurements are rejected with a reason", () => {
  assert.equal(validateActivityRecord(rec(1, 10), NOW), null);
  assert.equal(validateActivityRecord({ ...rec(1, 10), seq: -1 }, NOW), "bad_sequence");
  assert.equal(validateActivityRecord({ ...rec(1, 10), measuredTo: rec(1, 10).measuredFrom }, NOW), "bad_duration");
  assert.equal(validateActivityRecord({ ...rec(1, 10), measuredTo: new Date(NOW + 3 * 3600_000).toISOString(), measuredFrom: new Date(NOW).toISOString() }, NOW), "bad_duration");
  assert.equal(validateActivityRecord({ ...rec(1, 10), measuredFrom: "1970-01-01T00:00:00Z", measuredTo: "1970-01-01T00:01:00Z" }, NOW), "clock_not_set");
  assert.equal(validateActivityRecord({ ...rec(1, -20) }, NOW), "in_future");
  assert.equal(validateActivityRecord({ ...rec(1, 60 * 24 * 40) }, NOW), "too_old");
  assert.equal(validateActivityRecord({ ...rec(1, 10), activity: "running" as never }, NOW), "bad_activity");
  assert.equal(validateActivityRecord({ ...rec(1, 10), steps: 70000 }, NOW), "bad_steps");
  assert.equal(validateActivityRecord({ ...rec(1, 10), confidence: 101 }, NOW), "bad_confidence");
});

test("duplicates (repeated seq, already acknowledged, other boot) are dropped", () => {
  const batch = prepareActivityBatch([rec(5, 5), rec(3, 7), rec(3, 7), rec(2, 8), rec(4, 6, "walking", 8), { ...rec(6, 4), seq: -1 }], { bootId: 7, ackedSeq: 2 }, NOW);
  assert.deepEqual(batch.accepted.map((record) => record.seq), [3, 5]);
  assert.equal(batch.duplicates, 2, "seq 3 twice, seq 2 already acknowledged");
  assert.deepEqual(batch.rejected.map((item) => item.reason).sort(), ["bad_sequence", "other_boot"]);
});

test("the collar is acknowledged only up to the first gap, and sync resumes after it", () => {
  assert.equal(contiguousThrough([3, 4, 5, 7, 8], 3), 5);
  assert.equal(contiguousThrough([4, 5], 3), null);
  assert.equal(resumeFromSeq({ bootId: 7, oldestSeq: 0 }, { bootId: 7, ackedSeq: 5 }), 6);
  assert.equal(resumeFromSeq({ bootId: 7, oldestSeq: 10 }, { bootId: 7, ackedSeq: 5 }), 10, "the collar already dropped older records");
  assert.equal(resumeFromSeq({ bootId: 8, oldestSeq: 0 }, { bootId: 7, ackedSeq: 5 }), 0, "a restarted collar starts over");
  assert.equal(resumeFromSeq({ bootId: 7, oldestSeq: null }, null), 0);
});

// ---------------------------------------------------------------------------
// Walk results
// ---------------------------------------------------------------------------

test("walking, stroller and total outing come only from records inside the walk", () => {
  const outing = simulatedOutingRecords(NOW, { stroller: 22, walking: 18 });
  const walk = { startedAt: outing[0]!.measuredFrom, endedAt: outing[outing.length - 1]!.measuredTo };
  const summary = summarizeWalkActivity(walk, outing, NOW);
  assert.equal(summary.walkingSeconds, 18 * 60);
  assert.equal(summary.strollerSeconds, 22 * 60);
  assert.equal(summary.recordedSeconds, 40 * 60);
  // A walk that started 10 minutes into the records only counts what overlaps it.
  const later = summarizeWalkActivity({ startedAt: outing[10]!.measuredFrom, endedAt: walk.endedAt }, outing, NOW);
  assert.equal(later.strollerSeconds, 12 * 60);
  assert.equal(later.walkingSeconds, 18 * 60);
  assert.equal(summarizeWalkActivity(walk, [], NOW).recordCount, 0, "no records, no numbers");
});

test("sync status: pending, partial, synced", () => {
  const ended = { endedAt: "2026-12-09T02:40:00Z" };
  assert.equal(deriveWalkSyncStatus(ended, 0, null), "pending");
  assert.equal(deriveWalkSyncStatus(ended, 12, "2026-12-09T02:30:00Z"), "partial");
  assert.equal(deriveWalkSyncStatus(ended, 40, "2026-12-09T02:40:00Z"), "synced");
  assert.equal(deriveWalkSyncStatus({ endedAt: null }, 5, "2026-12-09T02:59:00Z"), "partial", "a walk in progress is never fully synced");
});

test("walk history shows collar results only for stored records", () => {
  const walk = mapWalkRow({ walk_id: "w1", pet_id: "p", started_at: "2026-12-09T02:00:00Z", ended_at: "2026-12-09T02:40:00Z", duration_seconds: 2400, activity_sync_status: "partial" })!;
  assert.equal(walk.activitySyncStatus, "partial");
  const row = mapWalkActivityRow({ walk_id: "w1", walking_seconds: 1080, stroller_seconds: 1320, still_seconds: 0, unknown_seconds: 0, record_count: 40 })!;
  const shown = withWalkActivity(walk, new Map([[row.walkId, row.activity]]));
  assert.deepEqual(shown.activity, { walkingSeconds: 1080, strollerSeconds: 1320, stillSeconds: 0, unknownSeconds: 0, recordCount: 40 });
  assert.equal(mapWalkActivityRow({ walk_id: "w1", record_count: 0 }), null, "an empty totals row shows nothing");
  assert.equal(withWalkActivity({ ...walk, activitySyncStatus: "pending" }, new Map([[row.walkId, row.activity]])).activity, null);
});

// ---------------------------------------------------------------------------
// Upload request
// ---------------------------------------------------------------------------

test("uploads from a simulated collar or with a malformed body are refused", () => {
  const status = { bootId: 7, oldestSeq: 0, newestSeq: 1, deviceTime: null, batteryPercent: 50, firmware: "0.1.0", protocolVersion: 1 };
  assert.deepEqual(parseActivityUpload({ deviceId: SIMULATED_DEVICE_ID, status, records: [] }), { ok: false, error: "simulated_device" });
  assert.deepEqual(parseActivityUpload({ deviceId: "nope", status, records: [] }), { ok: false, error: "invalid_device" });
  assert.deepEqual(parseActivityUpload({ deviceId: HW, status: { ...status, bootId: -1 }, records: [] }), { ok: false, error: "invalid_status" });
  assert.deepEqual(parseActivityUpload({ deviceId: HW, status: { ...status, batteryPercent: 140 }, records: [] }), { ok: false, error: "invalid_status" });
  assert.deepEqual(parseActivityUpload({ deviceId: HW, status, records: Array.from({ length: 501 }, () => rec(1, 5)) }), { ok: false, error: "too_many_records" });
  assert.deepEqual(parseActivityUpload({ deviceId: HW, status, records: [{ seq: 1 }] }), { ok: false, error: "invalid_records" });
  const ok = parseActivityUpload({ deviceId: HW, status: { ...status, firmware: "<script>" }, records: [rec(1, 5)] });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.upload.status.firmware, null, "odd firmware strings are dropped");
});

// ---------------------------------------------------------------------------
// End-to-end with test adapters: fake collar (binary protocol) + fake server
// ---------------------------------------------------------------------------

const PROFILE: CollarBleProfile = {
  serviceUuid: "test-service",
  deviceInfoUuid: "test-info",
  statusUuid: "test-status",
  dataUuid: "test-data",
  controlUuid: "test-control",
};

type Listener = (event: { target: { value?: DataView | null } }) => void;

/** A collar that speaks the provisional protocol, for tests only. */
function createFakeCollar(options: { records: WireActivityRecord[]; bootId?: number; dropAfter?: number }) {
  const bootId = options.bootId ?? 7;
  let stored = [...options.records];
  let clock = 0;
  let connected = false;
  let dropAfter = options.dropAfter;
  const acks: number[] = [];
  const configs: number[] = [];
  const disconnectListeners: (() => void)[] = [];
  const toView = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const characteristic = (readFrame?: () => Uint8Array) => {
    const listeners: Listener[] = [];
    const char: BleCharacteristic & { notify(bytes: Uint8Array): void } = {
      readValue: async () => toView(readFrame!()),
      writeValueWithResponse: async () => {},
      startNotifications: async () => undefined,
      addEventListener: (_type, listener) => { listeners.push(listener); },
      notify: (bytes) => { if (connected) for (const listener of listeners) listener({ target: { value: toView(bytes) } }); },
    };
    return char;
  };
  const statusFrame = () => encodeStatusFrame({
    batteryPercent: 71, charging: false, clockSet: clock > 0, bootId,
    oldestSeq: stored.length ? stored[0]!.seq : null,
    newestSeq: stored.length ? stored[stored.length - 1]!.seq : null,
    deviceEpoch: clock || NOW_S,
  });
  const info = characteristic(() => encodeDeviceInfoFrame({ protocolVersion: 1, hardwareId: HW, firmware: "0.3.12" }));
  const status = characteristic(statusFrame);
  const data = characteristic();
  const later = (fn: () => void) => queueMicrotask(fn);
  const drop = () => {
    connected = false;
    server.connected = false;
    for (const listener of disconnectListeners) listener();
  };
  const control = characteristic();
  control.writeValueWithResponse = async (bytes: Uint8Array) => {
    if (!connected) throw new Error("NetworkError");
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const code = bytes[0]!;
    later(() => {
      if (code === COMMAND.setTime) { clock = v.getUint32(1, true); data.notify(encodeCommandResultFrame(code, "ok")); }
      else if (code === COMMAND.getStatus) data.notify(encodeCommandResultFrame(code, "ok"));
      else if (code === COMMAND.ackRecords) {
        const through = v.getUint32(5, true);
        acks.push(through);
        stored = stored.filter((record) => record.seq > through);
        data.notify(encodeCommandResultFrame(code, "ok"));
      } else if (code === COMMAND.writeConfig) {
        configs.push(v.getUint16(1, true));
        data.notify(encodeCommandResultFrame(code, "ok", v.getUint16(1, true)));
      } else if (code === COMMAND.requestRecords) {
        const from = v.getUint32(5, true);
        data.notify(encodeCommandResultFrame(code, "ok"));
        const sending = stored.filter((record) => record.seq >= from);
        for (const [index, record] of sending.entries()) {
          if (dropAfter !== undefined && index >= dropAfter) { dropAfter = undefined; drop(); return; }
          data.notify(encodeActivityFrame(record));
        }
        data.notify(encodeEndOfRecordsFrame(bootId, sending.length ? sending[sending.length - 1]!.seq : null));
      }
    });
  };
  const chars: Record<string, BleCharacteristic> = { "test-info": info, "test-status": status, "test-data": data, "test-control": control };
  const server = {
    connected: false,
    async connect() { connected = true; server.connected = true; return server; },
    disconnect() { drop(); },
    async getPrimaryService(uuid: string) {
      if (uuid !== PROFILE.serviceUuid) throw new Error("NotFoundError");
      return { getCharacteristic: async (id: string) => chars[id]! };
    },
  };
  const device: BleDevice = { id: "browser-random-id", gatt: server, addEventListener: (_type, listener) => { disconnectListeners.push(listener); } };
  const bluetooth: BluetoothLike = { getAvailability: async () => true, requestDevice: async () => device };
  return { bluetooth, acks, configs, drop, held: () => stored, setDropAfter: (n: number) => { dropAfter = n; } };
}

/** The server rules of ingest_collar_activity(), for tests only. */
function createFakeServer(paired: string | null) {
  const store = new Map<string, ActivityRecord>();
  let device: ServerCollarDevice | null = paired ? { deviceId: paired, bootId: null, ackedSeq: null, syncedThroughAt: null, lastSeenAt: null, batteryPercent: null } : null;
  const uploads: ActivityUpload[] = [];
  let failNext = false;
  const api: CollarSyncApi = {
    async loadDevice() { return { ok: true, device }; },
    async upload(_petId, upload) {
      uploads.push(upload);
      if (failNext) { failNext = false; return { ok: false, error: "offline" }; }
      if (!device || device.deviceId !== upload.deviceId) return { ok: false, error: "device_not_paired" };
      if (device.bootId !== upload.status.bootId) device = { ...device, bootId: upload.status.bootId, ackedSeq: null };
      let accepted = 0;
      let duplicates = 0;
      let rejected = 0;
      for (const record of upload.records) {
        if (validateActivityRecord(record, NOW) || record.bootId !== upload.status.bootId) { rejected += 1; continue; }
        const key = `${record.bootId}:${record.seq}`;
        if (store.has(key)) duplicates += 1;
        else { store.set(key, record); accepted += 1; }
      }
      const seqs = [...store.values()].filter((record) => record.bootId === upload.status.bootId).map((record) => record.seq);
      const start = device.ackedSeq === null ? upload.status.oldestSeq ?? Math.min(...seqs) : Math.max(device.ackedSeq + 1, upload.status.oldestSeq ?? 0);
      const through = contiguousThrough(seqs, start) ?? device.ackedSeq;
      const last = through === null ? null : store.get(`${upload.status.bootId}:${through}`);
      device = { ...device, ackedSeq: through, syncedThroughAt: last?.measuredTo ?? device.syncedThroughAt };
      const result: IngestResult = { accepted, duplicates, rejected, ackThroughSeq: through, syncedThroughAt: device.syncedThroughAt };
      return { ok: true, result };
    },
  };
  return { api, store, uploads, device: () => device, failNextUpload: () => { failNext = true; } };
}

const outingWire = (count: number, bootId = 7): WireActivityRecord[] => Array.from({ length: count }, (_, seq) => ({
  bootId, seq, startEpoch: NOW_S - (count - seq) * 60, durationSeconds: 60,
  activity: seq < count / 2 ? "stroller" : "walking", steps: null, confidence: null,
}));

function bleTransport(collar: ReturnType<typeof createFakeCollar>) {
  return createWebBluetoothCollarTransport({
    bluetooth: collar.bluetooth,
    profile: PROFILE,
    now: () => NOW,
    // Short delays run at once; long ones (timeouts) never fire in these tests.
    setTimer: (callback, ms) => { if (ms <= 5) queueMicrotask(callback); return ms; },
    clearTimer: () => {},
    reconnectDelaysMs: [1, 1],
    commandTimeoutMs: 60_000,
    readIdleMs: 60_000,
  });
}

test("Bluetooth transport: identifies the collar by hardware id, sets its clock, reads status", async () => {
  const collar = createFakeCollar({ records: outingWire(4) });
  const transport = bleTransport(collar);
  const snapshot = await transport.connect();
  assert.equal(snapshot.link, "connected");
  assert.equal(snapshot.deviceId, HW, "not the browser's random device id");
  assert.equal(snapshot.simulated, false);
  assert.equal(snapshot.batteryPercent, 71);
  assert.equal(snapshot.firmware, "0.3.12");
  assert.equal(snapshot.bootId, 7);
  assert.equal(snapshot.newestSeq, 3);
  assert.equal(transport.kind, "ble");
});

test("Bluetooth transport: screen settings count as applied only when the collar confirms that version", async () => {
  const collar = createFakeCollar({ records: [] });
  const transport = bleTransport(collar);
  await transport.connect();
  const events: string[] = [];
  await new Promise<void>((resolve) => {
    transport.send({ ...DEFAULT_COLLAR_CONFIG, version: 9 }, ({ event }) => { events.push(event); if (event === "device_ack" || event === "error") resolve(); });
  });
  assert.deepEqual(events, ["enqueue", "start", "chunks_done", "device_ack"]);
  assert.deepEqual(collar.configs, [9]);
});

test("full sync: records stored once, collar acknowledged only after the server stored them", async () => {
  const collar = createFakeCollar({ records: outingWire(40) });
  const server = createFakeServer(HW);
  const transport = bleTransport(collar);
  await transport.connect();
  const phases: string[] = [];
  const outcome = await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW, onPhase: (phase) => phases.push(phase) });
  assert.equal(outcome.kind, "synced");
  assert.equal(outcome.kind === "synced" && outcome.uploaded, 40);
  assert.equal(server.store.size, 40);
  assert.deepEqual(collar.acks, [39]);
  assert.equal(collar.held().length, 0, "the collar may free its storage");
  assert.ok(phases.indexOf("uploading") < phases.indexOf("acknowledging"), "never acknowledge before the upload");
  // A second pass has nothing new and changes nothing.
  const again = await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW });
  assert.equal(again.kind, "synced");
  assert.equal(server.store.size, 40);
});

test("interrupted transfer: what arrived is kept, the rest resumes on reconnect, nothing is counted twice", async () => {
  const collar = createFakeCollar({ records: outingWire(10), dropAfter: 6 });
  const server = createFakeServer(HW);
  const transport = bleTransport(collar);
  const states: string[] = [];
  transport.subscribe((snapshot) => states.push(snapshot.link));
  await transport.connect();
  const first = await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW });
  assert.equal(first.kind, "interrupted");
  assert.equal(server.store.size, 6);
  // The transport reconnects by itself after the unexpected drop.
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(states.includes("reconnecting"));
  assert.equal(transport.status().link, "connected");
  const second = await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW });
  assert.equal(second.kind, "synced");
  assert.equal(server.store.size, 10);
  assert.deepEqual([...server.store.keys()].sort(), Array.from({ length: 10 }, (_, seq) => `7:${seq}`).sort());
});

test("a failed upload never acknowledges, so the collar keeps the records for the next pass", async () => {
  const collar = createFakeCollar({ records: outingWire(5) });
  const server = createFakeServer(HW);
  const transport = bleTransport(collar);
  await transport.connect();
  server.failNextUpload();
  const outcome = await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW });
  assert.equal(outcome.kind, "interrupted");
  assert.deepEqual(collar.acks, []);
  assert.equal(collar.held().length, 5);
  const retry = await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW });
  assert.equal(retry.kind, "synced");
  assert.equal(server.store.size, 5);
});

test("a collar not paired with this pet uploads nothing", async () => {
  const collar = createFakeCollar({ records: outingWire(3) });
  const server = createFakeServer(null);
  const transport = bleTransport(collar);
  await transport.connect();
  assert.deepEqual(await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW }), { kind: "not_paired" });
  assert.equal(server.uploads.length, 0);
  const other = createFakeServer("ffffffffffffffff");
  assert.deepEqual(await runCollarSync({ transport, api: other.api, petId: "pet", now: () => NOW }), { kind: "not_paired" });
});

test("a simulated collar runs the same pipeline locally and never reaches the server", async () => {
  const transport = createSimulatedCollarTransport({ now: () => NOW });
  const server = createFakeServer(HW);
  await transport.connect();
  assert.equal(transport.status().simulated, true);
  const outcome = await runCollarSync({ transport, api: server.api, petId: "pet", now: () => NOW });
  assert.equal(outcome.kind, "simulated");
  assert.equal(outcome.kind === "simulated" && outcome.uploaded, 0);
  assert.equal(outcome.kind === "simulated" && outcome.summary.walkingSeconds, 18 * 60);
  assert.equal(outcome.kind === "simulated" && outcome.summary.strollerSeconds, 22 * 60);
  assert.equal(server.uploads.length, 0);
});

test("platform detection: iPhone, insecure pages, unsupported browsers and the pending contract", async () => {
  const bluetooth: BluetoothLike = { getAvailability: async () => true, requestDevice: async () => { throw new Error("no"); } };
  const base = { secureContext: true, bluetooth, profile: PROFILE };
  assert.equal(await detectBluetoothSupport({ ...base, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/131" }), "ios");
  assert.equal(await detectBluetoothSupport({ ...base, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 }), "ios", "iPad in desktop mode");
  assert.equal(await detectBluetoothSupport({ ...base, userAgent: "Android Chrome", secureContext: false }), "insecure_context");
  assert.equal(await detectBluetoothSupport({ ...base, userAgent: "Firefox", bluetooth: undefined }), "unsupported_browser");
  assert.equal(await detectBluetoothSupport({ ...base, userAgent: "Android Chrome", profile: null }), "profile_pending");
  assert.equal(await detectBluetoothSupport({ ...base, userAgent: "Android Chrome", bluetooth: { ...bluetooth, getAvailability: async () => false } }), "adapter_off");
  assert.equal(await detectBluetoothSupport({ ...base, userAgent: "Android Chrome" }), "available");
});

test("decoded wire records become ISO-timed records", () => {
  const record = fromWireRecord({ bootId: 1, seq: 2, startEpoch: NOW_S - 60, durationSeconds: 60, activity: "still", steps: 0, confidence: 50 });
  assert.equal(record.measuredTo, new Date(NOW).toISOString());
  assert.equal(record.activity, "still");
});

// ---------------------------------------------------------------------------
// Database, routes and screens
// ---------------------------------------------------------------------------

const migration = read("supabase/migration_collar_activity.sql");

test("migration: pairing, uniqueness and no direct writes", () => {
  assert.match(migration, /raise exception 'Apply migration_pet_walks\.sql before migration_collar_activity\.sql'/);
  assert.match(migration, /pet_collar_devices_one_active_device\s+on public\.pet_collar_devices \(device_id\) where unpaired_at is null/);
  assert.match(migration, /pet_collar_devices_one_active_per_pet\s+on public\.pet_collar_devices \(pet_id\) where unpaired_at is null/);
  assert.match(migration, /constraint pet_collar_activity_records_once unique \(device_id, boot_id, seq\)/);
  assert.match(migration, /device_id text not null check \(device_id ~ '\^\[0-9a-f\]\{16\}\$'\)/);
  assert.doesNotMatch(migration, /grant (insert|update|delete|all)[^;]*pet_collar/);
  assert.match(migration, /revoke all on function public\.refresh_walk_activity\(uuid\) from public, anon, authenticated;/);
  for (const fn of ["pair_collar_device(uuid, text, text, integer)", "unpair_collar_device(uuid)", "ingest_collar_activity(uuid, text, jsonb, jsonb)"]) {
    assert.ok(migration.includes(`revoke all on function public.${fn} from public, anon;`), fn);
  }
  assert.doesNotMatch(migration, /security definer\s*\n(?!set search_path = '')/);
});

test("migration: owner pairs a living pet; uploads need access and the pet's paired collar", () => {
  const pair = migration.slice(migration.indexOf("create or replace function public.pair_collar_device"), migration.indexOf("create or replace function public.unpair_collar_device"));
  assert.match(pair, /if v_owner is null or v_owner <> auth\.uid\(\) then/);
  assert.match(pair, /if v_status is distinct from 'living' then/);
  assert.match(pair, /raise exception 'device_in_use'/);
  const ingest = migration.slice(migration.indexOf("create or replace function public.ingest_collar_activity"));
  assert.match(ingest, /if not public\.can_access_pet\(p_pet_id\) then/);
  assert.match(ingest, /where devices\.pet_id = p_pet_id and devices\.device_id = p_device_id and devices\.unpaired_at is null\s+for update;/);
  assert.match(ingest, /on conflict \(device_id, boot_id, seq\) do nothing;/);
  assert.match(ingest, /walks\.pet_id = p_pet_id/);
  assert.match(ingest, /jsonb_array_length\(p_records\) > 500/);
  assert.match(ingest, /v_to > now\(\) \+ interval '5 minutes'/);
  assert.match(ingest, /numbered\.base = v_start/, "acknowledged only up to the first gap");
  assert.match(migration, /check \(activity_sync_status in \('pending', 'partial', 'synced', 'unavailable'\)\)/);
  const refresh = migration.slice(migration.indexOf("create or replace function public.refresh_walk_activity"), migration.indexOf("create or replace function public.pair_collar_device"));
  assert.match(refresh, /v_walk\.started_at >= v_device\.paired_at/);
  assert.match(refresh, /v_device\.synced_through_at >= v_walk\.ended_at/);
  const rollback = read("supabase/rollback_collar_activity.sql");
  assert.match(rollback, /drop table if exists public\.pet_collar_activity_records;/);
  assert.match(rollback, /check \(activity_sync_status in \('pending', 'synced', 'unavailable'\)\)/);
});

test("routes: pairing is owner-only, uploads are for carers, simulated collars are refused", () => {
  const device = read("app/api/my/pets/[petId]/collar/route.ts");
  assert.match(device, /export async function GET[\s\S]*?requirePetAccess\(petId\)/);
  assert.match(device, /export async function POST[\s\S]*?requireOwnedPet\(petId\)/);
  assert.match(device, /export async function DELETE[\s\S]*?requireOwnedPet\(petId\)/);
  assert.match(device, /isSimulatedDeviceId\(body\?\.deviceId\)\) return privateJson\(\{ error: "simulated_device" \}, 400\)/);
  const upload = read("app/api/my/pets/[petId]/collar/activity/route.ts");
  assert.match(upload, /requirePetAccess\(petId\)/);
  assert.match(upload, /parseActivityUpload\(/);
  assert.doesNotMatch(`${device}${upload}`, /createSupabaseServerClient|service_role/);
});

test("screens: Collar hub gets the connection panel; walk history shows only stored results", () => {
  const studio = read("components/collar-studio.tsx");
  assert.match(studio, /<CollarConnectionPanel t=\{t\} name=\{name\} \/>/);
  assert.match(studio, /noCollarTitle: "No Collar connected"/);
  assert.match(studio, /hardware configuration is confirmed/);
  assert.match(studio, /reconnectingBody:/);
  assert.match(studio, /realConnecting:/);
  assert.match(studio, /const busy = collar\.connecting \|\| collar\.syncPhase !== "idle" \|\| collar\.device\.link === "reconnecting"/);
  assert.match(studio, /const real = connected && !collar\.device\.simulated && !collar\.simulated/);
  assert.match(studio, /const lastSync = real && collar\.lastSyncAt/);
  assert.match(studio, /real && typeof collar\.device\.batteryPercent === "number"/);
  assert.match(studio, /collar\.device\.link === "error" \|\| collar\.connectError \? statusCopy\.connectionFailedTitle/);
  assert.match(studio, /outcome\.kind === "failed" \? t\.syncFailed/);
  assert.match(studio, /!connected && collar\.support === "available" \? \(\s+<button[\s\S]{0,120}?collar\.connectBluetooth\(\)/);
  assert.match(studio, /t\.simulatedResult/);
  assert.match(studio, /<HubTile href=\{withBack\(withPet\("\/walks", petId\)\)\} title=\{t\.activityTile\}/, "walks stay under Activity");
  assert.doesNotMatch(studio, /id="collar-activity"|#collar-activity/, "the redundant activity placeholder and its anchor are gone");
  assert.match(studio, /<HubTile href=\{contactHref\} title=\{t\.contactTile\}/, "lost-pet contact opens its pet-scoped settings screen");
  assert.match(studio, /step === "contact" \? \([\s\S]*?<CollarContactPanel/);
  assert.doesNotMatch(studio, /id="collar-contact" className="st-card[^>]*>\{t\.unavailable\}/, "lost-pet contact is no longer a placeholder");
  assert.match(read("lib/pet-walks.ts"), /export function walkPagePath\(petId: string \| null, page: "history" \| "start"/);
  assert.doesNotMatch(studio, /Wi-?Fi|와이파이|실시간 위치|real-?time location|live tracking/i);
  const walks = read("components/pet-walks.tsx");
  assert.match(walks, /\{walk\.activity \? <WalkActivityLines/);
  assert.match(walks, /!ACTIVITY_CLASSIFICATION_VALIDATED \? \(/);
  // No illustrative numbers anywhere on screen.
  for (const source of [studio, walks, read("components/living-home.tsx")]) {
    assert.doesNotMatch(source, /18\s*(분|min)|22\s*(분|min)|40\s*(분|min)/);
  }
  const provider = read("components/collar/collar-provider.tsx");
  assert.match(provider, /document\.visibilityState === "visible"/);
  assert.match(provider, /support !== "available" \|\| !bluetooth \|\| !COLLAR_BLE_PROFILE/);
  const sync = read("lib/collar-sync.ts");
  assert.match(sync, /if \(transport\.kind === "simulated" \|\| snapshot\.simulated\) \{[\s\S]*?uploaded: 0/);
});
