import { parseActivityUpload } from "@/lib/collar-activity";
import { collarRpcFailure, ingestArguments, mapIngestResult } from "@/lib/collar-server";
import { requirePetAccess } from "@/lib/pet-family-server";
import { privateJson } from "@/lib/pet-first-archive-server";

/**
 * Upload records read from the pet's paired collar (owner or family). The
 * database validates every record again, ignores ones it already has, links
 * them to the pet's walks and returns how far the collar may delete
 * (ackThroughSeq). Simulated collars are refused.
 */
export async function POST(request: Request, { params }: { params: Promise<{ petId: string }> }) {
  const { petId } = await params;
  const access = await requirePetAccess(petId);
  if (!access.ok) return access.response;
  const parsed = parseActivityUpload(await request.json().catch(() => null));
  if (!parsed.ok) return privateJson({ error: parsed.error }, parsed.error === "too_many_records" ? 413 : 400);
  const { data, error } = await access.supabase.rpc("ingest_collar_activity", ingestArguments(access.pet.pet_id, parsed.upload));
  if (error) return collarRpcFailure(error);
  const result = mapIngestResult(data);
  if (!result) return privateJson({ error: "collar_failed" }, 500);
  return privateJson({ result }, 200);
}
