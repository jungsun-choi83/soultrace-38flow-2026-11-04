"use client";

import { useEffect, useState, type FormEvent } from "react";

import { FlowNote } from "@/components/flow-note";
import { useLocale } from "@/components/locale-provider";
import { StoryBrandHeader } from "@/components/storybook/story-chrome";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";
import {
  DISPLAY_NAME_MAX,
  FAMILY_COPY,
  parseDisplayName,
  settingsPagePath,
  sharedPetHomePath,
  type FamilyCopy,
  type FamilyOverview,
  type PetRole,
} from "@/lib/pet-family";
import { fill } from "@/lib/storybook-copy";

export type FamilyPet = { petId: string; petName: string; lifeStatus: LifeStatus; access: PetRole };

function useFamilyCopy(): { t: FamilyCopy; locale: "ko" | "en" } {
  const { lang } = useLocale();
  const locale = lang === "en" ? "en" : "ko";
  return { t: FAMILY_COPY[locale], locale };
}

function tabStatus(status: LifeStatus): LifeStatus {
  return status === "living" || status === "memorial" ? status : "unspecified";
}

// Seoul time on server and browser alike, so the first render matches.
function formatDate(iso: string, locale: "ko" | "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ko-KR", { timeZone: "Asia/Seoul", month: "short", day: "numeric" }).format(date);
}

function initialFor(name: string) {
  return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "?";
}

function errorText(error: unknown, t: FamilyCopy): string {
  if (error === "family_unavailable") return t.notReady;
  if (error === "member_limit") return t.memberLimit;
  if (error === "invitation_limit") return t.invitationLimit;
  if (error === "invitation_invalid") return t.joinInvalid;
  if (error === "invalid_display_name") return t.joinNameInvalid;
  return t.failed;
}

/** /family: who shares the pet. The owner can invite, revoke and remove; a member can leave. */
export function FamilySharingScreen({
  pet,
  overview,
  status,
}: {
  pet: FamilyPet | null;
  overview: FamilyOverview | null;
  status: "ready" | "not_ready" | "unavailable" | "no_pet";
}) {
  const { t, locale } = useFamilyCopy();
  const tabs = petFirstCopy(locale);
  const [state, setState] = useState(overview);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteInvitationId, setInviteInvitationId] = useState<string | null>(null);
  const [inviteExpiresAt, setInviteExpiresAt] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(status === "not_ready" ? t.notReady : status === "unavailable" ? t.failed : null);
  useEffect(() => {
    if (!inviteOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setInviteOpen(false);
        setInviteNotice(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inviteOpen]);

  if (!pet || status === "no_pet") {
    return <FlowNote signedIn tab="pet" backHref="/settings" title={t.title} body={t.noMembers} links={[{ href: "/my/pets", label: t.home }]} />;
  }
  const owner = pet.access === "owner";
  const base = `/api/my/pets/${encodeURIComponent(pet.petId)}/family`;

  async function reload() {
    const response = await fetch(base, { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const next = (await response.json().catch(() => null)) as FamilyOverview | null;
    if (next?.role) setState(next);
  }

  function closeInvitation() {
    setInviteOpen(false);
    setInviteNotice(null);
  }

  function openInvitation() {
    if (inviteLink && (!inviteExpiresAt || Date.parse(inviteExpiresAt) > Date.now())) {
      setInviteOpen(true);
      return;
    }
    setInviteLink(null);
    setInviteInvitationId(null);
    setInviteExpiresAt(null);
    void createInvitation();
  }

  async function createInvitation() {
    if (busy) return;
    setBusy("invite");
    setNotice(null);
    try {
      const response = await fetch(base, { method: "POST", cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { invitationId?: string; path?: string; expiresAt?: string | null; error?: string } | null;
      if (!response.ok || !body?.path) {
        setNotice(errorText(body?.error, t));
        return;
      }
      const link = new URL(body.path, window.location.origin).toString();
      setInviteLink(link);
      setInviteInvitationId(body.invitationId ?? null);
      setInviteExpiresAt(body.expiresAt ?? null);
      setInviteNotice(null);
      setInviteOpen(true);
      if (body.invitationId && body.expiresAt) {
        setState((current) => current ? {
          ...current,
          invitations: [...current.invitations.filter((invitation) => Date.parse(invitation.expiresAt) > Date.now()), {
            invitationId: body.invitationId!,
            createdAt: new Date().toISOString(),
            expiresAt: body.expiresAt!,
          }],
        } : current);
      }
    } catch {
      setNotice(t.failed);
    } finally {
      setBusy(null);
    }
  }

  async function shareInvitation() {
    if (!inviteLink) return;
    const text = fill(t.shareText, { NAME: pet?.petName ?? "" });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t.inviteTitle, text, url: inviteLink });
        return;
      } catch {
        // If native sharing is unavailable or dismissed, use the clipboard action.
      }
    }
    await copyInvitation();
  }

  async function copyInvitation() {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setInviteNotice(t.copied);
    } catch {
      setInviteNotice(inviteLink);
    }
  }

  async function run(key: string, url: string, after?: () => void) {
    if (busy) return;
    setBusy(key);
    setNotice(null);
    try {
      const response = await fetch(url, { method: "DELETE", cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok && response.status !== 404) {
        setNotice(errorText(body?.error, t));
        return;
      }
      setConfirming(null);
      if (key === inviteInvitationId) {
        setInviteInvitationId(null);
        setInviteLink(null);
        setInviteExpiresAt(null);
      }
      if (after) after();
      else await reload();
    } catch {
      setNotice(t.failed);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${locale === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-5 pb-8 pt-4 sm:pt-6">
        <StoryBrandHeader backHref={settingsPagePath(pet.petId)} homeHref={settingsPagePath(pet.petId)} />
        <section className="mt-7">
          <h1 className="st-headline text-[1.7rem] leading-snug text-[#163e2e]">{t.title}</h1>
          <p className="mt-3 text-sm leading-6 text-[#3e6274]">{owner ? t.ownerBody : t.memberBody}</p>
        </section>
        {notice ? <p role="status" className="mt-4 text-sm leading-6 text-[#3e6274]">{notice}</p> : null}
      {status === "ready" && state ? (
        <>
          <section className="mt-7">
            <h2 className="st-headline mb-3 mt-1 text-xl text-[#163e2e]">{t.members}</h2>
            <ul className="grid gap-3">
              <li className="flex min-h-[104px] items-center justify-between gap-4 rounded-[32px] border border-[#e3cfbd] bg-[#f4eadd] px-5 py-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-4">
                  <span aria-hidden="true" className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-[#e8ddcb] text-sm font-medium text-[#315c4d]">{initialFor(state.ownerName || t.owner)}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-[#1e4d3a]">{state.ownerName || t.owner}</span>
                    {owner ? <span className="mt-0.5 block text-sm text-[#3e6274]">{t.you}</span> : null}
                  </span>
                </div>
                <span className="shrink-0 text-sm text-[#3e6274]">{t.owner}</span>
              </li>
              {state.members.map((member, index) => {
                const key = member.memberId ?? `member-${index}`;
                return (
                  <li key={key} className="rounded-[32px] border border-[#e3cfbd] bg-[#f4eadd] px-5 py-4 sm:px-6">
                    <div className="flex min-h-[72px] items-center justify-between gap-4">
                      <div className="flex min-w-0 items-center gap-4">
                        <span aria-hidden="true" className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-[#e8ddcb] text-sm font-medium text-[#315c4d]">{initialFor(member.displayName)}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-[#1e4d3a]">{member.displayName}</span>
                          {member.isMe ? <span className="mt-0.5 block text-sm text-[#3e6274]">{t.you}</span> : null}
                          {formatDate(member.joinedAt, locale) ? <span className="mt-0.5 block text-xs text-[color:var(--st-text-soft)]">{formatDate(member.joinedAt, locale)}</span> : null}
                        </span>
                      </div>
                      <span className="shrink-0 text-right text-sm text-[#3e6274]">{t.familyMember}</span>
                    </div>
                    {owner && member.memberId && confirming !== key ? (
                      <div className="mt-2 flex justify-end"><button type="button" onClick={() => setConfirming(key)} className="st-btn st-btn-quiet min-h-9 shrink-0 px-3 text-xs">{t.remove}</button></div>
                    ) : null}
                    {owner && member.memberId && confirming === key ? (
                      <div className="mt-3">
                        <p className="text-sm leading-6 text-[#3e6274]">{t.removeConfirm}</p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <button type="button" disabled={busy !== null} onClick={() => void run(key, `${base}/members/${encodeURIComponent(member.memberId!)}`)} className="st-btn st-btn-forest min-h-11 text-sm">{t.remove}</button>
                          <button type="button" onClick={() => setConfirming(null)} className="st-btn st-btn-quiet min-h-11 text-sm">{t.back}</button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {state.members.length === 0 ? <p className="mt-3 text-sm leading-6 text-[#3e6274]">{t.noMembers}</p> : null}
          </section>

          {owner ? (
            <button type="button" disabled={busy !== null} onClick={openInvitation} className="st-btn st-btn-forest mt-7 flex min-h-[68px] w-full items-center justify-center gap-3 rounded-[18px] text-sm">
              {busy === "invite" ? null : <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="7" r="3.2" /><path d="M3.5 19v-1.2a5.5 5.5 0 0 1 11 0V19M18 8v7M14.5 11.5h7" /></svg>}
              {busy === "invite" ? t.creating : t.invite}
            </button>
          ) : null}

          {owner && state.invitations.length > 0 ? (
            <section className="mt-6">
              <h2 className="st-headline text-xl text-[#163e2e]">{t.invitations}</h2>
              <ul className="mt-3 grid gap-2">
                {state.invitations.map((invitation) => (
                  <li key={invitation.invitationId} className="flex flex-wrap items-center justify-between gap-3 rounded-[28px] border border-[#e3cfbd] bg-[#f4eadd] px-5 py-4">
                    <span className="min-w-0">
                      <span className="block text-sm text-[#1e4d3a]">{t.invitationLink}</span>
                      <span className="mt-1 block text-xs text-[#3e6274]">{t.expires} {formatDate(invitation.expiresAt, locale)}</span>
                    </span>
                    <span className="ml-auto flex shrink-0 items-center gap-3">
                      {inviteInvitationId === invitation.invitationId && inviteLink ? (
                        <button type="button" onClick={() => void shareInvitation()} className="text-sm text-[#1e4d3a] underline underline-offset-2">{t.share}</button>
                      ) : null}
                      <button type="button" disabled={busy !== null} onClick={() => void run(invitation.invitationId, `${base}/invitations/${encodeURIComponent(invitation.invitationId)}`)} className="text-sm text-[#1e4d3a] underline underline-offset-2">{t.revoke}</button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {!owner ? (
            <section className="mt-6">
              {confirming === "leave" ? (
                <>
                  <p className="text-sm leading-6 text-[#3e6274]">{t.leaveConfirm}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button type="button" disabled={busy !== null} onClick={() => void run("leave", `${base}/members/me`, () => window.location.assign("/my/pets"))} className="st-btn st-btn-forest min-h-11 text-sm">{t.leave}</button>
                    <button type="button" onClick={() => setConfirming(null)} className="st-btn st-btn-quiet min-h-11 text-sm">{t.back}</button>
                  </div>
                </>
              ) : (
                <button type="button" onClick={() => setConfirming("leave")} className="st-btn st-btn-quiet w-full">{t.leave}</button>
              )}
            </section>
          ) : null}
        </>
      ) : null}
      </main>
      <StoryTabbar current="memories" {...storyTabProps(tabs, pet.petId, true, tabStatus(pet.lifeStatus))} />
      {inviteOpen && inviteLink ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1c2c25]/40 sm:items-center sm:p-4">
          <button type="button" aria-label={t.close} onClick={closeInvitation} className="absolute inset-0 cursor-default" />
          <section role="dialog" aria-modal="true" aria-labelledby="family-invite-title" className="relative z-10 w-full max-w-md rounded-t-[24px] bg-[color:var(--st-card)] px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-5 shadow-[0_16px_48px_rgba(31,47,39,.22)] sm:rounded-[22px] sm:pb-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="family-invite-title" className="st-headline text-xl text-[#163e2e]">{t.inviteTitle}</h2>
                <p className="mt-1 text-xs text-[color:var(--st-text-soft)]">{t.inviteBody}</p>
              </div>
              <button type="button" aria-label={t.close} onClick={closeInvitation} className="flex size-8 shrink-0 items-center justify-center rounded-full text-[#45634b] hover:bg-[color:var(--st-beige)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#45634b]">
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" /></svg>
              </button>
            </div>
            {inviteExpiresAt ? <p className="mt-2 text-xs text-[color:var(--st-text-soft)]">{t.expires} {formatDate(inviteExpiresAt, locale)}</p> : null}
            {inviteNotice ? <p role="status" className="mt-2 break-all text-xs text-[#3e6274]">{inviteNotice}</p> : null}
            <div className="mt-4 grid gap-2">
              <button type="button" onClick={() => void shareInvitation()} className="st-btn st-btn-forest min-h-11 w-full text-sm">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="mr-2 inline size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V3m0 0L7.5 7.5M12 3l4.5 4.5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
                {t.share}
              </button>
              <button type="button" onClick={() => void copyInvitation()} className="st-btn st-btn-quiet min-h-11 w-full text-sm">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="mr-2 inline size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
                {t.copy}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

/** /family/join: a signed-in person accepts a link with the name their family will see. */
export function FamilyJoinScreen({
  token,
  preview,
  defaultName = null,
}: {
  token: string | null;
  /** The account name from Settings, offered as the name family will see. */
  defaultName?: string | null;
  preview: { status: "valid"; petName: string } | { status: "already_member"; next: string } | { status: "invalid" } | { status: "not_ready" };
}) {
  const { t } = useFamilyCopy();
  const [name, setName] = useState(defaultName ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (preview.status === "already_member") {
    return <FlowNote signedIn showTabs={false} title={t.joinTitle} body={t.alreadyMember} links={[{ href: preview.next, label: t.openPet }]} />;
  }
  if (preview.status !== "valid" || !token) {
    return <FlowNote signedIn showTabs={false} title={t.joinTitle} body={preview.status === "not_ready" ? t.notReady : t.joinInvalid} links={[{ href: "/dashboard", label: t.home }]} />;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const displayName = parseDisplayName(name);
    if (!displayName) {
      setNotice(t.joinNameInvalid);
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/family/join", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, displayName }),
      });
      const body = (await response.json().catch(() => null)) as { next?: string; error?: string } | null;
      if (!response.ok || !body?.next) {
        setNotice(errorText(body?.error, t));
        setBusy(false);
        return;
      }
      // Replace, so the link with its token leaves the browser history.
      window.location.replace(body.next);
    } catch {
      setNotice(t.failed);
      setBusy(false);
    }
  }

  return (
    <FlowNote signedIn showTabs={false} title={t.joinTitle} body={fill(t.joinBody, { NAME: preview.petName })} links={[]}>
      <form onSubmit={(event) => void submit(event)} className="mt-4 grid gap-2">
        <label htmlFor="family-display-name" className="text-sm font-medium text-[#1e4d3a]">{t.joinName}</label>
        <input
          id="family-display-name"
          name="displayName"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={DISPLAY_NAME_MAX}
          autoComplete="nickname"
          required
          className="st-field !h-10 !px-3 !py-2 !text-sm !leading-5"
          aria-describedby="family-display-name-hint"
        />
        <p id="family-display-name-hint" className="text-xs text-[color:var(--st-text-soft)]">{t.joinNameHint}</p>
        <button type="submit" disabled={busy} className="st-btn st-btn-forest mt-2 w-full">{busy ? t.joining : t.join}</button>
      </form>
      {notice ? <p role="status" className="mt-3 text-sm leading-6 text-[#3e6274]">{notice}</p> : null}
    </FlowNote>
  );
}

/** Create tab on a shared pet: letters and Polaroids are the owner's. */
export function SharedPetOwnerOnly({ pet }: { pet: FamilyPet }) {
  const { t } = useFamilyCopy();
  return (
    <FlowNote signedIn tab="create" petId={pet.petId} lifeStatus={tabStatus(pet.lifeStatus)} title={pet.petName} body={t.sharedPetOwnerOnly} links={[{ href: sharedPetHomePath(pet.petId, pet.lifeStatus), label: t.openPet }]} />
  );
}
