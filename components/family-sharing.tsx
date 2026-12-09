"use client";

import { useState, type FormEvent } from "react";

import { FlowNote } from "@/components/flow-note";
import { useBackHref, useWithBack } from "@/components/storybook/story-back";
import { useLocale } from "@/components/locale-provider";
import type { LifeStatus } from "@/lib/pet-first-archive";
import {
  DISPLAY_NAME_MAX,
  FAMILY_COPY,
  familyPagePath,
  ownerLabel,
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
  const [state, setState] = useState(overview);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(status === "not_ready" ? t.notReady : status === "unavailable" ? t.failed : null);
  const withBack = useWithBack();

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
      if (after) after();
      else await reload();
    } catch {
      setNotice(t.failed);
    } finally {
      setBusy(null);
    }
  }

  const links = owner
    ? [{ href: withBack(familyPagePath(pet.petId, "invite")), label: t.invite }, { href: withBack(`/my/pets/${encodeURIComponent(pet.petId)}`), label: t.openPet }]
    : [{ href: sharedPetHomePath(pet.petId, pet.lifeStatus), label: t.openPet }];

  return (
    <FlowNote signedIn tab="pet" petId={pet.petId} lifeStatus={tabStatus(pet.lifeStatus)} backHref={settingsPagePath(pet.petId)} title={t.title} body={owner ? t.ownerBody : t.memberBody} links={status === "ready" ? links : [{ href: "/my/pets", label: t.home }]}>
      {notice ? <p role="status" className="mt-3 text-sm leading-6 text-[#3e6274]">{notice}</p> : null}
      {status === "ready" && state ? (
        <>
          <section className="mt-6">
            <h2 className="st-headline text-xl text-[#163e2e]">{t.members}</h2>
            <ul className="mt-3 grid gap-2">
              <li className="st-card px-4 py-3">
                <span className="text-sm font-medium text-[#1e4d3a]">{ownerLabel(state.ownerName, t.owner)}{owner ? ` · ${t.you}` : ""}</span>
              </li>
              {state.members.map((member, index) => {
                const key = member.memberId ?? `member-${index}`;
                return (
                  <li key={key} className="st-card px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-[#1e4d3a]">{member.displayName}{member.isMe ? ` · ${t.you}` : ""}</span>
                        <span className="block text-xs text-[color:var(--st-text-soft)]">{formatDate(member.joinedAt, locale)}</span>
                      </span>
                      {owner && member.memberId && confirming !== key ? (
                        <button type="button" onClick={() => setConfirming(key)} className="st-btn st-btn-quiet min-h-11 shrink-0 px-3 text-xs">{t.remove}</button>
                      ) : null}
                    </div>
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
            {state.members.length === 0 ? <p className="mt-2 text-sm leading-6 text-[#3e6274]">{t.noMembers}</p> : null}
          </section>

          {owner && state.invitations.length > 0 ? (
            <section className="mt-6">
              <h2 className="st-headline text-xl text-[#163e2e]">{t.invitations}</h2>
              <ul className="mt-3 grid gap-2">
                {state.invitations.map((invitation) => (
                  <li key={invitation.invitationId} className="st-card flex items-center justify-between gap-3 px-4 py-3">
                    <span className="text-sm text-[#1e4d3a]">{t.expires} {formatDate(invitation.expiresAt, locale)}</span>
                    <button type="button" disabled={busy !== null} onClick={() => void run(invitation.invitationId, `${base}/invitations/${encodeURIComponent(invitation.invitationId)}`)} className="st-btn st-btn-quiet min-h-11 shrink-0 px-3 text-xs">{t.revoke}</button>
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
    </FlowNote>
  );
}

/** /family/invite: the owner creates one link and sends it with the phone's share sheet or copies it. */
export function FamilyInviteScreen({ pet }: { pet: FamilyPet }) {
  const { t } = useFamilyCopy();
  // The invite screen goes back to the screen that opened it, else the family list.
  const backHref = useBackHref(familyPagePath(pet.petId));
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function create() {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/my/pets/${encodeURIComponent(pet.petId)}/family`, { method: "POST", cache: "no-store" });
      const body = (await response.json().catch(() => null)) as { path?: string; error?: string } | null;
      if (!response.ok || !body?.path) {
        setNotice(errorText(body?.error, t));
        return;
      }
      setLink(new URL(body.path, window.location.origin).toString());
    } catch {
      setNotice(t.failed);
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    if (!link) return;
    const text = fill(t.shareText, { NAME: pet.petName });
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t.inviteTitle, text, url: link });
        return;
      } catch {
        // Closed or unsupported: copying still works.
      }
    }
    await copy();
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setNotice(t.copied);
    } catch {
      setNotice(link);
    }
  }

  return (
    <FlowNote signedIn tab="pet" petId={pet.petId} lifeStatus={tabStatus(pet.lifeStatus)} backHref={familyPagePath(pet.petId)} title={t.inviteTitle} body={t.inviteBody} links={[{ href: backHref, label: t.back }]}>
      {link ? (
        <section className="st-card mt-4 px-5 py-4">
          <p className="text-sm leading-6 text-[#1e4d3a]">{t.linkReady}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void share()} className="st-btn st-btn-forest min-h-11 text-sm">{t.share}</button>
            <button type="button" onClick={() => void copy()} className="st-btn st-btn-quiet min-h-11 text-sm">{t.copy}</button>
          </div>
        </section>
      ) : (
        <button type="button" onClick={() => void create()} disabled={busy} className="st-btn st-btn-forest mt-4 w-full">{busy ? t.creating : t.invite}</button>
      )}
      {notice ? <p role="status" className="mt-3 break-all text-sm leading-6 text-[#3e6274]">{notice}</p> : null}
    </FlowNote>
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
          className="st-field"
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
