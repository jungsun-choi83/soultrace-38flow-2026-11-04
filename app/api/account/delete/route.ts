import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { isMissingRelationError } from "@/lib/pet-first-archive";
import { privateJson } from "@/lib/pet-first-archive-server";
import { aiGenerationIdentityHash } from "@/lib/ai-generation-guard";
import { HOME_PET_COOKIE, homePetCookieOptions, savedHomePetId } from "@/lib/home-preference";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

// Where lib/free-trial-persistence-server.ts keeps trial uploads and results.
const FREE_TRIAL_BUCKET = "free-trial-results";

type Row = Record<string, unknown>;
type QueryResult = { data: unknown; error: { code?: string; message?: string } | null };
type Query = PromiseLike<QueryResult> & {
  select(columns: string): Query;
  delete(): Query;
  eq(column: string, value: string): Query;
  ilike(column: string, value: string): Query;
};
type Database = { from(table: string): Query };
type StorageFile = { name: string; id?: string | null; metadata?: unknown };
type StorageBucket = {
  list(path: string, options: { limit: number; offset: number }): Promise<{ data: StorageFile[] | null; error: { message?: string } | null }>;
  remove(paths: string[]): Promise<{ error: { message?: string } | null }>;
};
type StorageClient = {
  storage: {
    from(bucket: string): StorageBucket;
    listBuckets(): Promise<{ data: { id: string }[] | null; error: { message?: string } | null }>;
  };
};

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function optionalRows(db: Database, table: string, column: string, value: string, selected = "*"): Promise<Row[]> {
  const { data, error } = await db.from(table).select(selected).eq(column, value);
  if (error) {
    if (isMissingRelationError(error.code) || error.code === "42703") return [];
    throw new Error(`query:${table}`);
  }
  return Array.isArray(data) ? data.filter((item): item is Row => Boolean(item) && typeof item === "object") : [];
}

function addObjectPath(target: Map<string, Set<string>>, bucket: string, path: unknown): void {
  if (typeof path !== "string") return;
  const clean = path.replace(/^\/+/, "");
  if (!clean || clean.split("/").some((part) => !part || part === "." || part === "..")) return;
  const paths = target.get(bucket) ?? new Set<string>();
  paths.add(clean);
  target.set(bucket, paths);
}

async function listTree(bucket: StorageBucket, prefix: string): Promise<string[]> {
  const objects: string[] = [];
  const folders = [prefix];
  while (folders.length) {
    const folder = folders.pop()!;
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await bucket.list(folder, { limit: 100, offset });
      if (error) throw new Error("storage_list_failed");
      const page = data ?? [];
      for (const item of page) {
        if (!item.name || item.name === "." || item.name === "..") continue;
        const path = `${folder}/${item.name}`;
        if (item.id || item.metadata) objects.push(path);
        else folders.push(path);
      }
      if (page.length < 100) break;
    }
  }
  return objects;
}

async function removePaths(bucket: StorageBucket, paths: string[]): Promise<void> {
  const unique = [...new Set(paths)];
  for (let index = 0; index < unique.length; index += 100) {
    const { error } = await bucket.remove(unique.slice(index, index + 100));
    if (error) throw new Error("storage_remove_failed");
  }
}

async function deleteOptionalRows(db: Database, table: string, column: string, value: string): Promise<void> {
  const { error } = await db.from(table).delete().eq(column, value);
  if (error && !isMissingRelationError(error.code) && error.code !== "42703") throw new Error(`delete:${table}`);
}

/** Permanently removes only the currently authenticated account and its data. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return privateJson({ error: "request_rejected" }, 403);
  const body = (await request.json().catch(() => null)) as { confirmEmail?: unknown; confirmation?: unknown } | null;
  if (typeof body?.confirmEmail !== "string" || typeof body.confirmation !== "string" || body.confirmation !== "DELETE") {
    return privateJson({ error: "confirmation_required" }, 400);
  }

  const auth = await createSupabaseAuthServerClient();
  const user = auth ? (await auth.auth.getUser()).data.user : null;
  if (!auth || !user) return privateJson({ error: "authentication_required" }, 401);
  if (!user.email || body.confirmEmail.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
    return privateJson({ error: "confirmation_mismatch" }, 400);
  }

  const admin = createSupabaseServerClient();
  if (!admin) return privateJson({ error: "account_deletion_unavailable" }, 503);
  const db = admin as unknown as Database;
  const storage = admin as unknown as StorageClient;
  const objects = new Map<string, Set<string>>();

  try {
    const ownerIdentityHash = aiGenerationIdentityHash(user.email);
    const [submissions, legacyProfiles, seasonalResults, freeTrialResults, freeTrialPets, generationJobs] = await Promise.all([
      optionalRows(db, "soul_trace_submissions", "owner_user_id", user.id, "letter_id,hero_image_ref"),
      (async () => {
        const { data, error } = await db.from("soul_trace_profiles").select("letter_id,hero_image_ref,stamp_photo_ref")
          .ilike("user_email", escapeIlike(user.email!));
        if (error) {
          if (isMissingRelationError(error.code)) return [];
          throw new Error("query:soul_trace_profiles");
        }
        return Array.isArray(data) ? data.filter((item): item is Row => Boolean(item) && typeof item === "object") : [];
      })(),
      optionalRows(db, "seasonal_polaroid_results", "owner_user_id", user.id, "job_id,image_object_key"),
      optionalRows(db, "free_trial_results", "owner_user_id", user.id, "object_key"),
      optionalRows(db, "free_trial_pets", "owner_user_id", user.id, "original_photo_object_key"),
      ownerIdentityHash
        ? optionalRows(db, "ai_generation_jobs", "owner_identity_hash", ownerIdentityHash, "input_storage_path")
        : Promise.resolve([]),
    ]);

    for (const row of [...submissions, ...legacyProfiles]) {
      addObjectPath(objects, process.env.SOUL_TRACE_HERO_BUCKET?.trim() || "hero-images", row.hero_image_ref);
      if (typeof row.letter_id === "string" && /^[a-f0-9-]{36}$/i.test(row.letter_id)) {
        const stamp = typeof row.stamp_photo_ref === "string" ? row.stamp_photo_ref : null;
        if (stamp?.startsWith(`letters/${row.letter_id}/`)) addObjectPath(objects, "soul-trace-stamp-photos", stamp);
      }
    }
    for (const row of seasonalResults) {
      addObjectPath(objects, "ai-generation-inputs", row.image_object_key);
      if (typeof row.job_id === "string" && /^[a-f0-9]{64}$/i.test(row.job_id)) {
        const jobObjects = await listTree(storage.storage.from("ai-generation-inputs"), `seasonal-polaroid/${row.job_id}`);
        const paths = objects.get("ai-generation-inputs") ?? new Set<string>();
        jobObjects.forEach((path) => paths.add(path));
        objects.set("ai-generation-inputs", paths);
      }
    }
    for (const row of freeTrialResults) addObjectPath(objects, FREE_TRIAL_BUCKET, row.object_key);
    for (const row of freeTrialPets) addObjectPath(objects, FREE_TRIAL_BUCKET, row.original_photo_object_key);
    for (const row of generationJobs) addObjectPath(objects, "ai-generation-inputs", row.input_storage_path);

    // Archive and journal uploads use the authenticated owner's UUID as the first folder.
    // The journal bucket exists only once its migration is applied.
    const buckets = await storage.storage.listBuckets();
    if (buckets.error) throw new Error("storage_list_failed");
    const journalBuckets = (buckets.data ?? []).some((bucket) => bucket.id === "private-mood-journal")
      ? ["private-mood-journal"]
      : [];
    for (const bucketName of ["life-archive-photos", "life-archive-videos", ...journalBuckets]) {
      const bucket = storage.storage.from(bucketName);
      const accountObjects = await listTree(bucket, user.id);
      const paths = objects.get(bucketName) ?? new Set<string>();
      accountObjects.forEach((path) => paths.add(path));
      objects.set(bucketName, paths);
    }

    // Also remove generated and stamp images referenced by this account's records.
    for (const [bucketName, paths] of objects) {
      if (paths.size) await removePaths(storage.storage.from(bucketName), [...paths]);
    }

    // These older email-keyed rows predate UUID ownership and are not covered by owner cascades.
    const { error: legacyDeleteError } = await db.from("soul_trace_profiles").delete()
      .ilike("user_email", escapeIlike(user.email));
    if (legacyDeleteError && !isMissingRelationError(legacyDeleteError.code)) throw new Error("legacy_delete_failed");
    if (ownerIdentityHash) {
      await deleteOptionalRows(db, "ai_generation_jobs", "owner_identity_hash", ownerIdentityHash);
      await deleteOptionalRows(db, "ai_rate_limit_events", "subject_hash", ownerIdentityHash);
    }
    const { error: authDeleteError } = await admin.auth.admin.deleteUser(user.id);
    if (authDeleteError) throw new Error("auth_delete_failed");
    const response = privateJson({ deleted: true, userId: user.id }, 200);
    if (savedHomePetId((await cookies()).get(HOME_PET_COOKIE)?.value, user.id)) {
      response.cookies.set(HOME_PET_COOKIE, "", homePetCookieOptions(0));
    }
    return response;
  } catch (error) {
    console.error("[account-delete] deletion failed", { stage: error instanceof Error ? error.message : "unknown" });
    return privateJson({ error: "account_deletion_incomplete" }, 503);
  }
}
