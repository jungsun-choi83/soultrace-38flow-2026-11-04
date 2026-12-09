// Web Bluetooth transport for the collar, built on the PROVISIONAL contract in
// lib/collar-protocol.ts. It is offered only when detectBluetoothSupport()
// returns "available", which requires a confirmed COLLAR_BLE_PROFILE.
//
// Platform facts (no native app or wrapper is used):
// * Android Chrome / Edge / Samsung Internet: Web Bluetooth works over HTTPS,
//   from a user tap, while the page is open in the foreground.
// * iPhone / iPad: every browser uses Apple's WebKit, which has no Web
//   Bluetooth. A native app would be needed (not built; needs approval).
// * Desktop Chrome / Edge: supported; Firefox and Safari: not supported.
// * Background: a web page cannot keep a Bluetooth link or sync in the
//   background or when closed. The collar keeps its records until they are
//   acknowledged, so the next foreground sync picks them up.

import { fromWireRecord, type ActivityRecord } from "./collar-activity.ts";
import type { CollarConfig } from "./collar-config.ts";
import {
  COMMAND,
  decodeFrame,
  encodeAckRecords,
  encodeGetStatus,
  encodeRequestRecords,
  encodeSetTime,
  encodeWriteConfig,
  STANDARD_BATTERY_SERVICE,
  type CollarBleProfile,
  type CollarFrame,
  type WireDeviceInfo,
  type WireStatus,
} from "./collar-protocol.ts";
import { DISCONNECTED, type ActivityReadResult, type CollarTransport, type DeviceSnapshot, type TransferProgress } from "./collar-transport.ts";

// Minimal Web Bluetooth surface (the DOM library does not include it).
export type BleCharacteristic = {
  readValue(): Promise<DataView>;
  writeValueWithResponse(value: Uint8Array): Promise<void>;
  startNotifications(): Promise<unknown>;
  addEventListener(type: "characteristicvaluechanged", listener: (event: { target: { value?: DataView | null } }) => void): void;
};
export type BleService = { getCharacteristic(uuid: string): Promise<BleCharacteristic> };
export type BleServer = { connected: boolean; connect(): Promise<BleServer>; disconnect(): void; getPrimaryService(uuid: string): Promise<BleService> };
export type BleDevice = {
  id: string;
  name?: string;
  gatt?: BleServer;
  addEventListener(type: "gattserverdisconnected", listener: () => void): void;
};
export type BluetoothLike = {
  getAvailability?(): Promise<boolean>;
  requestDevice(options: { filters: { services?: string[]; namePrefix?: string }[]; optionalServices?: (string | number)[] }): Promise<BleDevice>;
};

export type BluetoothSupport =
  | "available"
  | "ios"
  | "insecure_context"
  | "unsupported_browser"
  | "adapter_off"
  | "profile_pending";

/** What this browser can do, most actionable reason first. */
export async function detectBluetoothSupport(env: {
  userAgent: string;
  maxTouchPoints?: number;
  secureContext: boolean;
  bluetooth: BluetoothLike | undefined;
  profile: CollarBleProfile | null;
}): Promise<BluetoothSupport> {
  const ios = /iPhone|iPad|iPod/.test(env.userAgent) || (/Macintosh/.test(env.userAgent) && (env.maxTouchPoints ?? 0) > 1);
  if (ios) return "ios";
  if (!env.secureContext) return "insecure_context";
  if (!env.bluetooth) return "unsupported_browser";
  if (!env.profile) return "profile_pending";
  try {
    if (env.bluetooth.getAvailability && !(await env.bluetooth.getAvailability())) return "adapter_off";
  } catch {
    // Some browsers do not implement getAvailability; requestDevice will tell.
  }
  return "available";
}

export class CollarCommandError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

type Timer = (callback: () => void, ms: number) => unknown;

export type WebBluetoothOptions = {
  bluetooth: BluetoothLike;
  profile: CollarBleProfile;
  setTimer?: Timer;
  clearTimer?: (handle: unknown) => void;
  now?: () => number;
  commandTimeoutMs?: number;
  /** Silence after which a record transfer counts as interrupted. */
  readIdleMs?: number;
  /** Delays between automatic reconnect attempts after an unexpected drop. */
  reconnectDelaysMs?: number[];
};

export function createWebBluetoothCollarTransport(options: WebBluetoothOptions): CollarTransport {
  const { bluetooth, profile } = options;
  const setTimer: Timer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const now = options.now ?? (() => Date.now());
  const commandTimeoutMs = options.commandTimeoutMs ?? 5000;
  const readIdleMs = options.readIdleMs ?? 8000;
  const reconnectDelays = options.reconnectDelaysMs ?? [1000, 3000, 8000];

  const listeners = new Set<(snapshot: DeviceSnapshot) => void>();
  let snapshot: DeviceSnapshot = DISCONNECTED;
  let device: BleDevice | null = null;
  let control: BleCharacteristic | null = null;
  let statusChar: BleCharacteristic | null = null;
  let info: WireDeviceInfo | null = null;
  let userDisconnect = false;
  let generation = 0;
  const commandWaiters = new Map<number, { resolve: (value: number) => void; reject: (error: Error) => void }>();
  let reader: { bootId: number; records: ActivityRecord[]; finish: (complete: boolean) => void; touch: () => void } | null = null;

  const publish = (next: DeviceSnapshot) => {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
    return snapshot;
  };

  const applyStatus = (status: WireStatus) => publish({
    ...snapshot,
    link: "connected",
    deviceId: info?.hardwareId ?? snapshot.deviceId,
    firmware: info?.firmware ?? snapshot.firmware,
    protocolVersion: info?.protocolVersion ?? null,
    simulated: false,
    batteryPercent: status.batteryPercent,
    bootId: status.bootId,
    oldestSeq: status.oldestSeq,
    newestSeq: status.newestSeq,
    deviceTime: new Date(status.deviceEpoch * 1000).toISOString(),
  });

  const failPending = (reason: string) => {
    for (const waiter of commandWaiters.values()) waiter.reject(new CollarCommandError(reason));
    commandWaiters.clear();
    reader?.finish(false);
  };

  const onFrame = (frame: CollarFrame | null) => {
    if (!frame) return;
    if (frame.type === "status") applyStatus(frame.status);
    else if (frame.type === "commandResult") {
      const waiter = commandWaiters.get(frame.result.command);
      if (!waiter) return;
      commandWaiters.delete(frame.result.command);
      if (frame.result.result === "ok") waiter.resolve(frame.result.value);
      else waiter.reject(new CollarCommandError(frame.result.result));
    } else if (frame.type === "activity") {
      if (reader && frame.record.bootId === reader.bootId) {
        reader.records.push(fromWireRecord(frame.record));
        reader.touch();
      }
    } else if (frame.type === "endOfRecords") {
      if (reader && frame.end.bootId === reader.bootId) reader.finish(true);
    }
  };

  function command(bytes: Uint8Array): Promise<number> {
    const code = bytes[0]!;
    if (!control) return Promise.reject(new CollarCommandError("not_connected"));
    const target = control;
    return new Promise<number>((resolve, reject) => {
      const timer = setTimer(() => {
        if (commandWaiters.get(code)) {
          commandWaiters.delete(code);
          reject(new CollarCommandError("timeout"));
        }
      }, commandTimeoutMs);
      commandWaiters.set(code, {
        resolve: (value) => { clearTimer(timer); resolve(value); },
        reject: (error) => { clearTimer(timer); reject(error); },
      });
      target.writeValueWithResponse(bytes).catch((error: unknown) => {
        commandWaiters.delete(code);
        clearTimer(timer);
        reject(error instanceof Error ? error : new CollarCommandError("write_failed"));
      });
    });
  }

  /** Opens GATT, subscribes, sets the collar clock and reads its status. */
  async function attach(target: BleDevice): Promise<DeviceSnapshot> {
    const mine = ++generation;
    const server = await target.gatt!.connect();
    const service = await server.getPrimaryService(profile.serviceUuid);
    const [infoChar, status, data, ctrl] = await Promise.all([
      service.getCharacteristic(profile.deviceInfoUuid),
      service.getCharacteristic(profile.statusUuid),
      service.getCharacteristic(profile.dataUuid),
      service.getCharacteristic(profile.controlUuid),
    ]);
    const decodedInfo = decodeFrame(await infoChar.readValue());
    if (decodedInfo?.type !== "deviceInfo") throw new CollarCommandError("bad_device_info");
    info = decodedInfo.info;
    control = ctrl;
    statusChar = status;
    const forward = (event: { target: { value?: DataView | null } }) => {
      if (mine === generation && event.target.value) onFrame(decodeFrame(event.target.value));
    };
    data.addEventListener("characteristicvaluechanged", forward);
    status.addEventListener("characteristicvaluechanged", forward);
    await data.startNotifications();
    await status.startNotifications();
    await command(encodeSetTime(Math.floor(now() / 1000)));
    const read = decodeFrame(await status.readValue());
    if (read?.type !== "status") throw new CollarCommandError("bad_status");
    return applyStatus(read.status);
  }

  async function reconnect() {
    const target = device;
    if (!target) return;
    publish({ ...snapshot, link: "reconnecting" });
    for (const delay of reconnectDelays) {
      await new Promise<void>((resolve) => setTimer(resolve, delay));
      if (userDisconnect || device !== target) return;
      try {
        await attach(target);
        return;
      } catch {
        // Try again after the next delay.
      }
    }
    publish({ ...snapshot, link: "error" });
  }

  return {
    kind: "ble",
    status: () => snapshot,
    async connect() {
      userDisconnect = false;
      // Must run from a user tap: the browser shows its own device chooser.
      const chosen = await bluetooth.requestDevice({
        filters: [{ services: [profile.serviceUuid], ...(profile.namePrefix ? { namePrefix: profile.namePrefix } : {}) }],
        optionalServices: [STANDARD_BATTERY_SERVICE],
      });
      if (!chosen.gatt) throw new CollarCommandError("no_gatt");
      if (device !== chosen) {
        chosen.addEventListener("gattserverdisconnected", () => {
          if (device !== chosen) return;
          control = null;
          statusChar = null;
          failPending("disconnected");
          if (userDisconnect) publish(DISCONNECTED);
          else void reconnect();
        });
      }
      device = chosen;
      try {
        return await attach(chosen);
      } catch (error) {
        publish({ ...DISCONNECTED, link: "error" });
        throw error;
      }
    },
    async disconnect() {
      userDisconnect = true;
      failPending("disconnected");
      device?.gatt?.disconnect();
      device = null;
      control = null;
      statusChar = null;
      info = null;
      return publish(DISCONNECTED);
    },
    async refreshStatus() {
      if (!statusChar || snapshot.link !== "connected") return snapshot;
      await command(encodeGetStatus()).catch(() => 0);
      const read = decodeFrame(await statusChar.readValue());
      return read?.type === "status" ? applyStatus(read.status) : snapshot;
    },
    async readActivity(fromSeq): Promise<ActivityReadResult> {
      const bootId = snapshot.bootId;
      if (snapshot.link !== "connected" || bootId === null || bootId === undefined) throw new CollarCommandError("not_connected");
      if (reader) throw new CollarCommandError("busy");
      return new Promise<ActivityReadResult>((resolve) => {
        let idle: unknown = null;
        const records: ActivityRecord[] = [];
        const finish = (complete: boolean) => {
          if (idle !== null) clearTimer(idle);
          reader = null;
          resolve({ bootId, records, complete });
        };
        const touch = () => {
          if (idle !== null) clearTimer(idle);
          idle = setTimer(() => finish(false), readIdleMs);
        };
        reader = { bootId, records, finish, touch };
        touch();
        command(encodeRequestRecords(bootId, fromSeq)).catch(() => finish(false));
      });
    },
    async acknowledge(bootId, throughSeq) {
      await command(encodeAckRecords(bootId, throughSeq));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(config: CollarConfig, onProgress: (update: TransferProgress) => void) {
      let canceled = false;
      const emit = (update: TransferProgress) => { if (!canceled) onProgress(update); };
      if (snapshot.link !== "connected") {
        emit({ event: "error", progress: 0 });
        return { cancel() {} };
      }
      emit({ event: "enqueue", progress: 0 });
      emit({ event: "start", progress: 10 });
      command(encodeWriteConfig({ version: config.version, face: config.face, top: config.top, bottom: config.bottom, brightness: config.brightness, wake: config.wake }))
        .then((applied) => {
          emit({ event: "chunks_done", progress: 100 });
          // "Applied" only when the collar confirms this exact version.
          emit(applied === (config.version & 0xffff) ? { event: "device_ack", progress: 100 } : { event: "error", progress: 100 });
        })
        .catch(() => emit({ event: "error", progress: 40 }));
      return {
        cancel() {
          canceled = true;
          onProgress({ event: "cancel", progress: 0 });
        },
      };
    },
  };
}

export { COMMAND };
