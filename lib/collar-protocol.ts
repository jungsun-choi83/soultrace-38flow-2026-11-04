// Soul Trace ⇄ Collar communication contract — PROVISIONAL.
//
// No hardware specification exists yet. The only confirmed fact is the board:
// Seeed XIAO BLE nRF52840 Sense (docs/SOULTRACE_CONSUMER_REWORK_SPEC.md §5).
// Everything below marked PROVISIONAL is a proposal for the hardware engineer
// to accept or replace (docs/collar-ble-protocol.md lists every open question).
// Real Bluetooth stays switched off until COLLAR_BLE_PROFILE is filled in with
// confirmed values: no service id is invented and used against real devices.

/** PROVISIONAL protocol version this app speaks. The collar reports its own. */
export const COLLAR_PROTOCOL_VERSION = 1;

/**
 * GATT layout of the collar. `null` until the hardware engineer confirms the
 * service and characteristic UUIDs; while null, real Bluetooth is not offered.
 */
export type CollarBleProfile = {
  /** Primary custom service the app filters the device chooser by. */
  serviceUuid: string;
  /** Read: device info frame (0x30). */
  deviceInfoUuid: string;
  /** Read + notify: status frame (0x20). */
  statusUuid: string;
  /** Notify: activity records (0x10), end-of-records (0x41), command results (0x40). */
  dataUuid: string;
  /** Write with response: commands (0x01–0x05). */
  controlUuid: string;
  /** Optional advertised-name prefix for the chooser, e.g. "SoulTrace". */
  namePrefix?: string;
};

export const COLLAR_BLE_PROFILE: CollarBleProfile | null = null;

/**
 * Bluetooth SIG standard services. These numbers are the standard ones, but
 * whether the collar firmware exposes them is NOT confirmed.
 */
export const STANDARD_BATTERY_SERVICE = 0x180f;
export const STANDARD_BATTERY_LEVEL = 0x2a19;

// ---------------------------------------------------------------------------
// Activity classes
// ---------------------------------------------------------------------------

/**
 * What the collar says the pet was doing during a record. The classifier runs
 * on the collar and has NOT been validated against real sensor data: screens
 * must present results as provisional (ACTIVITY_CLASSIFICATION_VALIDATED).
 */
export type ActivityClass = "walking" | "stroller" | "still" | "unknown";

export const ACTIVITY_CLASSES: readonly ActivityClass[] = ["walking", "stroller", "still", "unknown"];

/** Flip only after the classifier is validated against real measurements. */
export const ACTIVITY_CLASSIFICATION_VALIDATED = false;

/** PROVISIONAL wire codes. Unknown codes decode to "unknown", never rejected. */
const CLASS_CODES: Record<ActivityClass, number> = { unknown: 0, walking: 1, stroller: 2, still: 3 };

export function activityClassFromCode(code: number): ActivityClass {
  return (Object.keys(CLASS_CODES) as ActivityClass[]).find((key) => CLASS_CODES[key] === code) ?? "unknown";
}

export function activityClassCode(activity: ActivityClass): number {
  return CLASS_CODES[activity];
}

// ---------------------------------------------------------------------------
// Frames (PROVISIONAL binary layout, little-endian, ≤ 20 bytes so each fits a
// default ATT MTU notification without negotiation)
// ---------------------------------------------------------------------------

export const FRAME = {
  activityRecord: 0x10,
  status: 0x20,
  deviceInfo: 0x30,
  commandResult: 0x40,
  endOfRecords: 0x41,
} as const;

export const COMMAND = {
  setTime: 0x01,
  requestRecords: 0x02,
  ackRecords: 0x03,
  writeConfig: 0x04,
  getStatus: 0x05,
} as const;

export type CommandCode = (typeof COMMAND)[keyof typeof COMMAND];

export const RESULT = { ok: 0, unsupported: 1, invalid: 2, busy: 3, storage: 4 } as const;
export type ResultName = keyof typeof RESULT;

const NO_U16 = 0xffff;
const NO_U8 = 0xff;
const U32_MAX = 0xffffffff;

/** One activity record as the collar stores it (times on the collar clock). */
export type WireActivityRecord = {
  bootId: number;
  seq: number;
  startEpoch: number;
  durationSeconds: number;
  activity: ActivityClass;
  steps: number | null;
  confidence: number | null;
};

export type WireStatus = {
  batteryPercent: number | null;
  charging: boolean;
  clockSet: boolean;
  bootId: number;
  oldestSeq: number | null;
  newestSeq: number | null;
  deviceEpoch: number;
};

export type WireDeviceInfo = {
  protocolVersion: number;
  /** 8-byte hardware id as 16 lowercase hex characters. */
  hardwareId: string;
  firmware: string;
};

export type WireCommandResult = { command: number; result: ResultName | "unknown"; value: number };

export type WireEndOfRecords = { bootId: number; lastSeq: number | null };

export type CollarFrame =
  | { type: "activity"; record: WireActivityRecord }
  | { type: "status"; status: WireStatus }
  | { type: "deviceInfo"; info: WireDeviceInfo }
  | { type: "commandResult"; result: WireCommandResult }
  | { type: "endOfRecords"; end: WireEndOfRecords };

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** Decodes one notification. Returns null for anything malformed or unknown. */
export function decodeFrame(input: ArrayBuffer | DataView | Uint8Array): CollarFrame | null {
  const bytes = input instanceof Uint8Array
    ? input
    : input instanceof DataView
      ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
      : new Uint8Array(input);
  if (bytes.length < 1) return null;
  const v = view(bytes);
  switch (bytes[0]) {
    case FRAME.activityRecord: {
      if (bytes.length !== 19) return null;
      const steps = v.getUint16(16, true);
      const confidence = v.getUint8(18);
      return {
        type: "activity",
        record: {
          activity: activityClassFromCode(v.getUint8(1)),
          bootId: v.getUint32(2, true),
          seq: v.getUint32(6, true),
          startEpoch: v.getUint32(10, true),
          durationSeconds: v.getUint16(14, true),
          steps: steps === NO_U16 ? null : steps,
          confidence: confidence === NO_U8 ? null : confidence,
        },
      };
    }
    case FRAME.status: {
      if (bytes.length !== 19) return null;
      const battery = v.getUint8(1);
      const flags = v.getUint8(2);
      const oldest = v.getUint32(7, true);
      const newest = v.getUint32(11, true);
      return {
        type: "status",
        status: {
          batteryPercent: battery === NO_U8 || battery > 100 ? null : battery,
          charging: (flags & 0b01) !== 0,
          clockSet: (flags & 0b10) !== 0,
          bootId: v.getUint32(3, true),
          oldestSeq: oldest === U32_MAX ? null : oldest,
          newestSeq: newest === U32_MAX ? null : newest,
          deviceEpoch: v.getUint32(15, true),
        },
      };
    }
    case FRAME.deviceInfo: {
      if (bytes.length !== 13) return null;
      const id = [...bytes.subarray(2, 10)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      return {
        type: "deviceInfo",
        info: { protocolVersion: bytes[1]!, hardwareId: id, firmware: `${bytes[10]}.${bytes[11]}.${bytes[12]}` },
      };
    }
    case FRAME.commandResult: {
      if (bytes.length !== 5) return null;
      const code = v.getUint8(2);
      const result = (Object.keys(RESULT) as ResultName[]).find((key) => RESULT[key] === code) ?? "unknown";
      return { type: "commandResult", result: { command: v.getUint8(1), result, value: v.getUint16(3, true) } };
    }
    case FRAME.endOfRecords: {
      if (bytes.length !== 9) return null;
      const last = v.getUint32(5, true);
      return { type: "endOfRecords", end: { bootId: v.getUint32(1, true), lastSeq: last === U32_MAX ? null : last } };
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Encoders: commands the app writes, plus device frames for the test adapters
// ---------------------------------------------------------------------------

function frame(length: number, write: (v: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(length);
  write(view(bytes));
  return bytes;
}

function u32(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > U32_MAX) throw new RangeError("u32 out of range");
  return value;
}

export function encodeSetTime(epochSeconds: number): Uint8Array {
  return frame(5, (v) => { v.setUint8(0, COMMAND.setTime); v.setUint32(1, u32(epochSeconds), true); });
}

export function encodeRequestRecords(bootId: number, fromSeq: number): Uint8Array {
  return frame(9, (v) => { v.setUint8(0, COMMAND.requestRecords); v.setUint32(1, u32(bootId), true); v.setUint32(5, u32(fromSeq), true); });
}

/** Lets the collar free storage up to and including `throughSeq`. Sent only after the server stored them. */
export function encodeAckRecords(bootId: number, throughSeq: number): Uint8Array {
  return frame(9, (v) => { v.setUint8(0, COMMAND.ackRecords); v.setUint32(1, u32(bootId), true); v.setUint32(5, u32(throughSeq), true); });
}

export function encodeGetStatus(): Uint8Array {
  return Uint8Array.of(COMMAND.getStatus);
}

/** PROVISIONAL codes for the screen settings designed in Collar Studio. */
export const CONFIG_CODES = {
  face: { video: 0, steps: 1, ring: 2, minimal: 3, photo: 4 },
  metric: { name: 0, steps: 1, elapsed: 2, distance: 3, battery: 4, heart: 5, none: 6 },
  wake: { tap: 0, raise: 1, always: 2 },
} as const;

export type WireConfig = {
  version: number;
  face: keyof typeof CONFIG_CODES.face;
  top: keyof typeof CONFIG_CODES.metric;
  bottom: keyof typeof CONFIG_CODES.metric;
  brightness: number;
  wake: keyof typeof CONFIG_CODES.wake;
};

export function encodeWriteConfig(config: WireConfig): Uint8Array {
  return frame(8, (v) => {
    v.setUint8(0, COMMAND.writeConfig);
    v.setUint16(1, config.version & 0xffff, true);
    v.setUint8(3, CONFIG_CODES.face[config.face]);
    v.setUint8(4, CONFIG_CODES.metric[config.top]);
    v.setUint8(5, CONFIG_CODES.metric[config.bottom]);
    v.setUint8(6, Math.min(100, Math.max(0, Math.round(config.brightness))));
    v.setUint8(7, CONFIG_CODES.wake[config.wake]);
  });
}

// Device-side encoders: used only by tests and the simulated / fake adapters.

export function encodeActivityFrame(record: WireActivityRecord): Uint8Array {
  return frame(19, (v) => {
    v.setUint8(0, FRAME.activityRecord);
    v.setUint8(1, activityClassCode(record.activity));
    v.setUint32(2, u32(record.bootId), true);
    v.setUint32(6, u32(record.seq), true);
    v.setUint32(10, u32(record.startEpoch), true);
    v.setUint16(14, record.durationSeconds, true);
    v.setUint16(16, record.steps ?? NO_U16, true);
    v.setUint8(18, record.confidence ?? NO_U8);
  });
}

export function encodeStatusFrame(status: WireStatus): Uint8Array {
  return frame(19, (v) => {
    v.setUint8(0, FRAME.status);
    v.setUint8(1, status.batteryPercent ?? NO_U8);
    v.setUint8(2, (status.charging ? 0b01 : 0) | (status.clockSet ? 0b10 : 0));
    v.setUint32(3, u32(status.bootId), true);
    v.setUint32(7, status.oldestSeq ?? U32_MAX, true);
    v.setUint32(11, status.newestSeq ?? U32_MAX, true);
    v.setUint32(15, u32(status.deviceEpoch), true);
  });
}

export function encodeDeviceInfoFrame(info: WireDeviceInfo): Uint8Array {
  const [major = 0, minor = 0, patch = 0] = info.firmware.split(".").map((part) => Number(part) || 0);
  const id = info.hardwareId.match(/../g)?.map((pair) => parseInt(pair, 16)) ?? [];
  return Uint8Array.of(FRAME.deviceInfo, info.protocolVersion, ...id.slice(0, 8), major, minor, patch);
}

export function encodeCommandResultFrame(command: number, result: ResultName, value = 0): Uint8Array {
  return frame(5, (v) => { v.setUint8(0, FRAME.commandResult); v.setUint8(1, command); v.setUint8(2, RESULT[result]); v.setUint16(3, value, true); });
}

export function encodeEndOfRecordsFrame(bootId: number, lastSeq: number | null): Uint8Array {
  return frame(9, (v) => { v.setUint8(0, FRAME.endOfRecords); v.setUint32(1, u32(bootId), true); v.setUint32(5, lastSeq ?? U32_MAX, true); });
}

/** Real hardware ids: exactly 16 lowercase hex characters (8 bytes, PROVISIONAL). */
export function isHardwareId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{16}$/.test(value);
}

/** Ids of simulated collars. They can never pass isHardwareId, so never reach real records. */
export const SIMULATED_DEVICE_PREFIX = "sim-";

export function isSimulatedDeviceId(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(SIMULATED_DEVICE_PREFIX);
}
