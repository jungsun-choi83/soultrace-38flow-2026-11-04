import { isHardwareId, isSimulatedDeviceId } from "@/lib/collar-protocol";
import { collarRpcFailure, loadCollarDevice, mapCollarDevice } from "@/lib/collar-server";
import { requirePetAccess } from "@/lib/pet-family-server";
import { privateJson, requireOwnedPet } from "@/lib/pet-first-archive-server";

type Params = { params: Promise<{ petId: string }> };

/**
 * The collar paired with this pet and how far it has synced. Owner and family
 * (a family member's phone may be the one connected during a walk).
 */
export async function GET(_request: Request, { params }: Params) {
  const { petId } = await params;
  const access = await requirePetAccess(petId);
  if (!access.ok) return access.response;
  const result = await loadCollarDevice(access.supabase, access.pet.pet_id);
  if (result.status === "not_ready") return privateJson({ error: "collar_unavailable" }, 503);
  if (result.status === "unavailable") return privateJson({ error: "unavailable" }, 503);
  return privateJson({ device: result.device }, 200);
}

/** Pair the connected collar with this pet. Owner only; living pets only (checked again in the database). */
export async function POST(request: Request, { params }: Params) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  if (access.pet.life_status !== "living") return privateJson({ error: "not_living" }, 403);
  const body = (await request.json().catch(() => null)) as { deviceId?: unknown; firmware?: unknown; protocolVersion?: unknown } | null;
  if (isSimulatedDeviceId(body?.deviceId)) return privateJson({ error: "simulated_device" }, 400);
  if (!isHardwareId(body?.deviceId)) return privateJson({ error: "invalid_device" }, 400);
  const { data, error } = await access.supabase.rpc("pair_collar_device", {
    p_pet_id: petId,
    p_device_id: body.deviceId,
    p_firmware: typeof body.firmware === "string" ? body.firmware : null,
    p_protocol_version: Number.isInteger(body.protocolVersion) ? body.protocolVersion : null,
  });
  if (error) return collarRpcFailure(error);
  const device = mapCollarDevice(data);
  if (!device) return privateJson({ error: "collar_failed" }, 500);
  return privateJson({ device, alreadyPaired: (data as { already_paired?: unknown }).already_paired === true }, 200);
}

/** Unpair this pet's collar. Owner only. Stored records and walk results stay. */
export async function DELETE(_request: Request, { params }: Params) {
  const { petId } = await params;
  const access = await requireOwnedPet(petId);
  if (!access.ok) return access.response;
  const { data, error } = await access.supabase.rpc("unpair_collar_device", { p_pet_id: petId });
  if (error) return collarRpcFailure(error);
  return privateJson({ unpaired: data === true }, 200);
}
