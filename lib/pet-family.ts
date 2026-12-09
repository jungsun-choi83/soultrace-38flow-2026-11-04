// Family sharing rules and copy, shared by routes, pages and tests.
// The database enforces the same rules (supabase/migration_family_sharing.sql);
// these helpers decide what the server and screens offer.

export type PetRole = "owner" | "family";

/** What a role may do with a pet. Anything not listed here is owner-only. */
export const FAMILY_PERMISSIONS = {
  viewProfile: true,
  viewMemories: true,
  viewWalks: true,
  recordWalks: true,
  editPet: false,
  uploadMemories: false,
  editMemories: false,
  deleteMemories: false,
  letters: false,
  polaroids: false,
  beamScenes: false,
  memorialSpace: false,
  moodJournal: false,
  collar: false,
  purchases: false,
  manageFamily: false,
} as const;

export type PetPermission = keyof typeof FAMILY_PERMISSIONS;

/**
 * `undefined` means the pet came from an owner-only loader, so it is the
 * viewer's own pet. `null` means no access at all.
 */
export function petCan(role: PetRole | null | undefined, permission: PetPermission): boolean {
  if (role === "family") return FAMILY_PERMISSIONS[permission];
  return role === "owner" || role === undefined;
}

/** A pet without an explicit role was loaded by an owner-only loader. */
export function isOwnerRole(role: PetRole | null | undefined): boolean {
  return role !== "family";
}

export const FAMILY_MEMBER_LIMIT = 10;
export const FAMILY_INVITATION_LIMIT = 5;
export const INVITATION_DAYS = 7;
export const DISPLAY_NAME_MAX = 30;

export function parseDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  if (!name || [...name].length > DISPLAY_NAME_MAX) return null;
  if (/[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

export function isInvitationToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function invitationPath(token: string): string {
  return `/family/join?token=${encodeURIComponent(token)}`;
}

export function familyPagePath(petId: string | null, page: "family" | "invite" = "family"): string {
  const base = page === "invite" ? "/family/invite" : "/family";
  return petId ? `${base}?pet=${encodeURIComponent(petId)}` : base;
}

/** Settings for the selected pet, so Family invites opens that pet's family. */
export function settingsPagePath(petId: string | null | undefined): string {
  return petId ? `/settings?pet=${encodeURIComponent(petId)}` : "/settings";
}

/** Where a member lands after joining: the shared pet's own Home. */
export function sharedPetHomePath(petId: string, lifeStatus: string | null | undefined): string {
  if (lifeStatus === "living" || lifeStatus === "memorial") {
    return `/dashboard/${lifeStatus}?pet=${encodeURIComponent(petId)}`;
  }
  // A pet without a confirmed status has no Home yet; its profile never asks a
  // family member to choose Living or Memorial.
  return `/my/pets/${encodeURIComponent(petId)}`;
}

/** Postgres / PostgREST codes meaning the family migration is not applied yet. */
export function isFamilyStoreMissing(code: string | null | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883";
}

export function familyErrorFromDatabase(message: string | null | undefined, code: string | null | undefined) {
  if (isFamilyStoreMissing(code)) return { status: 503, error: "family_unavailable" } as const;
  const text = message ?? "";
  if (text.includes("authentication_required")) return { status: 401, error: "authentication_required" } as const;
  if (text.includes("invalid_display_name")) return { status: 400, error: "invalid_display_name" } as const;
  if (text.includes("invitation_invalid")) return { status: 410, error: "invitation_invalid" } as const;
  if (text.includes("member_limit")) return { status: 409, error: "member_limit" } as const;
  if (text.includes("invitation_limit")) return { status: 409, error: "invitation_limit" } as const;
  if (text.includes("pet_not_found")) return { status: 404, error: "not_found" } as const;
  return { status: 500, error: "family_failed" } as const;
}

export type FamilyMember = {
  memberId: string | null;
  displayName: string;
  joinedAt: string;
  isMe: boolean;
};

export type FamilyInvitation = {
  invitationId: string;
  createdAt: string;
  expiresAt: string;
};

export type FamilyOverview = {
  role: PetRole;
  /** The owner's account name from Settings; null when not set. */
  ownerName: string | null;
  members: FamilyMember[];
  invitations: FamilyInvitation[];
  memberLimit: number;
  invitationLimit: number;
};

export function mapFamilyOverview(value: unknown): FamilyOverview | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (row.role !== "owner" && row.role !== "family") return null;
  const members = Array.isArray(row.members) ? row.members : [];
  const invitations = Array.isArray(row.invitations) ? row.invitations : [];
  return {
    role: row.role,
    ownerName: typeof row.owner_name === "string" && row.owner_name.trim() ? row.owner_name : null,
    members: members.flatMap((item) => {
      const member = item as Record<string, unknown>;
      if (typeof member.display_name !== "string" || typeof member.joined_at !== "string") return [];
      return [{
        memberId: typeof member.member_id === "string" ? member.member_id : null,
        displayName: member.display_name,
        joinedAt: member.joined_at,
        isMe: member.is_me === true,
      }];
    }),
    invitations: row.role === "owner"
      ? invitations.flatMap((item) => {
        const invitation = item as Record<string, unknown>;
        if (typeof invitation.invitation_id !== "string" || typeof invitation.expires_at !== "string") return [];
        return [{
          invitationId: invitation.invitation_id,
          createdAt: typeof invitation.created_at === "string" ? invitation.created_at : invitation.expires_at,
          expiresAt: invitation.expires_at,
        }];
      })
      : [],
    memberLimit: typeof row.member_limit === "number" ? row.member_limit : FAMILY_MEMBER_LIMIT,
    invitationLimit: typeof row.invitation_limit === "number" ? row.invitation_limit : FAMILY_INVITATION_LIMIT,
  };
}

/** "Name · Owner" when the owner set an account name in Settings, else "Owner". */
export function ownerLabel(ownerName: string | null | undefined, ownerWord: string): string {
  return ownerName ? `${ownerName} · ${ownerWord}` : ownerWord;
}

/** Who recorded a walk, as shown in the shared walk history. */
export type WalkPerson = { kind: "you" } | { kind: "owner"; name?: string } | { kind: "family"; name: string } | { kind: "former" };

export type PetPerson = { userId: string; displayName: string | null; role: PetRole; active: boolean };

export function walkPersonFor(userId: string | null, viewerUserId: string, people: readonly PetPerson[]): WalkPerson {
  if (userId && userId === viewerUserId) return { kind: "you" };
  const person = userId ? people.find((item) => item.userId === userId) : undefined;
  if (!person) return { kind: "former" };
  if (person.role === "owner") return person.displayName ? { kind: "owner", name: person.displayName } : { kind: "owner" };
  return person.displayName ? { kind: "family", name: person.displayName } : { kind: "former" };
}

export const FAMILY_COPY = {
  ko: {
    title: "가족 공유",
    ownerBody: "초대한 가족은 이 아이의 프로필, 사진, 영상, 기록을 보고 산책을 함께 기록할 수 있어요. 수정과 삭제, 편지와 폴라로이드, 목걸이 설정은 보호자만 할 수 있어요.",
    memberBody: "보호자가 초대해 함께하는 아이예요. 기록을 보고 산책을 함께 기록할 수 있어요.",
    members: "함께하는 가족",
    owner: "보호자",
    you: "나",
    noMembers: "아직 초대한 가족이 없어요.",
    invitations: "보낸 초대 링크",
    expires: "만료",
    revoke: "초대 취소",
    remove: "내보내기",
    leave: "공유 그만하기",
    leaveConfirm: "이 아이의 공유를 그만할까요? 다시 보려면 새 초대가 필요해요.",
    removeConfirm: "이 가족을 내보낼까요? 바로 볼 수 없게 돼요.",
    invite: "초대 링크 만들기",
    inviteTitle: "가족 초대",
    inviteBody: "링크는 한 사람이 한 번만 쓸 수 있고 7일 뒤 만료돼요. 받은 사람은 자기 계정으로 로그인해 함께하게 돼요.",
    creating: "만드는 중…",
    share: "링크 보내기",
    copy: "링크 복사",
    copied: "링크를 복사했어요.",
    shareText: "%NAME%의 가족 공간에 초대해요.",
    linkReady: "초대 링크가 준비됐어요. 지금 보내 주세요. 이 화면을 떠나면 다시 볼 수 없어요.",
    memberLimit: "가족은 최대 10명까지 함께할 수 있어요.",
    invitationLimit: "사용하지 않은 초대 링크가 너무 많아요. 이전 링크를 취소해 주세요.",
    failed: "잠시 후 다시 시도해 주세요.",
    notReady: "가족 공유를 아직 사용할 수 없어요. 준비가 끝나면 열려요.",
    ownerOnly: "보호자만 할 수 있어요.",
    back: "가족 공유로",
    manage: "가족 공유",
    manageBody: "가족을 초대하고 함께하는 사람을 관리해요.",
    memberManageBody: "함께하는 가족을 보거나 공유를 그만할 수 있어요.",
    joinTitle: "가족 초대",
    joinBody: "%NAME%의 가족 공간에 초대받았어요. 가족에게 보일 이름을 정해 주세요.",
    joinName: "가족에게 보일 이름",
    joinNameHint: "예: 엄마, 큰누나 (30자 이내)",
    join: "초대 수락하기",
    joining: "수락하는 중…",
    joinInvalid: "사용할 수 없는 초대 링크예요. 링크가 만료되었거나 이미 사용되었어요. 보호자에게 새 링크를 요청해 주세요.",
    joinNameInvalid: "이름을 1~30자로 입력해 주세요.",
    alreadyMember: "이미 함께하는 아이예요.",
    openPet: "아이 공간 열기",
    home: "홈으로",
    shared: "가족 공유",
    sharedPetOwnerOnly: "편지, 폴라로이드, 목걸이 설정은 보호자만 만들 수 있어요.",
  },
  en: {
    title: "Family sharing",
    ownerBody: "Invited family can view this pet's profile, photos, videos and memories, and record walks together. Editing, deleting, letters, Polaroids and collar settings stay with the owner.",
    memberBody: "The owner invited you to share this pet. You can view memories and record walks together.",
    members: "Family members",
    owner: "Owner",
    you: "You",
    noMembers: "No family members yet.",
    invitations: "Invitation links sent",
    expires: "Expires",
    revoke: "Cancel invitation",
    remove: "Remove",
    leave: "Stop sharing",
    leaveConfirm: "Stop sharing this pet? You will need a new invitation to see it again.",
    removeConfirm: "Remove this family member? They lose access right away.",
    invite: "Create invitation link",
    inviteTitle: "Invite family",
    inviteBody: "A link works once for one person and expires after 7 days. They join with their own account.",
    creating: "Creating…",
    share: "Send link",
    copy: "Copy link",
    copied: "Link copied.",
    shareText: "Join %NAME%'s family space.",
    linkReady: "Your invitation link is ready. Send it now: it can't be shown again after you leave this screen.",
    memberLimit: "Up to 10 family members can share a pet.",
    invitationLimit: "Too many unused invitation links. Cancel an earlier one first.",
    failed: "Please try again in a moment.",
    notReady: "Family sharing isn't available yet. It will open once setup is finished.",
    ownerOnly: "Only the owner can do this.",
    back: "Back to family sharing",
    manage: "Family sharing",
    manageBody: "Invite family and manage who shares this pet.",
    memberManageBody: "See who shares this pet, or stop sharing.",
    joinTitle: "Family invitation",
    joinBody: "You're invited to %NAME%'s family space. Choose the name your family will see.",
    joinName: "Name shown to your family",
    joinNameHint: "e.g. Mom, Big sister (up to 30 characters)",
    join: "Accept invitation",
    joining: "Accepting…",
    joinInvalid: "This invitation link can't be used. It has expired or was already used. Ask the owner for a new link.",
    joinNameInvalid: "Enter a name of 1 to 30 characters.",
    alreadyMember: "You already share this pet.",
    openPet: "Open the pet's space",
    home: "Home",
    shared: "Shared",
    sharedPetOwnerOnly: "Letters, Polaroids and collar settings can only be made by the owner.",
  },
} as const;

export type FamilyCopy = (typeof FAMILY_COPY)["ko"] | (typeof FAMILY_COPY)["en"];
