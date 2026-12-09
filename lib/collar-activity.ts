// Collar activity pipeline: validate, de-duplicate, track what has been
// delivered, and summarise per walk. Pure, so the browser, the API route and
// the tests share one set of rules; supabase/migration_collar_activity.sql
// enforces the same rules again in the database.

import {
  ACTIVITY_CLASSES,
  isHardwareId,
  isSimulatedDeviceId,
  type ActivityClass,
  type WireActivityRecord,
} from "./collar-protocol.ts";

/** A record shorter than 1 s or longer than 1 h is rejected (PROVISIONAL record length). */
export const MAX_RECORD_SECONDS = 3600;
/** A record may end at most 5 minutes after the server clock (collar clock drift). */
export const MAX_CLOCK_SKEW_SECONDS = 300;
/** Records older than this are not accepted (collar storage is days, not months). */
export const MAX_RECORD_AGE_DAYS = 30;
/** No record can start before 2024-01-01: a collar with an unset clock reports ~1970. */
export const MIN_RECORD_EPOCH = 1_704_067_200;
/** Upload batch size, so one interrupted request never loses much progress. */
export const MAX_RECORDS_PER_UPLOAD = 500;
const U32_MAX = 0xffffffff;

export type ActivityRecord = {
  bootId: number;
  seq: number;
  measuredFrom: string;
  measuredTo: string;
  activity: ActivityClass;
  steps: number | null;
  confidence: number | null;
};

export type RejectReason =
  | "bad_sequence"
  | "bad_duration"
  | "clock_not_set"
  | "in_future"
  | "too_old"
  | "bad_activity"
  | "bad_steps"
  | "bad_confidence"
  | "other_boot";

export function fromWireRecord(record: WireActivityRecord): ActivityRecord {
  return {
    bootId: record.bootId,
    seq: record.seq,
    measuredFrom: new Date(record.startEpoch * 1000).toISOString(),
    measuredTo: new Date((record.startEpoch + record.durationSeconds) * 1000).toISOString(),
    activity: record.activity,
    steps: record.steps,
    confidence: record.confidence,
  };
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= U32_MAX;
}

export function validateActivityRecord(record: ActivityRecord, nowMs: number): RejectReason | null {
  if (!isU32(record.bootId) || !isU32(record.seq)) return "bad_sequence";
  const from = Date.parse(record.measuredFrom);
  const to = Date.parse(record.measuredTo);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return "bad_duration";
  const seconds = (to - from) / 1000;
  if (!(seconds >= 1 && seconds <= MAX_RECORD_SECONDS)) return "bad_duration";
  if (from / 1000 < MIN_RECORD_EPOCH) return "clock_not_set";
  if (to > nowMs + MAX_CLOCK_SKEW_SECONDS * 1000) return "in_future";
  if (to < nowMs - MAX_RECORD_AGE_DAYS * 86_400_000) return "too_old";
  if (!ACTIVITY_CLASSES.includes(record.activity)) return "bad_activity";
  if (record.steps !== null && !(Number.isInteger(record.steps) && record.steps >= 0 && record.steps < 0xffff)) return "bad_steps";
  if (record.confidence !== null && !(Number.isInteger(record.confidence) && record.confidence >= 0 && record.confidence <= 100)) return "bad_confidence";
  return null;
}

export type PreparedBatch = {
  accepted: ActivityRecord[];
  duplicates: number;
  rejected: { seq: number | null; reason: RejectReason }[];
};

/**
 * Validates one boot's records before upload: invalid ones are rejected with a
 * reason, repeats (same seq in the batch, or already acknowledged) are counted
 * as duplicates and dropped. Accepted records come back in sequence order.
 */
export function prepareActivityBatch(
  records: readonly ActivityRecord[],
  cursor: { bootId: number; ackedSeq: number | null },
  nowMs: number,
): PreparedBatch {
  const seen = new Set<number>();
  const accepted: ActivityRecord[] = [];
  const rejected: PreparedBatch["rejected"] = [];
  let duplicates = 0;
  for (const record of records) {
    const reason = validateActivityRecord(record, nowMs);
    if (reason) {
      rejected.push({ seq: isU32(record.seq) ? record.seq : null, reason });
      continue;
    }
    if (record.bootId !== cursor.bootId) {
      rejected.push({ seq: record.seq, reason: "other_boot" });
      continue;
    }
    if (seen.has(record.seq) || (cursor.ackedSeq !== null && record.seq <= cursor.ackedSeq)) {
      duplicates += 1;
      continue;
    }
    seen.add(record.seq);
    accepted.push(record);
  }
  accepted.sort((a, b) => a.seq - b.seq);
  return { accepted, duplicates, rejected };
}

/**
 * Highest sequence number such that every record from `startSeq` up to it is
 * present. The collar is acknowledged only this far, so a gap (lost
 * notification, interrupted transfer) is requested again on the next sync.
 */
export function contiguousThrough(seqs: Iterable<number>, startSeq: number): number | null {
  const present = new Set(seqs);
  if (!present.has(startSeq)) return null;
  let through = startSeq;
  while (present.has(through + 1)) through += 1;
  return through;
}

/** Where to resume reading: after the acknowledged seq of the same boot, else the collar's oldest. */
export function resumeFromSeq(
  device: { bootId: number; oldestSeq: number | null },
  server: { bootId: number | null; ackedSeq: number | null } | null,
): number {
  const oldest = device.oldestSeq ?? 0;
  if (server && server.bootId === device.bootId && server.ackedSeq !== null) return Math.max(server.ackedSeq + 1, oldest);
  return oldest;
}

// ---------------------------------------------------------------------------
// Per-walk results
// ---------------------------------------------------------------------------

export type WalkActivitySummary = {
  walkingSeconds: number;
  strollerSeconds: number;
  stillSeconds: number;
  unknownSeconds: number;
  /** Seconds of the walk covered by collar records. */
  recordedSeconds: number;
  recordCount: number;
};

export const EMPTY_SUMMARY: WalkActivitySummary = {
  walkingSeconds: 0, strollerSeconds: 0, stillSeconds: 0, unknownSeconds: 0, recordedSeconds: 0, recordCount: 0,
};

/** Seconds of each class that fall inside the walk (records are clipped to it). */
export function summarizeWalkActivity(
  walk: { startedAt: string; endedAt: string | null },
  records: readonly Pick<ActivityRecord, "measuredFrom" | "measuredTo" | "activity">[],
  nowMs: number = Date.now(),
): WalkActivitySummary {
  const start = Date.parse(walk.startedAt);
  const end = walk.endedAt ? Date.parse(walk.endedAt) : nowMs;
  const summary = { ...EMPTY_SUMMARY };
  for (const record of records) {
    const from = Math.max(start, Date.parse(record.measuredFrom));
    const to = Math.min(end, Date.parse(record.measuredTo));
    const seconds = Math.floor((to - from) / 1000);
    if (!(seconds > 0)) continue;
    summary.recordCount += 1;
    summary.recordedSeconds += seconds;
    if (record.activity === "walking") summary.walkingSeconds += seconds;
    else if (record.activity === "stroller") summary.strollerSeconds += seconds;
    else if (record.activity === "still") summary.stillSeconds += seconds;
    else summary.unknownSeconds += seconds;
  }
  return summary;
}

export type ActivitySyncStatus = "pending" | "partial" | "synced" | "unavailable";

/**
 * pending: nothing from the collar yet; partial: some records, but the collar
 * has not yet delivered everything up to the end of the walk (or the walk is
 * still going); synced: the walk ended and the collar delivered everything up
 * to (at least) that moment.
 */
export function deriveWalkSyncStatus(walk: { endedAt: string | null }, recordCount: number, syncedThroughAt: string | null): ActivitySyncStatus {
  if (walk.endedAt && syncedThroughAt && Date.parse(syncedThroughAt) >= Date.parse(walk.endedAt)) return "synced";
  return recordCount > 0 ? "partial" : "pending";
}

// ---------------------------------------------------------------------------
// Upload request (browser → API route)
// ---------------------------------------------------------------------------

export type CollarStatusUpload = {
  bootId: number;
  oldestSeq: number | null;
  newestSeq: number | null;
  deviceTime: string | null;
  batteryPercent: number | null;
  firmware: string | null;
  protocolVersion: number | null;
};

export type ActivityUpload = { deviceId: string; status: CollarStatusUpload; records: ActivityRecord[] };

export type UploadParse = { ok: true; upload: ActivityUpload } | { ok: false; error: "simulated_device" | "invalid_device" | "invalid_status" | "invalid_records" | "too_many_records" };

function optionalU32(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return isU32(value) ? value : undefined;
}

/**
 * Shape check for an upload. Simulated collars are refused here (and their ids
 * could never pass the database check either), so simulated measurements never
 * become real records.
 */
export function parseActivityUpload(body: unknown): UploadParse {
  const value = (body ?? {}) as Record<string, unknown>;
  if (isSimulatedDeviceId(value.deviceId)) return { ok: false, error: "simulated_device" };
  if (!isHardwareId(value.deviceId)) return { ok: false, error: "invalid_device" };
  const raw = (value.status ?? {}) as Record<string, unknown>;
  const oldestSeq = optionalU32(raw.oldestSeq);
  const newestSeq = optionalU32(raw.newestSeq);
  const battery = raw.batteryPercent;
  if (!isU32(raw.bootId) || oldestSeq === undefined || newestSeq === undefined) return { ok: false, error: "invalid_status" };
  if (battery !== null && battery !== undefined && !(Number.isInteger(battery) && (battery as number) >= 0 && (battery as number) <= 100)) {
    return { ok: false, error: "invalid_status" };
  }
  const deviceTime = typeof raw.deviceTime === "string" && Number.isFinite(Date.parse(raw.deviceTime)) ? raw.deviceTime : null;
  const status: CollarStatusUpload = {
    bootId: raw.bootId,
    oldestSeq,
    newestSeq,
    deviceTime,
    batteryPercent: typeof battery === "number" ? battery : null,
    firmware: typeof raw.firmware === "string" && /^[0-9A-Za-z.\-+_]{1,40}$/.test(raw.firmware) ? raw.firmware : null,
    protocolVersion: Number.isInteger(raw.protocolVersion) && (raw.protocolVersion as number) >= 0 && (raw.protocolVersion as number) <= 255 ? raw.protocolVersion as number : null,
  };
  if (!Array.isArray(value.records)) return { ok: false, error: "invalid_records" };
  if (value.records.length > MAX_RECORDS_PER_UPLOAD) return { ok: false, error: "too_many_records" };
  const records: ActivityRecord[] = [];
  for (const item of value.records) {
    const record = (item ?? {}) as Record<string, unknown>;
    if (typeof record.measuredFrom !== "string" || typeof record.measuredTo !== "string") return { ok: false, error: "invalid_records" };
    records.push({
      bootId: record.bootId as number,
      seq: record.seq as number,
      measuredFrom: record.measuredFrom,
      measuredTo: record.measuredTo,
      activity: record.activity as ActivityClass,
      steps: record.steps === null || record.steps === undefined ? null : record.steps as number,
      confidence: record.confidence === null || record.confidence === undefined ? null : record.confidence as number,
    });
  }
  return { ok: true, upload: { deviceId: value.deviceId, status, records } };
}

export function collarErrorFromDatabase(message: string | null | undefined, code: string | null | undefined) {
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883" || code === "42703") {
    return { status: 503, error: "collar_unavailable" } as const;
  }
  const text = message ?? "";
  if (text.includes("authentication_required")) return { status: 401, error: "authentication_required" } as const;
  if (text.includes("pet_not_found")) return { status: 404, error: "not_found" } as const;
  if (text.includes("pet_not_living")) return { status: 403, error: "not_living" } as const;
  if (text.includes("device_in_use")) return { status: 409, error: "device_in_use" } as const;
  if (text.includes("device_not_paired")) return { status: 409, error: "device_not_paired" } as const;
  if (text.includes("invalid_device")) return { status: 400, error: "invalid_device" } as const;
  if (text.includes("too_many_records")) return { status: 413, error: "too_many_records" } as const;
  return { status: 500, error: "collar_failed" } as const;
}
