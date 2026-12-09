export type CollarFace = "video" | "steps" | "ring" | "minimal" | "photo";
export type OverlayMetric = "name" | "steps" | "elapsed" | "distance" | "battery" | "heart" | "none";
export type WakePolicy = "tap" | "raise" | "always";
export type TransferState = "draft" | "queued" | "transferring" | "awaiting_ack" | "applied" | "failed" | "canceled";
export type DeviceLink = "unpaired" | "connected" | "reconnecting" | "error";

export type CollarConfig = {
  deviceId: string | null;
  petId: string | null;
  face: CollarFace;
  top: OverlayMetric;
  bottom: OverlayMetric;
  brightness: number;
  wake: WakePolicy;
  assetId: string | null;
  version: number;
};

export const COLLAR_FACES: CollarFace[] = ["video", "steps", "ring", "minimal", "photo"];
export const OVERLAY_METRICS: OverlayMetric[] = ["name", "steps", "elapsed", "distance", "battery", "heart", "none"];
export const WAKE_POLICIES: WakePolicy[] = ["tap", "raise", "always"];

export const DEFAULT_COLLAR_CONFIG: CollarConfig = {
  deviceId: null,
  petId: null,
  face: "video",
  top: "name",
  bottom: "steps",
  brightness: 70,
  wake: "tap",
  assetId: null,
  version: 1,
};

export type CollarEdit =
  | { type: "face"; value: CollarFace }
  | { type: "archive_photo"; assetId: string }
  | { type: "local_photo" }
  | { type: "top" | "bottom"; value: OverlayMetric }
  | { type: "brightness"; value: number }
  | { type: "wake"; value: WakePolicy };

export function editCollarConfig(config: CollarConfig, edit: CollarEdit): CollarConfig {
  switch (edit.type) {
    case "face":
      if (!COLLAR_FACES.includes(edit.value)) return config;
      return { ...config, face: edit.value, version: config.version + 1 };
    case "archive_photo":
      if (!edit.assetId) return config;
      return { ...config, face: "photo", assetId: edit.assetId, version: config.version + 1 };
    case "local_photo":
      return { ...config, face: "photo", assetId: null, version: config.version + 1 };
    case "top":
    case "bottom":
      if (!OVERLAY_METRICS.includes(edit.value)) return config;
      return { ...config, [edit.type]: edit.value, version: config.version + 1 };
    case "brightness": {
      if (!Number.isFinite(edit.value)) return config;
      const value = Math.min(100, Math.max(10, Math.round(edit.value / 5) * 5));
      return { ...config, brightness: value, version: config.version + 1 };
    }
    case "wake":
      if (!WAKE_POLICIES.includes(edit.value)) return config;
      return { ...config, wake: edit.value, version: config.version + 1 };
  }
}

export type TransferEvent = "enqueue" | "start" | "chunks_done" | "device_ack" | "error" | "cancel" | "edit";

const TRANSITIONS: Record<TransferState, Partial<Record<TransferEvent, TransferState>>> = {
  draft: { enqueue: "queued" },
  queued: { start: "transferring", cancel: "canceled", edit: "draft" },
  transferring: { chunks_done: "awaiting_ack", error: "failed", cancel: "canceled" },
  awaiting_ack: { device_ack: "applied", error: "failed", cancel: "canceled" },
  applied: { edit: "draft" },
  failed: { enqueue: "queued", edit: "draft" },
  canceled: { enqueue: "queued", edit: "draft" },
};

/** "applied" is reachable only through a firmware ACK while awaiting it. */
export function nextTransferState(state: TransferState, event: TransferEvent): TransferState {
  return TRANSITIONS[state][event] ?? state;
}

export function canSendToDevice(link: DeviceLink, config: CollarConfig): boolean {
  return link === "connected" && config.deviceId !== null && config.face !== "photo";
}

export function restoreCollarConfig(raw: string | null, petId: string | null): CollarConfig | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const face = COLLAR_FACES.includes(parsed.face as CollarFace) ? parsed.face as CollarFace : null;
    const top = OVERLAY_METRICS.includes(parsed.top as OverlayMetric) ? parsed.top as OverlayMetric : null;
    const bottom = OVERLAY_METRICS.includes(parsed.bottom as OverlayMetric) ? parsed.bottom as OverlayMetric : null;
    const wake = WAKE_POLICIES.includes(parsed.wake as WakePolicy) ? parsed.wake as WakePolicy : null;
    if (!face || !top || !bottom || !wake) return null;
    const brightnessRaw = Number(parsed.brightness);
    if (!Number.isFinite(brightnessRaw)) return null;
    const brightness = Math.min(100, Math.max(10, Math.round(brightnessRaw / 5) * 5));
    const version = Number.isInteger(parsed.version) && (parsed.version as number) > 0 ? parsed.version as number : 1;
    return {
      deviceId: typeof parsed.deviceId === "string" ? parsed.deviceId : null,
      petId: petId ?? (typeof parsed.petId === "string" ? parsed.petId : null),
      face,
      top,
      bottom,
      brightness,
      wake,
      assetId: typeof parsed.assetId === "string" ? parsed.assetId : null,
      version,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Storage kept apart per account and pet                              */
/* ------------------------------------------------------------------ */

const COLLAR_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** One record for every pet in the tab; read once to be dropped, never restored. */
export const LEGACY_COLLAR_CONFIG_KEY = "soultrace.collar.config.v1";
/** Per pet, but shared by every account in the tab; never restored. */
export const LEGACY_COLLAR_PHOTO_KEY_PREFIX = "soultrace.collar.photo.v1:";
const COLLAR_CONFIG_KEY_PREFIX = "soultrace.collar.config.v2:";
const COLLAR_PHOTO_KEY_PREFIX = "soultrace.collar.photo.v2:";
const COLLAR_ARCHIVE_PHOTO_KEY_PREFIX = "soultrace.collar.archive-photo.v1:";

/** The account part of a key: the signed-in account, or "guest" when signed out. */
export function collarStorageScope(ownerUserId: string | null | undefined): string | null {
  if (ownerUserId == null || ownerUserId === "") return "guest";
  return COLLAR_ID_PATTERN.test(ownerUserId) ? ownerUserId.toLowerCase() : null;
}

function scopedKey(prefix: string, ownerUserId: string | null | undefined, petId: string | null | undefined): string | null {
  const scope = collarStorageScope(ownerUserId);
  if (!scope || !petId || !COLLAR_ID_PATTERN.test(petId)) return null;
  return `${prefix}${scope}:${petId.toLowerCase()}`;
}

/** Session key for one account's Collar settings for one pet. Null without a valid pet. */
export function collarConfigStorageKey(ownerUserId: string | null | undefined, petId: string | null | undefined): string | null {
  return scopedKey(COLLAR_CONFIG_KEY_PREFIX, ownerUserId, petId);
}

/** Session key for one account's phone-uploaded Collar photo for one pet. */
export function collarPhotoStorageKey(ownerUserId: string | null | undefined, petId: string | null | undefined): string | null {
  return scopedKey(COLLAR_PHOTO_KEY_PREFIX, ownerUserId, petId);
}

/** Session key for the owner-checked archive photo selected for one pet's Collar. */
export function collarArchivePhotoStorageKey(ownerUserId: string | null | undefined, petId: string | null | undefined): string | null {
  return scopedKey(COLLAR_ARCHIVE_PHOTO_KEY_PREFIX, ownerUserId, petId);
}

/**
 * Session keys to remove on sign-out or when old records are dropped: every Collar
 * setting, phone photo, and archive photo selection key. The lost-pet contact
 * (localStorage, already per account and pet) is not included.
 */
export function collarSessionKeysToClear(keys: Iterable<string>): string[] {
  const result: string[] = [];
  for (const key of keys) {
    if (
      key === LEGACY_COLLAR_CONFIG_KEY ||
      key.startsWith(LEGACY_COLLAR_PHOTO_KEY_PREFIX) ||
      key.startsWith(COLLAR_CONFIG_KEY_PREFIX) ||
      key.startsWith(COLLAR_PHOTO_KEY_PREFIX) ||
      key.startsWith(COLLAR_ARCHIVE_PHOTO_KEY_PREFIX)
    ) {
      result.push(key);
    }
  }
  return result;
}

/**
 * Restores settings saved for exactly this pet. A record saved for another pet, or
 * without a pet, is refused (null) instead of being given this pet's id.
 */
export function restoreCollarConfigForPet(raw: string | null, petId: string | null | undefined): CollarConfig | null {
  if (!petId) return null;
  const restored = restoreCollarConfig(raw, null);
  if (!restored?.petId || restored.petId.toLowerCase() !== petId.toLowerCase()) return null;
  return restored;
}

export type CollarRoutePet = { petId: string; lifeStatus: string | null | undefined };

export type CollarPetDecision =
  | { kind: "pet"; petId: string }
  | { kind: "living_only"; petId: string }
  | { kind: "not_found" }
  | { kind: "choose" };

/**
 * Which pet a Collar screen opens. A pet named in the address is never swapped for
 * another pet: a memorial or unset pet gets the "living pets only" screen, and an
 * unknown pet gets "not found". With no pet named, the remembered pet (when this
 * account can open it) is judged the same way; otherwise only a single living pet
 * is opened, and several living pets ask the user to choose.
 */
export function pickCollarPet(
  pets: readonly CollarRoutePet[],
  requestedPetId: string | null | undefined,
  rememberedPetId?: string | null,
): CollarPetDecision {
  const find = (id: string | null | undefined) =>
    id ? pets.find((pet) => pet.petId.toLowerCase() === id.toLowerCase()) : undefined;
  const judge = (pet: CollarRoutePet): CollarPetDecision =>
    pet.lifeStatus === "living" ? { kind: "pet", petId: pet.petId } : { kind: "living_only", petId: pet.petId };

  if (requestedPetId) {
    const requested = find(requestedPetId);
    return requested ? judge(requested) : { kind: "not_found" };
  }
  // The pet the user was last on stays the pet, even when it cannot use a Collar.
  const remembered = find(rememberedPetId);
  if (remembered) return judge(remembered);
  const living = pets.filter((pet) => pet.lifeStatus === "living");
  if (living.length === 1) return { kind: "pet", petId: living[0].petId };
  return { kind: "choose" };
}

type Labels = {
  faces: Record<CollarFace, string>;
  metrics: Record<OverlayMetric, string>;
  wake: Record<WakePolicy, string>;
  transfer: Record<TransferState, string>;
  link: Record<DeviceLink, string>;
};

const KO_LABELS: Labels = {
  faces: { video: "영상형", steps: "걸음수형", ring: "산책 링형", minimal: "미니멀형", photo: "사진형" },
  metrics: { name: "우리 아이 이름", steps: "걸음수", elapsed: "산책 시간", distance: "이동 거리", battery: "배터리", heart: "산책 하트", none: "표시 안 함" },
  wake: { tap: "화면 터치", raise: "움직임 감지 (검증 예정)", always: "항상 켜짐 · 배터리 소모 큼" },
  transfer: { draft: "전송 전", queued: "보낼 준비 완료", transferring: "보내는 중", awaiting_ack: "기기 확인 기다리는 중", applied: "기기에 적용됨", failed: "보내지 못했어요", canceled: "취소했어요" },
  link: { unpaired: "미연결", connected: "연결됨", reconnecting: "다시 연결하는 중", error: "통신 오류" },
};

const EN_LABELS: Labels = {
  faces: { video: "Motion", steps: "Steps", ring: "Walk ring", minimal: "Minimal", photo: "Photo" },
  metrics: { name: "Pet name", steps: "Steps", elapsed: "Walk time", distance: "Distance", battery: "Battery", heart: "Walk heart", none: "Hidden" },
  wake: { tap: "Tap screen", raise: "Motion wake (to be verified)", always: "Always on · high battery use" },
  transfer: { draft: "Not sent", queued: "Ready to send", transferring: "Sending", awaiting_ack: "Waiting for device", applied: "Applied on device", failed: "Could not send", canceled: "Canceled" },
  link: { unpaired: "Not connected", connected: "Connected", reconnecting: "Reconnecting", error: "Connection error" },
};

export function collarLabels(lang: "ko" | "en"): Labels {
  return lang === "en" ? EN_LABELS : KO_LABELS;
}
