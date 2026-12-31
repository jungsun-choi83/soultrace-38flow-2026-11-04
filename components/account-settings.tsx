"use client";

import { useLocale } from "@/components/locale-provider";
import { ACCOUNT_NAME_COPY, accountNameInput } from "@/lib/account-name";
import { DISPLAY_NAME_MAX } from "@/lib/pet-family";
import { storyTabProps } from "@/components/pet-first-home";
import { useBackHref, useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { petFirstCopy } from "@/lib/storybook-copy";
import { clearRememberedPetCookie } from "@/lib/remembered-pet";
import { browserSessionStorage, clearCollarSession, type SessionStorageLike } from "@/lib/collar-session-store";
import { collarArchivePhotoStorageKey, collarConfigStorageKey, collarPhotoStorageKey } from "@/lib/collar-config";
import { collarContactStorageKey } from "@/lib/collar-contact";
import { createAccountRecordsImages } from "@/lib/account-record-image";
import { storyHomeHref } from "@/lib/story-tabs";
import { memoriesCategoryHref, memoriesTimelineHref } from "@/lib/memory-library";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { createSupabaseBrowserAuthClient } from "@/lib/supabase-auth-browser";
import Link from "next/link";
import { useState, type FormEvent } from "react";

export function AccountSettings({
  email,
  petId,
  screen = "account",
  lifeStatus = null,
  ownsPet = false,
  familyHref = null,
  accountName = { available: false },
}: {
  email: string | null;
  petId: string | null;
  screen?: AccountSettingsScreen;
  lifeStatus?: LifeStatus | null;
  /** Only the owner can move a pet to Memory Space. */
  ownsPet?: boolean;
  /** Family management for the selected pet, once family sharing is available. */
  familyHref?: string | null;
  /** The account name shown to family; the row appears once the migration is applied. */
  accountName?: { available: true; name: string | null } | { available: false };
}) {
  const { lang, setLocale } = useLocale();
  const copy = petFirstCopy(lang);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deletePhrase, setDeletePhrase] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const withBack = useWithBack();
  const settingsUrl = (next: AccountSettingsScreen) => {
    const params = new URLSearchParams();
    if (petId) params.set("pet", petId);
    if (next !== "account") params.set("screen", next);
    const query = params.toString();
    return query ? `/settings?${query}` : "/settings";
  };
  const homeHref = storyHomeHref(petId ?? null, true, lifeStatus ?? null);
  const backHref = useBackHref(screen === "account" ? homeHref : settingsUrl("account"));
  const branch = lifeStatus === "living" || lifeStatus === "memorial" ? lifeStatus : null;
  const memoryCategoryHref = (category: "photo" | "polaroid" | "letter") => memoriesCategoryHref(petId, category, branch) + (category === "polaroid" ? "&filter=polaroid" : "");
  const memoryTimelineHref = memoriesTimelineHref(petId, branch);

  async function downloadRecords() {
    if (exportBusy) return;
    setExportBusy(true);
    setExportError(false);
    try {
      const response = await fetch("/api/account/export", { cache: "no-store" });
      if (!response.ok) throw new Error("export_failed");
      const exported = await response.json() as {
        records?: { pets?: unknown };
        [key: string]: unknown;
      };
      const pets = Array.isArray(exported.records?.pets) ? exported.records.pets : [];
      const session = browserSessionStorage();
      let localStorage: SessionStorageLike | null = null;
      try { localStorage = window.localStorage; } catch { localStorage = null; }
      const localPetSettings = pets.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const pet = value as { pet_id?: unknown; owner_user_id?: unknown };
        if (typeof pet.pet_id !== "string" || typeof pet.owner_user_id !== "string") return [];
        const readRaw = (storage: SessionStorageLike | null, key: string | null) => {
          if (!storage || !key) return null;
          try {
            return storage.getItem(key);
          } catch {
            return null;
          }
        };
        const read = (storage: SessionStorageLike | null, key: string | null) => {
          const stored = readRaw(storage, key);
          if (!stored) return null;
          try { return JSON.parse(stored) as unknown; } catch { return stored; }
        };
        return [{
          petId: pet.pet_id,
          collarDesign: read(session, collarConfigStorageKey(pet.owner_user_id, pet.pet_id)),
          uploadedCollarPhoto: read(session, collarPhotoStorageKey(pet.owner_user_id, pet.pet_id)),
          selectedArchivePhoto: read(session, collarArchivePhotoStorageKey(pet.owner_user_id, pet.pet_id)),
          lostPetContactPhone: readRaw(localStorage, collarContactStorageKey(pet.owner_user_id, pet.pet_id)),
          deviceNoticesEnabled: readRaw(localStorage, `soultrace:collar-notices:${pet.owner_user_id}:${pet.pet_id}`) !== "off",
        }];
      });
      exported.localPetSettings = localPetSettings;
      const files = await createAccountRecordsImages(exported as Parameters<typeof createAccountRecordsImages>[0], lang === "ko" ? "ko" : "en");
      if (!files.length || files.some(({ blob }) => !blob.size)) throw new Error("empty_export");
      const date = new Date().toISOString().slice(0, 10);
      const usedNames = new Map<string, number>();
      files.forEach(({ blob, petName }, index) => {
        const safeName = petName?.normalize("NFKC").trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 60);
        const baseName = safeName ? `soultrace-records-${safeName}` : `soultrace-records${files.length > 1 ? `-${index + 1}` : ""}`;
        const nameCount = (usedNames.get(baseName) ?? 0) + 1;
        usedNames.set(baseName, nameCount);
        const objectUrl = URL.createObjectURL(blob);
        const download = document.createElement("a");
        download.href = objectUrl;
        download.download = `${baseName}${nameCount > 1 ? `-${nameCount}` : ""}-${date}.png`;
        document.body.appendChild(download);
        download.click();
        download.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      });
    } catch {
      setExportError(true);
    } finally {
      setExportBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await createSupabaseBrowserAuthClient().auth.signOut({ scope: "local" });
    } catch {
      // Still leave the settings page so a broken client cannot trap the visitor.
    }
    // The next person on this browser starts without this account's last pet.
    document.cookie = clearRememberedPetCookie();
    // Collar settings and photos made while signed in stay with this account only.
    clearCollarSession(browserSessionStorage());
    window.location.assign("/");
  }

  async function deleteAccount() {
    if (!email || deleteBusy || deletePhrase !== "DELETE" || deleteEmail.trim().toLowerCase() !== email.trim().toLowerCase()) return;
    setDeleteBusy(true);
    setDeleteError(false);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail: deleteEmail, confirmation: deletePhrase }),
      });
      const result = await response.json().catch(() => null) as { deleted?: boolean; userId?: string } | null;
      if (!response.ok || !result?.deleted || !result.userId) throw new Error("delete_failed");
      try {
        const keys: string[] = [];
        for (let index = 0; index < window.localStorage.length; index++) {
          const key = window.localStorage.key(index);
          if (key?.includes(result.userId)) keys.push(key);
        }
        keys.forEach((key) => window.localStorage.removeItem(key));
      } catch {
        // The account is already removed; browser storage may be unavailable.
      }
      document.cookie = clearRememberedPetCookie();
      clearCollarSession(browserSessionStorage());
      await createSupabaseBrowserAuthClient().auth.signOut({ scope: "local" }).catch(() => undefined);
      window.location.assign("/");
    } catch {
      setDeleteError(true);
      setDeleteBusy(false);
    }
  }

  const deleteReady = Boolean(email)
    && deleteEmail.trim().toLowerCase() === email?.trim().toLowerCase()
    && deletePhrase === "DELETE";
  const ko = lang !== "en";
  const title = screen === "account" ? (ko ? "계정 및 설정" : "Account & Settings") : screen === "language" ? (ko ? "언어 및 알림" : "Language & Notifications") : screen === "data" ? (ko ? "개인정보 및 데이터" : "Privacy & Data") : (ko ? "계정 삭제" : "Delete Account");
  const exportButton = <button type="button" disabled={exportBusy} aria-busy={exportBusy} onClick={() => void downloadRecords()} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-[#E5DFD3] bg-white px-4 py-3 text-left disabled:opacity-60"><span className="text-sm font-medium">{exportBusy ? copy.settingsExportPreparing : copy.settingsExport}</span><SettingsIcon name="download" /></button>;

  return (
    <div className={`st-body flex min-h-[100svh] flex-col overflow-x-clip bg-[#F8F5EE] text-[#2F352D] ${ko ? "break-keep" : ""}`}>
      <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-4 py-3 backdrop-blur"><div className="mx-auto flex w-full max-w-xl items-center gap-3"><Link href={backHref} aria-label={ko ? "뒤로" : "Back"} className="grid size-10 shrink-0 place-items-center rounded-full text-xl hover:bg-[#F3EFE6]">←</Link><h1 className="st-headline min-w-0 flex-1 truncate text-base font-semibold">{title}</h1>{screen !== "account" ? <Link href={withBack(settingsUrl("account"))} className="text-xs font-semibold text-[#526447]">{ko ? "계정" : "Account"}</Link> : null}</div></header>
      <main className="mx-auto w-full max-w-xl flex-1 space-y-4 px-4 pb-8 pt-5">
        {screen === "account" ? <>
          <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4"><div className="flex items-center gap-3"><div className="grid size-12 shrink-0 place-items-center rounded-full bg-[#F3EFE6] text-[#526447]"><SettingsIcon name="account" /></div><div className="min-w-0"><p className="text-sm font-semibold">{email || (ko ? "계정 정보 없음" : "Account information unavailable")}</p><p className="mt-1 text-xs text-[#77786F]">{ko ? "SoulTrace 계정" : "SoulTrace account"}</p></div></div>{accountName.available ? <div className="mt-3 border-t border-[#EEE9DF] pt-3"><AccountNameRow initialName={accountName.name} /></div> : null}</section>
          <SettingsGroup title={ko ? "계정 및 보안" : "Account & Security"}><SettingsLink icon="shield" label={ko ? "로그인 및 보안" : "Sign-in & security"} detail={ko ? "이메일 인증으로 보호됨" : "Protected with email sign-in"} /><SettingsLink icon="card" label={ko ? "구독 관리" : "Subscription Management"} detail={ko ? "현재 구독 상태와 관리" : "Current subscription status and management"} href={withBack(petId ? `/subscription?pet=${encodeURIComponent(petId)}` : "/subscription")} /><SettingsLink icon="data" label={ko ? "월간 사용량" : "Monthly Usage"} detail={ko ? "현재 이용 및 사용량 확인" : "Review current access and usage"} href={withBack(petId ? `/usage?pet=${encodeURIComponent(petId)}` : "/usage")} /><SettingsLink icon="language" label={ko ? "언어 및 알림" : "Language & notifications"} href={withBack(settingsUrl("language"))} /><SettingsLink icon="data" label={ko ? "개인정보 및 데이터" : "Privacy & data"} href={withBack(settingsUrl("data"))} />{familyHref ? <SettingsLink icon="family" label={copy.settingsFamily} href={withBack(familyHref)} /> : <SettingsLink icon="family" label={copy.settingsFamily} detail={ko ? "현재 사용할 수 없음" : "Currently unavailable"} />}</SettingsGroup>
          <SettingsGroup title={ko ? "도움 및 법률" : "Help & Legal"}><SettingsLink icon="support" label={ko ? "지원팀에 문의" : "Contact support"} detail="jadechoi@eternalbeamapp.com" href="mailto:jadechoi@eternalbeamapp.com" /><SettingsLink icon="privacy" label={copy.privacyLink} href="/privacy-policy" /><SettingsLink icon="terms" label={copy.termsLink} href="/terms-of-service" /></SettingsGroup>
          <button type="button" disabled={busy} onClick={() => void signOut()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[#D8CFC0] bg-white px-4 text-sm font-semibold text-[#526447] disabled:opacity-60"><SettingsIcon name="logout" />{busy ? copy.signingOut : copy.signOut}</button>
          <p className="px-2 text-center text-xs text-[#77786F]">{copy.settingsPrivacyValue}</p>
        </> : null}

        {screen === "language" ? <>
          <SettingsCard title={ko ? "표시 언어" : "Display language"} detail={ko ? "앱의 안내와 메뉴에 적용됩니다." : "Used across app menus and guidance."}><div className="grid grid-cols-2 gap-2">{(["ko", "en"] as const).map((choice) => { const selected = lang === choice; return <button key={choice} type="button" aria-pressed={selected} onClick={() => setLocale(choice)} className={`min-h-11 rounded-xl border px-3 text-sm font-semibold ${selected ? "border-[#526447] bg-[#EEF1E8] text-[#526447]" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`}>{choice === "ko" ? "한국어" : "English"}{selected ? <span className="ml-2 text-xs">✓</span> : null}</button>; })}</div></SettingsCard>
          <SettingsCard title={ko ? "알림 설정" : "Notification settings"} detail={ko ? "사용할 수 있는 기기 알림과 아직 제공되지 않는 설정을 구분했습니다." : "Available device notices are separated from settings that are not supported yet."}>
            <div className="divide-y divide-[#EEE9DF] overflow-hidden rounded-xl border border-[#E5DFD3] bg-white">
              {petId ? <SettingsLink icon="device" label={ko ? "Collar 기기 알림" : "Collar device notices"} detail={ko ? "기기 연결 및 동기화 알림 관리" : "Manage device connection and sync notices"} href={withBack(`/my/collar/notifications?pet=${encodeURIComponent(petId)}`)} /> : <SettingsLink icon="device" label={ko ? "Collar 기기 알림" : "Collar device notices"} detail={ko ? "반려동물을 선택하면 기기 알림을 관리할 수 있습니다." : "Choose a pet to manage its device notices."} status={ko ? "반려동물 선택 필요" : "Choose a pet"} />}
              <SettingsLink icon="language" label={ko ? "월간 회고 알림" : "Monthly look-back reminders"} detail={ko ? "이 알림 설정은 아직 제공되지 않습니다." : "This notification setting is not available yet."} status={ko ? "사용할 수 없음" : "Unavailable"} />
              <SettingsLink icon="family" label={ko ? "추모 알림" : "Memorial reminders"} detail={ko ? "이 알림 설정은 아직 제공되지 않습니다." : "This notification setting is not available yet."} status={ko ? "사용할 수 없음" : "Unavailable"} />
              <SettingsLink icon="support" label={ko ? "계정 및 결제 알림" : "Account & payment notices"} detail={ko ? "이 알림 설정은 아직 제공되지 않습니다." : "This notification setting is not available yet."} status={ko ? "사용할 수 없음" : "Unavailable"} />
            </div>
          </SettingsCard>
        </> : null}

        {screen === "data" ? <>
          <SettingsCard title={ko ? "개인 데이터" : "Personal data"} detail={ko ? "계정에서 내보낼 수 있는 기록을 파일로 준비합니다." : "Prepare the records available for your account as downloadable files."}>{exportButton}{exportError ? <p role="alert" className="mt-2 text-xs text-[#9b5b42]">{copy.settingsExportFailed}</p> : null}</SettingsCard>
          <SettingsGroup title={ko ? "내 기록 및 미디어" : "Records & media"}><SettingsLink icon="photo" label={ko ? "업로드한 사진과 반려동물 기록" : "Uploaded photos & pet records"} detail={ko ? "프로필, 사진, 보관 기록" : "Profiles, photos and saved memories"} href={withBack(memoryCategoryHref("photo"))} /><SettingsLink icon="terms" label={ko ? "AI 편지" : "AI Letters"} detail={ko ? "편지 필터가 선택된 기록 화면" : "Open records with the Letters filter selected"} href={withBack(memoryCategoryHref("letter"))} /><SettingsLink icon="spark" label={ko ? "AI 폴라로이드" : "AI Polaroids"} detail={ko ? "폴라로이드 필터가 선택된 기록 화면" : "Open records with the Polaroids filter selected"} href={withBack(memoryCategoryHref("polaroid"))} /><SettingsLink icon="device" label={ko ? "연결된 기기" : "Connected devices"} detail={petId ? (ko ? "기기 상태 및 연결 관리" : "View device status and connections") : (ko ? "반려동물 선택 후 이용 가능" : "Available after choosing a pet")} href={withBack(petId ? `/my/devices?pet=${encodeURIComponent(petId)}` : "/my/pets")} /></SettingsGroup>
          <SettingsGroup title={ko ? "법률 문서" : "Legal documents"}><SettingsLink icon="privacy" label={copy.privacyLink} href="/privacy-policy" /><SettingsLink icon="terms" label={copy.termsLink} href="/terms-of-service" /></SettingsGroup>
          {petId && ownsPet && lifeStatus === "living" ? <SettingsGroup title={ko ? "아이와 이별했을 때" : "If your pet has passed away"}><SettingsLink icon="spark" label={ko ? "기억 공간으로 전환하기" : "Switch to Memory Space"} detail={ko ? "사진과 편지는 모두 그대로 남아요." : "Photos and letters all stay as they are."} href={withBack(`/my/pets/${encodeURIComponent(petId)}/edit?focus=status`)} /></SettingsGroup> : null}
          <Link href={withBack(settingsUrl("delete"))} className="flex min-h-12 items-center justify-between rounded-xl border border-[#E7CFC7] bg-white px-4 text-sm font-medium text-[#8B463B]"><span className="flex items-center gap-3"><SettingsIcon name="delete" />{ko ? "계정 삭제 안내" : "Account deletion information"}</span><span aria-hidden="true">›</span></Link>
        </> : null}

        {screen === "delete" ? <>
          <section className="rounded-2xl border border-[#E7CFC7] bg-white p-5"><div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-full bg-[#FBF1EE] text-[#9B4335]"><SettingsIcon name="delete" /></div><div><h2 className="st-headline text-lg">{ko ? "계정을 삭제하기 전에" : "Before deleting your account"}</h2><p className="mt-2 text-sm leading-6 text-[#5E6058]">{copy.settingsDeleteBody}</p></div></div></section>
          <SettingsCard title={ko ? "계정 전체를 삭제하기 전에" : "Before deleting the whole account"} detail={ko ? "필요한 기록이나 설정만 관리할 수 있는 기존 화면입니다." : "Use these existing screens to manage specific records or settings."}>
            <div className="divide-y divide-[#EEE9DF] overflow-hidden rounded-xl border border-[#E5DFD3] bg-white">
              <SettingsLink icon="data" label={ko ? "개별 기록 관리" : "Manage individual records"} detail={ko ? "기록을 확인하고 항목별로 관리" : "Review and manage saved memories individually"} href={withBack(memoryTimelineHref)} />
              <SettingsLink icon="photo" label={ko ? "사진 및 영상 관리" : "Manage photos & videos"} detail={ko ? "업로드한 미디어와 기록" : "Uploaded media and records"} href={withBack(memoryCategoryHref("photo"))} />
              <SettingsLink icon="terms" label={ko ? "AI 편지 관리" : "Manage AI Letters"} detail={ko ? "편지 필터가 선택된 기록 화면" : "Saved letters in the Letters view"} href={withBack(memoryCategoryHref("letter"))} />
              <SettingsLink icon="spark" label={ko ? "AI 폴라로이드 관리" : "Manage AI Polaroids"} detail={ko ? "폴라로이드 필터가 선택된 기록 화면" : "Saved Polaroids in the Polaroids view"} href={withBack(memoryCategoryHref("polaroid"))} />
              <SettingsLink icon="account" label={ko ? "반려동물 프로필 관리" : "Manage pet profile"} detail={petId ? (ko ? "선택한 반려동물 정보 및 프로필" : "Profile and details for the selected pet") : (ko ? "반려동물 목록 열기" : "Open your pet list")} href={withBack(petId ? `/my/pets?pet=${encodeURIComponent(petId)}` : "/my/pets")} />
              <SettingsLink icon="device" label={ko ? "연결된 기기 관리" : "Manage connected devices"} detail={petId ? (ko ? "기기 상태 및 연결 확인" : "Review device status and connections") : (ko ? "반려동물 선택 후 이용 가능" : "Available after choosing a pet")} href={withBack(petId ? `/my/devices?pet=${encodeURIComponent(petId)}` : "/my/pets")} />
              <SettingsLink icon="card" label={ko ? "구독 관리" : "Subscription Management"} detail={ko ? "현재 구독 상태 확인" : "Review current subscription status"} href={withBack(petId ? `/subscription?pet=${encodeURIComponent(petId)}` : "/subscription")} />
            </div>
            <div className="mt-3">{exportButton}{exportError ? <p role="alert" className="mt-2 px-1 text-xs text-[#9b5b42]">{copy.settingsExportFailed}</p> : null}</div>
          </SettingsCard>
          <section className="rounded-2xl border border-[#E7CFC7] bg-white p-5"><h2 className="st-headline text-base text-[#8B463B]">{copy.settingsDelete}</h2><p className="mt-2 text-xs leading-5 text-[#77786F]">{ko ? "계정 이메일과 DELETE를 입력한 뒤 마지막 버튼을 눌러야 삭제 요청이 전송됩니다." : "A deletion request is sent only after you enter your account email and DELETE, then press the final button."}</p><div className="mt-4 grid gap-3"><label className="grid gap-1.5 text-sm font-medium" htmlFor="delete-account-email">{copy.settingsDeleteEmail}<input id="delete-account-email" type="email" autoComplete="email" value={deleteEmail} onChange={(event) => setDeleteEmail(event.target.value)} disabled={deleteBusy} className="min-h-11 w-full rounded-xl border border-[#cdbba3] bg-[#fffaf3] px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#45634b]" /></label><label className="grid gap-1.5 text-sm font-medium" htmlFor="delete-account-confirmation">{copy.settingsDeleteType}<input id="delete-account-confirmation" type="text" autoComplete="off" value={deletePhrase} onChange={(event) => setDeletePhrase(event.target.value)} disabled={deleteBusy} className="min-h-11 w-full rounded-xl border border-[#cdbba3] bg-[#fffaf3] px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#45634b]" /></label>{deleteError ? <p role="alert" className="text-xs text-[#9b4335]">{copy.settingsDeleteFailed}</p> : null}<button type="button" disabled={!deleteReady || deleteBusy} onClick={() => void deleteAccount()} className="min-h-12 w-full rounded-full border border-[#9b4335] bg-[#9b4335] px-4 text-sm font-semibold text-white disabled:opacity-50">{deleteBusy ? copy.settingsDeleteBusy : copy.settingsDeleteConfirm}</button></div></section>
          <Link href={settingsUrl("data")} className="block rounded-full border border-[#E5DFD3] bg-white px-4 py-3 text-center text-sm font-semibold">{copy.settingsDeleteCancel}</Link>
        </> : null}
      </main>
      <StoryTabbar current="pet" {...storyTabProps(copy, petId, true, lifeStatus)} className="border-t border-[#E5DFD3] !bg-white" contentClassName="!max-w-xl" />
    </div>
  );
}

/** Settings > Account > Name: edited in place, in the same card as the other rows. */
function AccountNameRow({ initialName }: { initialName: string | null }) {
  const { lang } = useLocale();
  const t = ACCOUNT_NAME_COPY[lang === "en" ? "en" : "ko"];
  const [name, setName] = useState(initialName);
  const [draft, setDraft] = useState(initialName ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = accountNameInput(draft);
    if (!input.ok) {
      setNotice(t.invalid);
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/account/display-name", {
        method: "PATCH",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: input.name }),
      });
      const body = (await response.json().catch(() => null)) as { displayName?: string | null; error?: string } | null;
      if (!response.ok || !body) {
        setNotice(body?.error === "invalid_display_name" ? t.invalid : t.failed);
        return;
      }
      const saved = typeof body.displayName === "string" && body.displayName ? body.displayName : null;
      setName(saved);
      setDraft(saved ?? "");
      setEditing(false);
      setNotice(t.saved);
    } catch {
      setNotice(t.failed);
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className="px-0 py-1">
        <div className="flex min-h-7 items-center justify-between gap-3">
          <p className="shrink-0 text-base font-normal">{t.label}</p>
          <div className="flex min-w-0 items-center gap-1">
            <p className="truncate text-base font-normal text-[#315c4d]">{name ?? t.notSet}</p>
            <button
              type="button"
              aria-label={t.edit}
              title={t.edit}
              onClick={() => { setDraft(name ?? ""); setNotice(null); setEditing(true); }}
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-[#45634b] transition-colors hover:bg-[color:var(--st-beige)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#45634b]"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="m12.7 3.3 4 4M4 16l3.2-.7L16.5 6a1.4 1.4 0 0 0-2-2L5.2 13.3 4 16Z" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        </div>
        <p className="mt-0.5 text-xs leading-tight text-[color:var(--st-text-soft)]">{t.hint}</p>
        {notice ? <p role="status" className="mt-0.5 text-xs text-[#3e6274]">{notice}</p> : null}
      </div>
    );
  }

  return (
    <div className="px-0 py-1">
      <form onSubmit={(event) => void save(event)} className="grid gap-2">
        <label htmlFor="account-display-name" className="text-base font-normal">{t.label}</label>
        <input
          id="account-display-name"
          name="displayName"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={DISPLAY_NAME_MAX}
          autoComplete="nickname"
          placeholder={t.placeholder}
          className="w-full border-0 border-b border-[#D8D0C3] bg-transparent px-0 py-2 text-sm outline-none placeholder:text-[#898A82] focus-visible:border-[#526447] focus-visible:ring-0"
          aria-describedby="account-display-name-hint"
          autoFocus
        />
        <p id="account-display-name-hint" className="-mt-1 text-xs text-[color:var(--st-text-soft)]">{t.hint}</p>
        {notice ? <p role="status" className="text-xs text-[#3e6274]">{notice}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => { setEditing(false); setNotice(null); }} disabled={busy} className="st-btn st-btn-quiet">{t.cancel}</button>
          <button type="submit" disabled={busy} className="st-btn st-btn-forest">{busy ? t.saving : t.save}</button>
        </div>
      </form>
    </div>
  );
}

export type AccountSettingsScreen = "account" | "language" | "data" | "delete";

function SettingsIcon({ name }: { name: "account" | "shield" | "card" | "language" | "data" | "family" | "support" | "privacy" | "terms" | "logout" | "download" | "photo" | "spark" | "device" | "delete" }) {
  const paths: Record<typeof name, React.ReactNode> = {
    account: <><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20c.5-3.3 2.7-5 6.5-5s6 1.7 6.5 5"/></>,
    shield: <><path d="M12 3 19 6v5c0 4.5-2.7 7.8-7 10-4.3-2.2-7-5.5-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/></>,
    card: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></>,
    language: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></>,
    data: <><ellipse cx="12" cy="5" rx="7.5" ry="2.5"/><path d="M4.5 5v7c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V5M4.5 12v7c0 1.4 3.4 2.5 7.5 2.5 2 0 3.8-.3 5.2-.9"/></>,
    family: <><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.3"/><path d="M3 20c.3-3.5 2.3-5.2 6-5.2S14.8 16.5 15 20M15 14c3.8-.3 5.7 1.5 6 4.5"/></>,
    support: <><path d="M4 13v-2a8 8 0 0 1 16 0v2"/><path d="M4 13h3v6H5a2 2 0 0 1-2-2v-2a2 2 0 0 1 1-2ZM20 13h-3v6h2a2 2 0 0 0 2-2v-2a2 2 0 0 0-1-2ZM17 20c-.8 1-2 1.5-4 1.5"/></>,
    privacy: <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></>,
    terms: <><path d="M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6"/></>,
    logout: <><path d="M10 5H5v14h5M14 8l4 4-4 4M8 12h10"/></>,
    download: <><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></>,
    photo: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/></>,
    spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/></>,
    device: <><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10 6h4M11 18h2"/></>,
    delete: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function SettingsGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.1em] text-[#77786F]">{title}</h2><div className="divide-y divide-[#EEE9DF] overflow-hidden rounded-2xl border border-[#E5DFD3] bg-white">{children}</div></section>;
}

function SettingsCard({ title, detail, children }: { title: string; detail: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4"><h2 className="st-headline text-base font-semibold">{title}</h2><p className="mt-1 text-xs leading-5 text-[#77786F]">{detail}</p><div className="mt-4">{children}</div></section>;
}

function SettingsLink({ icon, label, detail, href, status }: { icon: React.ComponentProps<typeof SettingsIcon>["name"]; label: string; detail?: string; href?: string; status?: string }) {
  const content = <><span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#F3EFE6] text-[#526447]"><SettingsIcon name={icon}/></span><span className="min-w-0 flex-1"><span className="block text-sm font-medium">{label}</span>{detail ? <span className="mt-0.5 block text-xs leading-5 text-[#77786F]">{detail}</span> : null}</span>{status ? <span className="shrink-0 rounded-full bg-[#F3EFE6] px-2.5 py-1 text-[11px] font-medium text-[#77786F]">{status}</span> : href ? <span aria-hidden="true" className="text-lg text-[#9B9A90]">›</span> : null}</>;
  return href ? <Link href={href} className="flex min-h-[3.6rem] items-center gap-3 px-4 py-2.5 hover:bg-[#FBF9F4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#526447]">{content}</Link> : <div className="flex min-h-[3.6rem] items-center gap-3 px-4 py-2.5">{content}</div>;
}
