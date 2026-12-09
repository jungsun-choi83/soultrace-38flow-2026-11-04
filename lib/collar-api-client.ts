// Browser calls to the collar API routes, shaped for runCollarSync().

import type { ActivityUpload } from "./collar-activity.ts";
import type { CollarSyncApi, IngestResult, ServerCollarDevice } from "./collar-sync.ts";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  return (await response.json().catch(() => null)) as Record<string, unknown> | null;
}

function errorOf(body: Record<string, unknown> | null, fallback: string): string {
  return typeof body?.error === "string" ? body.error : fallback;
}

export function collarApiPath(petId: string, part: "" | "/activity" = ""): string {
  return `/api/my/pets/${encodeURIComponent(petId)}/collar${part}`;
}

export function createCollarApiClient(fetcher: Fetch = (input, init) => fetch(input, init)): CollarSyncApi & {
  pair(petId: string, device: { deviceId: string; firmware: string | null; protocolVersion: number | null }): Promise<{ ok: true; device: ServerCollarDevice } | { ok: false; error: string }>;
  unpair(petId: string): Promise<{ ok: boolean; error?: string }>;
} {
  return {
    async loadDevice(petId) {
      try {
        const response = await fetcher(collarApiPath(petId), { cache: "no-store" });
        const body = await readJson(response);
        if (!response.ok) return { ok: false, error: errorOf(body, "unavailable") };
        return { ok: true, device: (body?.device ?? null) as ServerCollarDevice | null };
      } catch {
        return { ok: false, error: "offline" };
      }
    },
    async upload(petId, upload: ActivityUpload) {
      try {
        const response = await fetcher(collarApiPath(petId, "/activity"), {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(upload),
        });
        const body = await readJson(response);
        if (!response.ok || !body?.result) return { ok: false, error: errorOf(body, "upload_failed") };
        return { ok: true, result: body.result as IngestResult };
      } catch {
        return { ok: false, error: "offline" };
      }
    },
    async pair(petId, device) {
      try {
        const response = await fetcher(collarApiPath(petId), {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(device),
        });
        const body = await readJson(response);
        if (!response.ok || !body?.device) return { ok: false, error: errorOf(body, "pair_failed") };
        return { ok: true, device: body.device as ServerCollarDevice };
      } catch {
        return { ok: false, error: "offline" };
      }
    },
    async unpair(petId) {
      try {
        const response = await fetcher(collarApiPath(petId), { method: "DELETE", cache: "no-store" });
        return response.ok ? { ok: true } : { ok: false, error: errorOf(await readJson(response), "unpair_failed") };
      } catch {
        return { ok: false, error: "offline" };
      }
    },
  };
}
