import "server-only";

import { after } from "next/server";
import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import OpenAI from "openai";
import { generateTrialPolaroidImage, type TrialThemeId } from "@/lib/trial-polaroid-ai";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { createSupabaseAuthServerClient } from "@/lib/supabase-auth-server";
import { storeDerived } from "@/lib/memory-media-server";
import type { FreeStyle } from "@/lib/pet-free-trial";
import type { PolaroidComposition } from "@/lib/polaroid-composition";
import { isOwnerStoragePath, petFirstStoragePath, photoExtension } from "@/lib/pet-first-archive";
import type { PetCreateInput } from "@/lib/pet-first-archive";
import { freeTrialResultObjectKey } from "@/lib/free-trial-persistence-contract";
import { requestIp } from "@/lib/ai-generation-guard";
import { ensureClaimedPhotoLinks } from "@/lib/claimed-photo-links";
import {
  claimFreeTrialSession,
  fetchAuthorizedFreeTrialResult,
  listOwnedFreeTrialResults,
} from "@/lib/free-trial-account";

export const FREE_TRIAL_GUEST_COOKIE = "soul_trace_trial";
const BUCKET = "free-trial-results";
type AuthenticatedSupabaseClient = NonNullable<Awaited<ReturnType<typeof createSupabaseAuthServerClient>>>;

type Actor = { userId: string | null; guestHash: string | null };
type Plate = { bytes: ArrayBuffer; name: string; type: string };

function secret() {
  return process.env.AI_GENERATION_GUARD_SECRET?.trim() || process.env.SOUL_TRACE_SERVICE_TOKEN?.trim() || null;
}
export function freeTrialPersistenceEnabled(): boolean {
  return process.env.SOUL_TRACE_FREE_TRIAL_PERSISTENCE_ENABLED === "true"
    && process.env.SOUL_TRACE_FREE_TRIAL_SCHEMA_READY === "true";
}
function digest(value: string) {
  const key = secret();
  if (!key) return null;
  return createHmac("sha256", key).update(value).digest("hex");
}
function sign(id: string) {
  const key = secret();
  if (!key) return null;
  return createHmac("sha256", key).update("free-trial-cookie:" + id).digest("base64url");
}
function cookieValue(request: Request) {
  const header = request.headers.get("cookie") ?? "";
  return header.match(new RegExp("(?:^|;\\s*)" + FREE_TRIAL_GUEST_COOKIE + "=([^;]+)"))?.[1] ?? null;
}
export function freeTrialGuestHashFromCookie(value: string | undefined): string | null {
  if (!value || !secret()) return null;
  const [id, sig, extra] = value.split(".");
  if (extra || !id || !sig || !/^[A-Za-z0-9_-]{40,64}$/.test(id)) return null;
  const expected = sign(id);
  if (!expected || expected.length !== sig.length) return null;
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return null;
  return digest("free-trial-guest:" + id);
}
function guestCookie(request: Request): { hash: string; setCookie: string | null } | null {
  if (!secret()) return null;
  const current = cookieValue(request);
  const validHash = current ? freeTrialGuestHashFromCookie(current) : null;
  if (current && validHash) return { hash: validHash, setCookie: null };
  const id = randomBytes(32).toString("base64url");
  const signature = sign(id);
  const hash = digest("free-trial-guest:" + id);
  if (!signature || !hash) return null;
  const secure = process.env.NODE_ENV === "production" || new URL(request.url).protocol === "https:";
  return { hash, setCookie: FREE_TRIAL_GUEST_COOKIE + "=" + id + "." + signature + "; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax" + (secure ? "; Secure" : "") };
}
function applyCookie(response: Response, cookie: string | null): Response {
  if (!cookie) return response;
  const headers = new Headers(response.headers);
  headers.append("Set-Cookie", cookie);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
function json(payload: unknown, status: number, cookie: string | null) {
  return applyCookie(Response.json(payload, { status, headers: { "Cache-Control": "private, no-store" } }), cookie);
}
function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function rpcRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function hashBytes(bytes: ArrayBuffer) {
  return createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
}
function hashIp(request: Request) {
  return digest("ip:" + requestIp(request));
}
function resultKey(id: string) {
  const key = freeTrialResultObjectKey(id);
  if (!key) throw new Error("invalid free trial result id");
  return key;
}
async function fail(supabase: NonNullable<ReturnType<typeof createSupabaseServerClient>>, resultId: string) {
  const { error } = await supabase.rpc("fail_free_trial_generation", { p_result_id: resultId });
  if (error) console.error("[free-trial-persistence] failure release failed", { code: error.code });
}

export async function handleDurableFreeTrial(args: {
  request: Request;
  name: string;
  style: FreeStyle;
  theme: TrialThemeId;
  lifeStatus: "living" | "memorial";
  idempotencyKey: string;
  photo: File;
  plate: Plate;
  composition: PolaroidComposition;
}): Promise<Response> {
  const identity = guestCookie(args.request);
  if (!identity) return json({ error: "persistence_unavailable" }, 503, null);
  const supabase = createSupabaseServerClient();
  const setCookie = identity.setCookie;
  if (!supabase) return json({ error: "persistence_unavailable" }, 503, setCookie);
  const actor: Actor = { userId: null, guestHash: identity.hash };
  if (!process.env.OPENAI_API_KEY?.trim()) return json({ error: "generation_unavailable" }, 503, setCookie);
  const name = args.name.trim().replace(/\s+/g, " ");
  const { data: petData, error: petError } = await supabase.rpc("register_free_trial_pet", {
    p_guest_hash: actor.guestHash, p_owner_id: actor.userId, p_name: name, p_life_status: args.lifeStatus,
  });
  const petId = rpcRecord(petData).pet_id;
  if (petError || !uuid(petId)) {
    console.error("[free-trial-persistence] pet registration failed", { code: petError?.code });
    return json({ error: "persistence_unavailable" }, 503, setCookie);
  }
  const photoBytes = await args.photo.arrayBuffer();
  const extension = photoExtension(args.photo.type);
  if (!extension) return json({ error: "invalid" }, 400, setCookie);
  const originalObjectKey = `free-trial/original/${petId}.${extension}`;
  const { error: originalUploadError } = await supabase.storage.from(BUCKET).upload(originalObjectKey, Buffer.from(photoBytes), {
    contentType: args.photo.type, upsert: true, cacheControl: "31536000",
  });
  if (originalUploadError) {
    console.error("[free-trial-persistence] original photo upload failed", { code: originalUploadError.name });
    return json({ error: "persistence_unavailable" }, 503, setCookie);
  }
  const { data: photoAttached, error: photoAttachError } = await supabase.rpc("attach_free_trial_original_photo", {
    p_pet_id: petId, p_guest_hash: actor.guestHash, p_owner_id: actor.userId,
    p_object_key: originalObjectKey, p_content_type: args.photo.type,
  });
  if (photoAttachError || photoAttached !== true) {
    console.error("[free-trial-persistence] original photo metadata save failed", { code: photoAttachError?.code });
    return json({ error: "persistence_unavailable" }, 503, setCookie);
  }
  const requestHash = createHash("sha256")
    .update(args.style + "\n" + args.theme + "\n" + name + "\n" + hashBytes(photoBytes) + "\n" + JSON.stringify(args.composition))
    .digest("hex");
  const ipHash = hashIp(args.request);
  if (!ipHash) return json({ error: "persistence_unavailable" }, 503, setCookie);
  const { data: reserveData, error: reserveError } = await supabase.rpc("reserve_free_trial_generation", {
    p_pet_id: petId, p_guest_hash: actor.guestHash, p_owner_id: actor.userId, p_ip_hash: ipHash,
    p_key: args.idempotencyKey, p_hash: requestHash, p_style: args.style, p_theme: args.theme,
  });
  const reservation = rpcRecord(reserveData);
  if (reserveError) {
    console.error("[free-trial-persistence] reservation failed", { code: reserveError.code });
    return json({ error: "persistence_unavailable" }, 503, setCookie);
  }
  const decision = reservation.decision;
  const resultId = reservation.result_id;
  if (decision === "rate_limited") return json({ error: "rate_limited" }, 429, setCookie);
  if (decision === "exhausted") return json({ error: "exhausted" }, 409, setCookie);
  if (decision === "conflict") return json({ error: "idempotency_conflict" }, 409, setCookie);
  if (decision === "in_progress") return json({ error: "in_progress" }, 409, setCookie);
  if (decision === "forbidden" || decision === "invalid") return json({ error: "invalid" }, 400, setCookie);
  if (decision === "succeeded" && uuid(resultId)) {
    const { data: storedKey, error } = await supabase.rpc("authorize_free_trial_result", {
      p_result_id: resultId, p_guest_hash: actor.guestHash, p_owner_id: actor.userId,
    });
    const key = typeof storedKey === "string" ? storedKey : null;
    if (!error && key) {
      const { data, error: downloadError } = await supabase.storage.from(BUCKET).download(key);
      if (!downloadError && data) {
        const image = Buffer.from(await data.arrayBuffer()).toString("base64");
        return json({ petId, resultId, style: args.style, image, replayed: true }, 200, setCookie);
      }
    }
    return json({ error: "result_unavailable" }, 503, setCookie);
  }
  if (decision !== "reserved" || !uuid(resultId)) return json({ error: "persistence_unavailable" }, 503, setCookie);

  try {
    const generated = await generateTrialPolaroidImage({
      openai: new OpenAI({ apiKey: process.env.OPENAI_API_KEY?.trim() || "", maxRetries: 0 }),
      pet: { bytes: photoBytes, name: args.photo.name || "pet.jpg", type: args.photo.type },
      plate: args.plate, style: args.style, theme: args.theme, composition: args.composition,
    });
    if (!generated.imageBase64) throw new Error("free_trial_generation_empty");
    const objectKey = resultKey(resultId);
    const imageBytes = Buffer.from(generated.imageBase64, "base64");
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(objectKey, imageBytes, {
      contentType: "image/jpeg", upsert: true, cacheControl: "31536000",
    });
    if (uploadError) throw new Error("free_trial_storage_upload_failed");
    const { data: saved, error: saveError } = await supabase.rpc("complete_free_trial_generation", {
      p_result_id: resultId, p_pet_id: petId, p_guest_hash: actor.guestHash, p_owner_id: actor.userId,
      p_object_key: objectKey, p_style: args.style, p_theme: args.theme, p_aspect_ratio: args.composition.aspectRatio,
    });
    if (saveError || saved !== true) throw new Error("free_trial_persist_failed");
    return json({ petId, resultId, style: args.style, image: generated.imageBase64, replayed: false }, 200, setCookie);
  } catch (error) {
    await fail(supabase, resultId);
    console.error("[free-trial-persistence] generation or save failed", { type: error instanceof Error ? error.name : "error" });
    return json({ error: "failed" }, 500, setCookie);
  }
}

export type ClaimedFreeTrialPet = {
  petId: string;
  petName: string;
  lifeStatus: "living" | "memorial";
  originalPhotoObjectKey: string | null;
  originalPhotoContentType: string | null;
  registeredPetId: string | null;
  profilePhotoEntryId: string | null;
};

export async function getClaimedFreeTrialPet(ownerId: string, trialPetId?: string | null, claimedGuestHash?: string | null): Promise<ClaimedFreeTrialPet | null> {
  if (!freeTrialPersistenceEnabled() || !uuid(ownerId)) return null;
  const supabase = createSupabaseServerClient();
  if (!supabase) return null;
  let query = supabase.from("free_trial_pets")
    .select("pet_id, pet_name, life_status, original_photo_object_key, original_photo_content_type, registered_pet_id, profile_photo_entry_id")
    .eq("owner_user_id", ownerId)
    .is("guest_session_hash", null);
  if (trialPetId) {
    if (!uuid(trialPetId)) return null;
    query = query.eq("pet_id", trialPetId);
  }
  if (claimedGuestHash) {
    if (!/^[a-f0-9]{64}$/.test(claimedGuestHash)) return null;
    query = query.eq("claimed_guest_hash", claimedGuestHash);
  }
  const { data, error } = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) console.error("[free-trial-persistence] claimed pet lookup failed", { code: error.code });
  if (error || !data || !uuid(data.pet_id) || typeof data.pet_name !== "string"
    || (data.life_status !== "living" && data.life_status !== "memorial")) return null;
  return {
    petId: data.pet_id,
    petName: data.pet_name,
    lifeStatus: data.life_status,
    originalPhotoObjectKey: typeof data.original_photo_object_key === "string" ? data.original_photo_object_key : null,
    originalPhotoContentType: typeof data.original_photo_content_type === "string" ? data.original_photo_content_type : null,
    registeredPetId: typeof data.registered_pet_id === "string" ? data.registered_pet_id : null,
    profilePhotoEntryId: typeof data.profile_photo_entry_id === "string" ? data.profile_photo_entry_id : null,
  };
}

export async function getClaimedFreeTrialResultId(ownerId: string, trialPetId: string): Promise<string | null> {
  if (!freeTrialPersistenceEnabled() || !uuid(ownerId) || !uuid(trialPetId)) return null;
  const supabase = createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.from("free_trial_results")
    .select("result_id")
    .eq("owner_user_id", ownerId)
    .eq("pet_id", trialPetId)
    .is("guest_session_hash", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return !error && uuid(data?.result_id) ? data.result_id : null;
}

export async function getClaimedFreeTrialOriginalPhoto(ownerId: string, trialPetId: string): Promise<Blob | null> {
  const pet = await getClaimedFreeTrialPet(ownerId, trialPetId);
  if (!pet?.originalPhotoObjectKey || !pet.originalPhotoContentType) return null;
  const supabase = createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.storage.from(BUCKET).download(pet.originalPhotoObjectKey);
  return error || !data ? null : data;
}

export function freeTrialGuestHash(cookie: string | undefined): string | null {
  return freeTrialGuestHashFromCookie(cookie);
}

export async function registerPetFromClaimedFreeTrial(ownerId: string, trialPetId: string, input: PetCreateInput) {
  if (!freeTrialPersistenceEnabled() || !uuid(ownerId) || !uuid(trialPetId)) return { ok: false as const };
  const supabase = createSupabaseServerClient();
  if (!supabase) return { ok: false as const };
  const args = {
    p_trial_pet_id: trialPetId,
    p_owner_id: ownerId,
    p_pet_name: input.petName,
    p_life_status: input.lifeStatus,
    p_species: input.species,
    p_birthday: input.birthday,
    p_adopted_on: input.adoptedOn,
    p_traits: input.traits,
    p_walking_habits: input.walkingHabits,
  };
  let result = await supabase.rpc("register_pet_from_free_trial", args);
  // Keep guest registration working during rollout when the additive overload
  // has not been applied yet. If a walking note was entered, fail safely rather
  // than report success while dropping it.
  if (result.error?.code === "PGRST202" && !input.walkingHabits) {
    const legacyArgs = {
      p_trial_pet_id: trialPetId,
      p_owner_id: ownerId,
      p_pet_name: input.petName,
      p_life_status: input.lifeStatus,
      p_species: input.species,
      p_birthday: input.birthday,
      p_adopted_on: input.adoptedOn,
      p_traits: input.traits,
    };
    result = await supabase.rpc("register_pet_from_free_trial", legacyArgs);
  }
  const { data, error } = result;
  const record = rpcRecord(data);
  if (error || !uuid(record.pet_id)) {
    console.error("[free-trial-persistence] profile promotion failed", { code: error?.code });
    return { ok: false as const };
  }
  return { ok: true as const, petId: record.pet_id, alreadyRegistered: record.already_registered === true };
}

export async function attachClaimedTrialPhotoToPet(
  ownerId: string,
  trialPetId: string,
  petId: string,
  archiveClient: AuthenticatedSupabaseClient,
): Promise<boolean> {
  const { data: authData, error: authError } = await archiveClient.auth.getUser();
  if (authError || authData.user?.id !== ownerId) {
    console.error("[free-trial-persistence] claimed photo transfer authorization failed", { code: authError?.code ?? "owner_mismatch" });
    return false;
  }

  const pet = await getClaimedFreeTrialPet(ownerId, trialPetId);
  if (!pet || pet.registeredPetId !== petId || !pet.originalPhotoObjectKey || !pet.originalPhotoContentType || !pet.profilePhotoEntryId) {
    console.error("[free-trial-persistence] claimed photo transfer prerequisites failed", { stage: "claimed_pet" });
    return false;
  }

  const { data: ownedPet, error: petError } = await archiveClient.from("soul_trace_pets")
    .select("pet_id")
    .eq("pet_id", petId)
    .eq("owner_user_id", ownerId)
    .maybeSingle();
  if (petError || !ownedPet) {
    console.error("[free-trial-persistence] claimed photo destination pet lookup failed", { code: petError?.code ?? "not_found" });
    return false;
  }

  const storageClient = createSupabaseServerClient();
  if (!storageClient) {
    console.error("[free-trial-persistence] claimed photo source client unavailable", { stage: "source_storage" });
    return false;
  }
  const { data: original, error: downloadError } = await storageClient.storage.from(BUCKET).download(pet.originalPhotoObjectKey);
  if (downloadError || !original) {
    console.error("[free-trial-persistence] claimed photo source download failed", { code: downloadError?.name ?? "empty_object" });
    return false;
  }

  const extension = photoExtension(pet.originalPhotoContentType);
  if (!extension) {
    console.error("[free-trial-persistence] claimed photo type is unsupported", { stage: "photo_type" });
    return false;
  }
  const path = petFirstStoragePath({ userId: ownerId, petId, entryId: pet.profilePhotoEntryId, assetId: pet.profilePhotoEntryId, extension });
  if (!isOwnerStoragePath(path, ownerId)) {
    console.error("[free-trial-persistence] claimed photo destination path rejected", { stage: "storage_path" });
    return false;
  }

  const archiveBucket = archiveClient.storage.from("life-archive-photos");
  const slash = path.lastIndexOf("/");
  const directory = path.slice(0, slash);
  const fileName = path.slice(slash + 1);
  const { data: existingObjects, error: listError } = await archiveBucket.list(directory, { search: fileName, limit: 10 });
  if (listError) {
    console.error("[free-trial-persistence] claimed photo destination lookup failed", { code: listError.name });
    return false;
  }
  const objectExists = existingObjects?.some((object) => object.name === fileName) ?? false;
  if (!objectExists) {
    const { error: uploadError } = await archiveBucket.upload(path, original, {
      contentType: pet.originalPhotoContentType,
      upsert: false,
    });
    if (uploadError) {
      // A concurrent retry may have written the same reserved path after our list.
      const { data: retriedObjects, error: retryListError } = await archiveBucket.list(directory, { search: fileName, limit: 10 });
      if (retryListError || !retriedObjects?.some((object) => object.name === fileName)) {
        console.error("[free-trial-persistence] claimed photo destination upload failed", { code: uploadError.name });
        if (retryListError) console.error("[free-trial-persistence] claimed photo upload retry lookup failed", { code: retryListError.name });
        return false;
      }
    }
  }

  const links = await ensureClaimedPhotoLinks({
    upsertEntry: async () => {
      const { error } = await archiveClient.from("pet_timeline_entries").upsert({
        entry_id: pet.profilePhotoEntryId,
        owner_user_id: ownerId,
        pet_id: petId,
        kind: "photo",
        title: null,
        story: null,
        visibility: "private",
        origin: "pet_first_archive",
      }, { onConflict: "entry_id", ignoreDuplicates: true });
      return error ? { ok: false as const, code: error.code } : { ok: true as const };
    },
    verifyEntry: async () => {
      const { data, error } = await archiveClient.from("pet_timeline_entries")
        .select("entry_id")
        .eq("entry_id", pet.profilePhotoEntryId)
        .eq("owner_user_id", ownerId)
        .eq("pet_id", petId)
        .maybeSingle();
      if (error) return { ok: false as const, code: error.code };
      return data ? { ok: true as const } : { ok: false as const, code: "not_found" };
    },
    upsertAsset: async () => {
      const { data, error } = await archiveClient.from("pet_timeline_assets").upsert({
        asset_id: pet.profilePhotoEntryId,
        entry_id: pet.profilePhotoEntryId,
        owner_user_id: ownerId,
        pet_id: petId,
        storage_bucket: "life-archive-photos",
        storage_path: path,
        content_type: pet.originalPhotoContentType,
        byte_size: original.size,
        asset_order: 0,
      }, { onConflict: "entry_id,asset_order" }).select("asset_id").single();
      if (error) return { ok: false as const, code: error.code };
      return data ? { ok: true as const } : { ok: false as const, code: "missing_row" };
    },
  });
  if (!links.ok) {
    console.error("[free-trial-persistence] claimed photo archive write failed", { stage: links.stage, code: links.code });
    return false;
  }

  const source = Buffer.from(await original.arrayBuffer());
  const ref = { bucket: "life-archive-photos", path } as const;
  after(async () => {
    for (const kind of ["thumb", "display"] as const) {
      if (!await storeDerived(archiveClient, ref, kind, source)) {
        console.error("[free-trial-persistence] claimed photo derivative generation failed", { kind });
      }
    }
  });
  return true;
}

export async function claimDurableFreeTrial(cookie: string | undefined, userId: string): Promise<boolean> {
  const guestHash = freeTrialGuestHashFromCookie(cookie);
  if (!freeTrialPersistenceEnabled() || !guestHash) return false;
  const supabase = createSupabaseServerClient();
  if (!supabase) return false;
  return claimFreeTrialSession(guestHash, userId, async (verifiedGuestHash, verifiedOwnerId) => {
    const { data, error } = await supabase.rpc("claim_free_trial_guest", {
      p_guest_hash: verifiedGuestHash, p_owner_id: verifiedOwnerId,
    });
    if (error) console.error("[free-trial-persistence] guest claim failed", { code: error.code });
    return data === true;
  });
}

export async function listDurableFreeTrialResults(ownerId: string) {
  if (!freeTrialPersistenceEnabled()) return { status: "disabled" as const, results: [] };
  const supabase = createSupabaseServerClient();
  if (!supabase) return { status: "unavailable" as const, results: [] };
  return listOwnedFreeTrialResults(ownerId, async (verifiedOwnerId) => {
    const { data, error } = await supabase
      .from("free_trial_results")
      .select("result_id, pet_id, owner_user_id, style, theme, created_at")
      .eq("owner_user_id", verifiedOwnerId)
      .order("created_at", { ascending: false });
    if (error) console.error("[free-trial-persistence] result listing failed", { code: error.code });
    return { rows: data, error: !!error };
  });
}

export async function getDurableFreeTrialResult(args: {
  resultId: string;
  guestCookie?: string;
  userId: string | null;
}): Promise<Blob | null> {
  if (!freeTrialPersistenceEnabled()) return null;
  const supabase = createSupabaseServerClient();
  if (!supabase) return null;
  const guestHash = freeTrialGuestHashFromCookie(args.guestCookie);
  return fetchAuthorizedFreeTrialResult(
    { resultId: args.resultId, guestHash, ownerId: args.userId },
    async ({ resultId, guestHash: verifiedGuestHash, ownerId }) => {
      const { data, error } = await supabase.rpc("authorize_free_trial_result", {
        p_result_id: resultId, p_guest_hash: verifiedGuestHash, p_owner_id: ownerId,
      });
      if (error) console.error("[free-trial-persistence] result authorization failed", { code: error.code });
      return !error && typeof data === "string" ? data : null;
    },
    async (key) => {
      const { data, error } = await supabase.storage.from(BUCKET).download(key);
      return error ? null : data;
    },
  );
}
