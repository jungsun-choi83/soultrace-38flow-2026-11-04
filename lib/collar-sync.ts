// One sync pass: collar → validate → server → acknowledge.
//
// Order matters for safety: the collar is told it may delete records only
// after the server has stored them (ackThroughSeq comes from the server), so
// an interrupted pass loses nothing; the next pass resumes after the last
// acknowledged record and the server ignores anything it already has.
//
// A simulated collar is processed locally only. It is never uploaded.

import {
  MAX_RECORDS_PER_UPLOAD,
  prepareActivityBatch,
  resumeFromSeq,
  summarizeWalkActivity,
  type ActivityRecord,
  type ActivityUpload,
  type WalkActivitySummary,
} from "./collar-activity.ts";
import type { CollarTransport, DeviceSnapshot } from "./collar-transport.ts";

export type ServerCollarDevice = {
  deviceId: string;
  bootId: number | null;
  ackedSeq: number | null;
  syncedThroughAt: string | null;
  lastSeenAt: string | null;
  batteryPercent: number | null;
};

export type IngestResult = {
  accepted: number;
  duplicates: number;
  rejected: number;
  ackThroughSeq: number | null;
  syncedThroughAt: string | null;
};

export type CollarSyncApi = {
  loadDevice(petId: string): Promise<{ ok: true; device: ServerCollarDevice | null } | { ok: false; error: string }>;
  upload(petId: string, upload: ActivityUpload): Promise<{ ok: true; result: IngestResult } | { ok: false; error: string }>;
};

export type SyncPhase = "idle" | "reading" | "uploading" | "acknowledging";

export type SyncCounts = { read: number; uploaded: number; duplicates: number; rejected: number };

export type SyncOutcome =
  | ({ kind: "simulated"; summary: WalkActivitySummary } & SyncCounts)
  | ({ kind: "synced"; syncedThroughAt: string | null } & SyncCounts)
  | ({ kind: "interrupted" } & SyncCounts)
  | { kind: "not_paired" }
  | { kind: "not_connected" }
  | { kind: "failed"; error: string };

function statusUpload(snapshot: DeviceSnapshot): ActivityUpload["status"] {
  return {
    bootId: snapshot.bootId ?? 0,
    oldestSeq: snapshot.oldestSeq ?? null,
    newestSeq: snapshot.newestSeq ?? null,
    deviceTime: snapshot.deviceTime ?? null,
    batteryPercent: snapshot.batteryPercent,
    firmware: snapshot.firmware,
    protocolVersion: snapshot.protocolVersion ?? null,
  };
}

export async function runCollarSync(input: {
  transport: CollarTransport;
  api: CollarSyncApi;
  petId: string;
  now?: () => number;
  onPhase?: (phase: SyncPhase) => void;
}): Promise<SyncOutcome> {
  const { transport, api, petId } = input;
  const now = input.now ?? (() => Date.now());
  const phase = input.onPhase ?? (() => {});

  let snapshot = transport.status();
  if (snapshot.link !== "connected") return { kind: "not_connected" };
  snapshot = await transport.refreshStatus();
  const bootId = snapshot.bootId;
  if (snapshot.link !== "connected" || !snapshot.deviceId || bootId === null || bootId === undefined) return { kind: "not_connected" };

  // Simulation: same validation and summary, nothing leaves the browser.
  if (transport.kind === "simulated" || snapshot.simulated) {
    phase("reading");
    const read = await transport.readActivity(resumeFromSeq({ bootId, oldestSeq: snapshot.oldestSeq ?? null }, null));
    const batch = prepareActivityBatch(read.records, { bootId, ackedSeq: null }, now());
    const first = batch.accepted[0];
    const last = batch.accepted[batch.accepted.length - 1];
    const summary = first && last
      ? summarizeWalkActivity({ startedAt: first.measuredFrom, endedAt: last.measuredTo }, batch.accepted, now())
      : summarizeWalkActivity({ startedAt: new Date(now()).toISOString(), endedAt: new Date(now()).toISOString() }, []);
    phase("idle");
    return { kind: "simulated", summary, read: read.records.length, uploaded: 0, duplicates: batch.duplicates, rejected: batch.rejected.length };
  }

  const server = await api.loadDevice(petId);
  if (!server.ok) return { kind: "failed", error: server.error };
  if (!server.device || server.device.deviceId !== snapshot.deviceId) return { kind: "not_paired" };

  const counts: SyncCounts = { read: 0, uploaded: 0, duplicates: 0, rejected: 0 };
  const sameBoot = server.device.bootId === bootId;
  const ackedSeq = sameBoot ? server.device.ackedSeq : null;
  const fromSeq = resumeFromSeq({ bootId, oldestSeq: snapshot.oldestSeq ?? null }, { bootId: server.device.bootId, ackedSeq: server.device.ackedSeq });

  let records: ActivityRecord[] = [];
  let complete = true;
  const hasNew = snapshot.newestSeq !== null && snapshot.newestSeq !== undefined && fromSeq <= snapshot.newestSeq;
  if (hasNew) {
    phase("reading");
    try {
      const read = await transport.readActivity(fromSeq);
      records = read.records;
      complete = read.complete;
    } catch {
      phase("idle");
      return { kind: "interrupted", ...counts };
    }
  }
  counts.read = records.length;

  const batch = prepareActivityBatch(records, { bootId, ackedSeq }, now());
  counts.duplicates = batch.duplicates;
  counts.rejected = batch.rejected.length;

  // Always at least one upload, so battery, last seen and "synced through" move
  // even when there was nothing new to read.
  const chunks: ActivityRecord[][] = [];
  for (let index = 0; index < batch.accepted.length; index += MAX_RECORDS_PER_UPLOAD) {
    chunks.push(batch.accepted.slice(index, index + MAX_RECORDS_PER_UPLOAD));
  }
  if (chunks.length === 0) chunks.push([]);

  let syncedThroughAt: string | null = server.device.syncedThroughAt;
  let ackThrough: number | null = ackedSeq;
  for (const chunk of chunks) {
    phase("uploading");
    const result = await api.upload(petId, { deviceId: snapshot.deviceId, status: statusUpload(snapshot), records: chunk });
    if (!result.ok) {
      phase("idle");
      return result.error === "device_not_paired" ? { kind: "not_paired" } : { kind: "interrupted", ...counts };
    }
    counts.uploaded += result.result.accepted;
    counts.duplicates += result.result.duplicates;
    counts.rejected += result.result.rejected;
    syncedThroughAt = result.result.syncedThroughAt ?? syncedThroughAt;
    const through = result.result.ackThroughSeq;
    if (through !== null && (ackThrough === null || through > ackThrough)) {
      phase("acknowledging");
      // If this fails the collar simply sends these again; the server ignores repeats.
      await transport.acknowledge(bootId, through).catch(() => {});
      ackThrough = through;
    }
  }
  phase("idle");

  const newest = snapshot.newestSeq ?? null;
  const caughtUp = newest === null || (ackThrough !== null && ackThrough >= newest);
  return complete && caughtUp ? { kind: "synced", syncedThroughAt, ...counts } : { kind: "interrupted", ...counts };
}
