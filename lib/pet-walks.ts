import { walkPersonFor, type PetPerson, type WalkPerson } from "./pet-family.ts";

// Pure walk rules and copy, shared by the walk routes, pages and tests.
// Times are always the database's (server) timestamps; the browser only uses
// its own clock to tick the elapsed time of a walk that is already running.

export type WalkSyncStatus = "pending" | "partial" | "synced" | "unavailable";

/** Collar results for one walk, in seconds, from stored collar records only. */
export type WalkActivityResult = {
  walkingSeconds: number;
  strollerSeconds: number;
  stillSeconds: number;
  unknownSeconds: number;
  recordCount: number;
};

export type PetWalk = {
  walkId: string;
  petId: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  startedByUserId: string | null;
  endedByUserId: string | null;
  source: "manual" | "collar";
  activitySyncStatus: WalkSyncStatus;
  /** Who started the walk, resolved on the server. Account ids are not sent. */
  startedBy?: WalkPerson;
  /** Collar results; absent until real collar records for this walk are stored. */
  activity?: WalkActivityResult | null;
};

export type PetWalkState = {
  active: PetWalk | null;
  history: PetWalk[];
  /** Server clock when the state was read, to correct the browser clock. */
  serverNow: string;
};

export const WALK_HISTORY_LIMIT = 30;

/**
 * Names who started a walk for the viewer ("you", the owner, a family member's
 * chosen name, or a former member) and drops the account ids before the walk
 * leaves the server.
 */
export function nameWalk(walk: PetWalk, viewerUserId: string, people: readonly PetPerson[]): PetWalk {
  return {
    ...walk,
    startedBy: walkPersonFor(walk.startedByUserId, viewerUserId, people),
    startedByUserId: null,
    endedByUserId: null,
  };
}

export function nameWalks(state: PetWalkState, viewerUserId: string, people: readonly PetPerson[]): PetWalkState {
  return {
    ...state,
    active: state.active ? nameWalk(state.active, viewerUserId, people) : null,
    history: state.history.map((walk) => nameWalk(walk, viewerUserId, people)),
  };
}

/** Postgres / PostgREST codes meaning the walk migration is not applied yet. */
export function isWalkStoreMissing(code: string | null | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883";
}

export function mapWalkRow(row: unknown): PetWalk | null {
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  const walkId = typeof value.walk_id === "string" ? value.walk_id : null;
  const petId = typeof value.pet_id === "string" ? value.pet_id : null;
  const startedAt = typeof value.started_at === "string" ? value.started_at : null;
  if (!walkId || !petId || !startedAt) return null;
  const endedAt = typeof value.ended_at === "string" ? value.ended_at : null;
  const duration = typeof value.duration_seconds === "number" && Number.isFinite(value.duration_seconds)
    ? Math.max(0, Math.floor(value.duration_seconds))
    : null;
  const sync = value.activity_sync_status;
  return {
    walkId,
    petId,
    startedAt,
    endedAt,
    durationSeconds: endedAt ? duration ?? secondsBetween(startedAt, endedAt) : null,
    startedByUserId: typeof value.started_by_user_id === "string" ? value.started_by_user_id : null,
    endedByUserId: typeof value.ended_by_user_id === "string" ? value.ended_by_user_id : null,
    source: value.source === "collar" ? "collar" : "manual",
    activitySyncStatus: sync === "synced" || sync === "partial" || sync === "unavailable" ? sync : "pending",
  };
}

function seconds(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** A pet_walk_activity row with collar totals, or null when it has no records. */
export function mapWalkActivityRow(row: unknown): { walkId: string; activity: WalkActivityResult } | null {
  if (!row || typeof row !== "object") return null;
  const value = row as Record<string, unknown>;
  if (typeof value.walk_id !== "string") return null;
  const activity = {
    walkingSeconds: seconds(value.walking_seconds),
    strollerSeconds: seconds(value.stroller_seconds),
    stillSeconds: seconds(value.still_seconds),
    unknownSeconds: seconds(value.unknown_seconds),
    recordCount: seconds(value.record_count),
  };
  return activity.recordCount > 0 ? { walkId: value.walk_id, activity } : null;
}

/** Attach collar results; a walk without stored records gets none (nothing is invented). */
export function withWalkActivity(walk: PetWalk, activity: ReadonlyMap<string, WalkActivityResult>): PetWalk {
  const result = activity.get(walk.walkId);
  return result && walk.activitySyncStatus !== "pending" ? { ...walk, activity: result } : { ...walk, activity: null };
}

export function secondsBetween(from: string, to: string): number {
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.floor((end - start) / 1000));
}

/** Milliseconds to add to the browser clock to get the server clock. */
export function clockOffsetMs(serverNow: string, clientNowMs: number): number {
  const server = Date.parse(serverNow);
  return Number.isFinite(server) ? server - clientNowMs : 0;
}

/** Seconds a running walk has lasted, measured on the server clock. */
export function elapsedWalkSeconds(startedAt: string, clientNowMs: number, offsetMs: number): number {
  const start = Date.parse(startedAt);
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((clientNowMs + offsetMs - start) / 1000));
}

export function formatWalkDuration(totalSeconds: number, lang: "ko" | "en"): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (lang === "en") {
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
  }
  if (h) return `${h}시간 ${m}분`;
  if (m) return `${m}분 ${s}초`;
  return `${s}초`;
}

/** Running clock, e.g. 0:04:09. */
export function formatWalkClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function walkErrorFromDatabase(message: string | null | undefined, code: string | null | undefined) {
  if (isWalkStoreMissing(code)) return { status: 503, error: "walks_unavailable" } as const;
  const text = message ?? "";
  if (text.includes("authentication_required")) return { status: 401, error: "authentication_required" } as const;
  if (text.includes("pet_not_living")) return { status: 403, error: "not_living" } as const;
  if (text.includes("pet_not_found") || text.includes("walk_not_found")) return { status: 404, error: "not_found" } as const;
  return { status: 500, error: "walk_failed" } as const;
}

export function walkPagePath(petId: string | null, page: "history" | "start" = "history"): string {
  const base = page === "start" ? "/walks/new" : "/walks";
  return petId ? `${base}?pet=${encodeURIComponent(petId)}` : base;
}

export const WALK_COPY = {
  ko: {
    historyTitle: "산책 기록",
    startTitle: "산책",
    intro: "산책 시작과 끝을 눌러 시간을 남겨요. 위치와 걸음 수는 기록하지 않아요.",
    start: "산책 시작",
    end: "산책 끝내기",
    starting: "시작하는 중…",
    ending: "끝내는 중…",
    activeTitle: "산책 중",
    activeSince: "시작",
    startedBy: "시작한 사람",
    you: "나",
    owner: "보호자",
    familyMember: "함께하는 가족",
    formerMember: "이전 가족",
    history: "산책 기록",
    historyEmpty: "아직 산책 기록이 없어요.",
    openWalk: "산책 화면",
    openHistory: "산책 기록 보기",
    collarHome: "목걸이 홈",
    duration: "산책 시간",
    pending: "목걸이 활동 데이터 동기화 대기 중",
    pendingNote: "목걸이 측정값이 도착하기 전에는 걸음 수와 거리를 만들어 보여주지 않아요.",
    partial: "목걸이 활동 데이터 일부만 동기화됨",
    partialNote: "목걸이와 다시 연결하면 나머지 기록을 이어서 받아요.",
    synced: "목걸이 활동 데이터 동기화됨",
    actualWalking: "실제 걷기",
    strollerMovement: "유모차 이동",
    totalOuting: "전체 외출",
    otherActivity: "멈춤·분류 안 됨",
    classificationNote: "걷기와 유모차 구분은 목걸이 센서가 실제 측정으로 검증되기 전이라 참고용이에요.",
    unavailable: "목걸이 활동 데이터 없음",
    alreadyActive: "이미 진행 중인 산책을 이어서 보여드려요.",
    failed: "잠시 후 다시 시도해 주세요.",
    notReady: "산책 기록을 아직 저장할 수 없어요. 준비가 끝나면 사용할 수 있어요.",
    livingOnly: "산책은 함께 있는 아이에게만 기록할 수 있어요.",
    signIn: "로그인하고 산책 기록하기",
    noPet: "산책을 기록할 아이를 먼저 등록해 주세요.",
    addPet: "아이 등록하기",
  },
  en: {
    historyTitle: "Walk history",
    startTitle: "Walk",
    intro: "Tap start and end to keep the time of each walk. Location and steps are not recorded.",
    start: "Start walk",
    end: "End walk",
    starting: "Starting…",
    ending: "Ending…",
    activeTitle: "Walking now",
    activeSince: "Started",
    startedBy: "Started by",
    you: "You",
    owner: "Owner",
    familyMember: "A family member",
    formerMember: "Former family member",
    history: "Walk history",
    historyEmpty: "No walks yet.",
    openWalk: "Walk screen",
    openHistory: "See walk history",
    collarHome: "Collar home",
    duration: "Duration",
    pending: "Waiting for collar activity data",
    pendingNote: "Until collar measurements arrive, no steps or distance are shown or invented.",
    partial: "Collar activity data partly synced",
    partialNote: "Connect the collar again to receive the rest of the records.",
    synced: "Collar activity data synced",
    actualWalking: "Actual walking",
    strollerMovement: "Stroller movement",
    totalOuting: "Total outing",
    otherActivity: "Resting or unclassified",
    classificationNote: "Walking and stroller times are provisional until the collar sensor is validated against real measurements.",
    unavailable: "No collar activity data",
    alreadyActive: "A walk was already in progress, so it continues here.",
    failed: "Please try again in a moment.",
    notReady: "Walks can't be saved yet. They will work once setup is finished.",
    livingOnly: "Walks can be recorded only for a pet still with you.",
    signIn: "Sign in to record walks",
    noPet: "Add your pet first to record walks.",
    addPet: "Add a pet",
  },
} as const;

export type WalkCopy = (typeof WALK_COPY)["ko"] | (typeof WALK_COPY)["en"];
