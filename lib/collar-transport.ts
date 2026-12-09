import type { CollarConfig, DeviceLink, TransferEvent } from "./collar-config.ts";
import type { ActivityRecord } from "./collar-activity.ts";
import { SIMULATED_DEVICE_PREFIX } from "./collar-protocol.ts";

export type DeviceSnapshot = {
  link: DeviceLink;
  deviceId: string | null;
  batteryPercent: number | null;
  firmware: string | null;
  simulated: boolean;
  /** Collar protocol version (PROVISIONAL contract, lib/collar-protocol.ts). */
  protocolVersion?: number | null;
  /** Changes when the collar restarts; sequence numbers restart with it. */
  bootId?: number | null;
  oldestSeq?: number | null;
  newestSeq?: number | null;
  /** Collar clock at the last status read, ISO. */
  deviceTime?: string | null;
};

export type TransferProgress = { event: TransferEvent; progress: number };

export type TransferHandle = { cancel: () => void };

/**
 * Records read from the collar in one pass. `complete` is false when the
 * transfer stopped early (disconnect, timeout): what arrived is still valid and
 * the next sync resumes after the last acknowledged record.
 */
export type ActivityReadResult = { bootId: number; records: ActivityRecord[]; complete: boolean };

/**
 * Boundary between the collar UI and a device. Implementations: the simulated
 * transport below (development and tests; never uploaded) and the Web
 * Bluetooth transport (lib/collar-web-bluetooth.ts). A transport emits
 * `device_ack` only after the firmware confirms the payload.
 */
export interface CollarTransport {
  readonly kind: "simulated" | "ble";
  status(): DeviceSnapshot;
  connect(): Promise<DeviceSnapshot>;
  disconnect(): Promise<DeviceSnapshot>;
  send(config: CollarConfig, onProgress: (update: TransferProgress) => void): TransferHandle;
  /** Reads the collar's battery, clock and stored sequence range again. */
  refreshStatus(): Promise<DeviceSnapshot>;
  /** Reads stored activity records from `fromSeq` onward for the current boot. */
  readActivity(fromSeq: number): Promise<ActivityReadResult>;
  /** Tells the collar it may delete records up to `throughSeq` (after the server stored them). */
  acknowledge(bootId: number, throughSeq: number): Promise<void>;
  /** Connection and status changes, including unexpected disconnects and reconnects. */
  subscribe(listener: (snapshot: DeviceSnapshot) => void): () => void;
}

export const DISCONNECTED: DeviceSnapshot = { link: "unpaired", deviceId: null, batteryPercent: null, firmware: null, simulated: false };

export function encodeCollarPayload(config: CollarConfig): string {
  return JSON.stringify({
    v: config.version,
    face: config.face,
    top: config.top,
    bottom: config.bottom,
    brightness: config.brightness,
    wake: config.wake,
    asset: config.assetId,
  });
}

type Timer = (callback: () => void, ms: number) => unknown;
type ClearTimer = (handle: unknown) => void;

export const SIMULATED_DEVICE_ID = `${SIMULATED_DEVICE_PREFIX}collar-01`;
const SIMULATED_BOOT_ID = 1;

/**
 * Clearly simulated measurements for development: a 40-minute outing ending
 * now, as one-minute records. Illustrative only; never shown as a real walk and
 * never uploaded (the simulated device id cannot pass the server checks).
 */
export function simulatedOutingRecords(nowMs: number, plan: { stroller: number; walking: number } = { stroller: 22, walking: 18 }): ActivityRecord[] {
  const minutes = plan.stroller + plan.walking;
  const start = Math.floor(nowMs / 60_000) * 60_000 - minutes * 60_000;
  return Array.from({ length: minutes }, (_, index) => ({
    bootId: SIMULATED_BOOT_ID,
    seq: index,
    measuredFrom: new Date(start + index * 60_000).toISOString(),
    measuredTo: new Date(start + (index + 1) * 60_000).toISOString(),
    activity: index < plan.stroller ? "stroller" as const : "walking" as const,
    steps: null,
    confidence: null,
  }));
}

export function createSimulatedCollarTransport(options: {
  stepMs?: number;
  failSend?: boolean;
  setTimer?: Timer;
  clearTimer?: ClearTimer;
  /** Simulated records the collar "holds"; defaults to a 40-minute outing. */
  records?: () => ActivityRecord[];
  /** Stop a read after this many records, to rehearse an interrupted transfer. */
  interruptAfter?: number;
  now?: () => number;
} = {}): CollarTransport {
  const stepMs = options.stepMs ?? 600;
  const setTimer: Timer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer: ClearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const now = options.now ?? (() => Date.now());
  const listeners = new Set<(snapshot: DeviceSnapshot) => void>();
  let stored: ActivityRecord[] | null = null;
  let snapshot: DeviceSnapshot = DISCONNECTED;

  const held = () => (stored ??= (options.records ?? (() => simulatedOutingRecords(now())))());
  const publish = (next: DeviceSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
    return snapshot;
  };
  const connectedSnapshot = (): DeviceSnapshot => {
    const records = held();
    return {
      link: "connected",
      deviceId: SIMULATED_DEVICE_ID,
      batteryPercent: 82,
      firmware: "sim-0.1",
      simulated: true,
      protocolVersion: 1,
      bootId: SIMULATED_BOOT_ID,
      oldestSeq: records.length ? records[0]!.seq : null,
      newestSeq: records.length ? records[records.length - 1]!.seq : null,
      deviceTime: new Date(now()).toISOString(),
    };
  };

  return {
    kind: "simulated",
    status() {
      return snapshot;
    },
    async connect() {
      return publish(connectedSnapshot());
    },
    async disconnect() {
      return publish(DISCONNECTED);
    },
    async refreshStatus() {
      return snapshot.link === "connected" ? publish(connectedSnapshot()) : snapshot;
    },
    async readActivity(fromSeq) {
      if (snapshot.link !== "connected") throw new Error("not_connected");
      const pending = held().filter((record) => record.seq >= fromSeq);
      const limit = options.interruptAfter ?? Number.POSITIVE_INFINITY;
      return { bootId: SIMULATED_BOOT_ID, records: pending.slice(0, limit), complete: pending.length <= limit };
    },
    async acknowledge(bootId, throughSeq) {
      if (bootId !== SIMULATED_BOOT_ID) return;
      stored = held().filter((record) => record.seq > throughSeq);
      if (snapshot.link === "connected") publish(connectedSnapshot());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(_config, onProgress) {
      const timers: unknown[] = [];
      let canceled = false;
      const schedule = (index: number, update: TransferProgress) => {
        timers.push(setTimer(() => {
          if (!canceled) onProgress(update);
        }, stepMs * index));
      };
      if (snapshot.link !== "connected") {
        schedule(0, { event: "error", progress: 0 });
        return { cancel() {} };
      }
      schedule(0, { event: "enqueue", progress: 0 });
      schedule(1, { event: "start", progress: 10 });
      if (options.failSend) {
        schedule(2, { event: "error", progress: 40 });
      } else {
        schedule(2, { event: "chunks_done", progress: 100 });
        schedule(3, { event: "device_ack", progress: 100 });
      }
      return {
        cancel() {
          canceled = true;
          for (const timer of timers) clearTimer(timer);
          onProgress({ event: "cancel", progress: 0 });
        },
      };
    },
  };
}
