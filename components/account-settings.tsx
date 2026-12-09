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
import { browserSessionStorage, clearCollarSession } from "@/lib/collar-session-store";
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
  const withBack = useWithBack();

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
          <SettingsRow label={copy.settingsExport} soon={copy.soon} />
          <SettingsRow label={copy.settingsDelete} soon={copy.soon} />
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
