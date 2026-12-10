"use client";

import { useLocale } from "@/components/locale-provider";
import { ACCOUNT_NAME_COPY, accountNameInput } from "@/lib/account-name";
import { DISPLAY_NAME_MAX } from "@/lib/pet-family";
import { storyTabProps } from "@/components/pet-first-home";
import { StoryBrandHeader, UiuxHero } from "@/components/storybook/story-chrome";
import { useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import { petFirstCopy } from "@/lib/storybook-copy";
import { clearRememberedPetCookie } from "@/lib/remembered-pet";
import { browserSessionStorage, clearCollarSession, type SessionStorageLike } from "@/lib/collar-session-store";
import { collarArchivePhotoStorageKey, collarConfigStorageKey, collarPhotoStorageKey } from "@/lib/collar-config";
import { collarContactStorageKey } from "@/lib/collar-contact";
import { createAccountRecordsImage } from "@/lib/account-record-image";
import { storyHomeHref } from "@/lib/story-tabs";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { createSupabaseBrowserAuthClient } from "@/lib/supabase-auth-browser";
import { UIUX_ROOM_ART } from "@/lib/uiux-art";
import Link from "next/link";
import { useState, type FormEvent } from "react";

export function AccountSettings({
  email,
  petId,
  lifeStatus = null,
  familyHref = null,
  accountName = { available: false },
}: {
  email: string | null;
  petId: string | null;
  lifeStatus?: LifeStatus | null;
  /** Family management for the selected pet, once family sharing is available. */
  familyHref?: string | null;
  /** The account name shown to family; the row appears once the migration is applied. */
  accountName?: { available: true; name: string | null } | { available: false };
}) {
  const { lang } = useLocale();
  const copy = petFirstCopy(lang);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deletePhrase, setDeletePhrase] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const withBack = useWithBack();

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
      const file = await createAccountRecordsImage(exported as Parameters<typeof createAccountRecordsImage>[0], lang === "ko" ? "ko" : "en");
      if (!file.size) throw new Error("empty_export");
      const objectUrl = URL.createObjectURL(file);
      const download = document.createElement("a");
      download.href = objectUrl;
      const date = new Date().toISOString().slice(0, 10);
      download.download = `soultrace-records-${date}.png`;
      document.body.appendChild(download);
      download.click();
      download.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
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

  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${lang === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-8 pt-5 sm:pt-8">
        <StoryBrandHeader backHref={storyHomeHref(petId ?? null, true, lifeStatus ?? null)} homeHref={storyHomeHref(petId ?? null, true, lifeStatus ?? null)} />
        <UiuxHero src={UIUX_ROOM_ART} title={copy.settingsLead} body={copy.settingsBody} />

        <h2 className="st-headline mt-8 text-xl">{copy.settingsAccount}</h2>
        <ul className="mt-3 grid gap-2">
          <SettingsRow label={copy.accountLogin} value={email || "—"} />
          {accountName.available ? <AccountNameRow initialName={accountName.name} /> : null}
          <SettingsRow label={copy.settingsPrivacy} value={copy.settingsPrivacyValue} />
          {familyHref ? <SettingsRow label={copy.settingsFamily} href={withBack(familyHref)} /> : <SettingsRow label={copy.settingsFamily} soon={copy.soon} />}
          <SettingsRow label={copy.settingsPremium} soon={copy.soon} />
        </ul>

        <h2 className="st-headline mt-8 text-xl">{copy.settingsAlerts}</h2>
        <ul className="mt-3 grid gap-2">
          <SettingsRow label={copy.settingsNotifyMonthly} value={copy.off} />
          <SettingsRow label={copy.settingsNotifyMemorial} value={copy.off} />
        </ul>

        <h2 className="st-headline mt-8 text-xl">{copy.settingsMine}</h2>
        <ul className="mt-3 grid gap-2">
          <li>
            <button type="button" disabled={exportBusy} aria-busy={exportBusy} onClick={() => void downloadRecords()} className="st-card flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left disabled:opacity-60">
              <span className="text-sm">{copy.settingsExport}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs text-[color:var(--st-text-soft)]">
                {exportBusy ? copy.settingsExportPreparing : <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3" strokeLinecap="round" strokeLinejoin="round" /></svg>}
              </span>
            </button>
            {exportError ? <p role="alert" className="mt-2 px-1 text-xs text-[#9b5b42]">{copy.settingsExportFailed}</p> : null}
          </li>
          <li className="st-card overflow-hidden">
            <button
              type="button"
              aria-expanded={deleteOpen}
              onClick={() => { setDeleteOpen((open) => !open); setDeleteError(false); }}
              className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm text-[#8b463b]"
            >
              <span>{copy.settingsDelete}</span>
              <svg aria-hidden="true" viewBox="0 0 20 20" className={`size-4 shrink-0 transition-transform ${deleteOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            {deleteOpen ? (
              <div className="grid gap-3 border-t border-[#dfd4c5] px-4 py-4">
                <p className="text-sm leading-relaxed text-[color:var(--st-text-soft)]">{copy.settingsDeleteBody}</p>
                <label className="grid gap-1.5 text-xs font-semibold" htmlFor="delete-account-email">{copy.settingsDeleteEmail}
                  <input id="delete-account-email" type="email" autoComplete="email" value={deleteEmail} onChange={(event) => setDeleteEmail(event.target.value)} disabled={deleteBusy} className="min-h-11 w-full rounded-xl border border-[#cdbba3] bg-[#fffaf3] px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#45634b]" />
                </label>
                <label className="grid gap-1.5 text-xs font-semibold" htmlFor="delete-account-confirmation">{copy.settingsDeleteType}
                  <input id="delete-account-confirmation" type="text" autoComplete="off" value={deletePhrase} onChange={(event) => setDeletePhrase(event.target.value)} disabled={deleteBusy} className="min-h-11 w-full rounded-xl border border-[#cdbba3] bg-[#fffaf3] px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-[#45634b]" />
                </label>
                {deleteError ? <p role="alert" className="text-xs text-[#9b4335]">{copy.settingsDeleteFailed}</p> : null}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={deleteBusy} onClick={() => { setDeleteOpen(false); setDeleteEmail(""); setDeletePhrase(""); setDeleteError(false); }} className="st-btn st-btn-quiet w-full">{copy.settingsDeleteCancel}</button>
                  <button type="button" disabled={!deleteReady || deleteBusy} onClick={() => void deleteAccount()} className="st-btn w-full border border-[#9b4335] bg-[#9b4335] text-white disabled:opacity-50">{deleteBusy ? copy.settingsDeleteBusy : copy.settingsDeleteConfirm}</button>
                </div>
              </div>
            ) : null}
          </li>
        </ul>

        <section className="st-card mt-6 px-5 py-5">
          <p className="st-eyebrow">{copy.accountEmail}</p>
          <p className="mt-2 break-all text-sm">{email || "—"}</p>
        </section>
        <p className="mt-4 text-sm text-[color:var(--st-text-soft)]">{copy.settingsTagline}</p>

        <div className="mt-6 grid gap-3">
          <Link href="/privacy-policy" className="st-btn st-btn-quiet w-full">{copy.privacyLink}</Link>
          <Link href="/terms-of-service" className="st-btn st-btn-quiet w-full">{copy.termsLink}</Link>
          <button type="button" disabled={busy} onClick={() => void signOut()} className="st-btn st-btn-forest w-full">
            {busy ? copy.signingOut : copy.signOut}
          </button>
        </div>
      </main>
      <StoryTabbar current="pet" {...storyTabProps(copy, petId, true, lifeStatus)} />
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
      <li className="st-card px-4 py-3">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <span className="text-sm">{t.label}</span>
          <span className="flex min-w-0 items-center gap-3">
            <span className="max-w-[40vw] truncate text-right text-xs text-[color:var(--st-text-soft)]">{name ?? t.notSet}</span>
            <button type="button" onClick={() => { setDraft(name ?? ""); setNotice(null); setEditing(true); }} className="shrink-0 text-xs font-semibold text-[#1e4d3a] underline underline-offset-4">
              {t.edit}
            </button>
          </span>
        </div>
        <p className="mt-1 text-xs text-[color:var(--st-text-soft)]">{t.hint}</p>
        {notice ? <p role="status" className="mt-1 text-xs text-[#3e6274]">{notice}</p> : null}
      </li>
    );
  }

  return (
    <li className="st-card px-4 py-3">
      <form onSubmit={(event) => void save(event)} className="grid gap-2">
        <label htmlFor="account-display-name" className="text-sm">{t.label}</label>
        <input
          id="account-display-name"
          name="displayName"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={DISPLAY_NAME_MAX}
          autoComplete="nickname"
          placeholder={t.placeholder}
          className="st-field"
          aria-describedby="account-display-name-hint"
          autoFocus
        />
        <p id="account-display-name-hint" className="text-xs text-[color:var(--st-text-soft)]">{t.hint}</p>
        {notice ? <p role="status" className="text-xs text-[#3e6274]">{notice}</p> : null}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => { setEditing(false); setNotice(null); }} disabled={busy} className="st-btn st-btn-quiet w-full">{t.cancel}</button>
          <button type="submit" disabled={busy} className="st-btn st-btn-forest w-full">{busy ? t.saving : t.save}</button>
        </div>
      </form>
    </li>
  );
}

function SettingsRow({ label, value, soon, href }: { label: string; value?: string; soon?: string; href?: string }) {
  if (href) {
    return (
      <li>
        <Link href={href} className="st-card flex min-h-14 items-center justify-between gap-3 px-4 py-3">
          <span className="text-sm">{label}</span>
          <span aria-hidden="true" className="text-[#cbb58e]">›</span>
        </Link>
      </li>
    );
  }
  return (
    <li className="st-card flex min-h-14 items-center justify-between gap-3 px-4 py-3">
      <span className="text-sm">{label}</span>
      {soon ? <span className="rounded-full bg-[color:var(--st-beige)] px-2.5 py-1 text-xs">{soon}</span> : null}
      {value ? <span className="max-w-[50%] truncate text-right text-xs text-[color:var(--st-text-soft)]">{value}</span> : null}
    </li>
  );
}
