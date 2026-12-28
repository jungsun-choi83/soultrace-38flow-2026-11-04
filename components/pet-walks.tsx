"use client";

import { useCallback, useEffect, useState } from "react";

import { FlowNote } from "@/components/flow-note";
import { useKeepBack, useWithBack } from "@/components/storybook/story-back";
import { petHomeHref } from "@/lib/entry-branch";
import { useLocale } from "@/components/locale-provider";
import { PetContextSelector } from "@/components/pet-context-selector";
import { petFirstCopy } from "@/lib/storybook-copy";
import type { WalkPageProps } from "@/lib/pet-walks-page";
import {
  clockOffsetMs,
  elapsedWalkSeconds,
  formatWalkClock,
  formatWalkDuration,
  secondsBetween,
  WALK_COPY,
  walkPagePath,
  type PetWalk,
  type PetWalkState,
  type WalkActivityResult,
  type WalkCopy,
} from "@/lib/pet-walks";
import { ACTIVITY_CLASSIFICATION_VALIDATED } from "@/lib/collar-protocol";

type Page = "history" | "start";

export function PetWalksScreen({ page, data }: { page: Page; data: WalkPageProps }) {
  const { lang } = useLocale();
  const locale = lang === "en" ? "en" : "ko";
  const t = WALK_COPY[locale];
  const title = page === "start" ? t.startTitle : t.historyTitle;

  if (data.status === "no_pet") {
    return <FlowNote lifeStatus="living" tab="pet" signedIn backHref="/dashboard" title={title} body={t.noPet} links={[{ href: "/my/pets/new?status=living", label: t.addPet }]} />;
  }
  if (data.status === "unavailable") {
    return <FlowNote lifeStatus="living" tab="pet" signedIn backHref="/dashboard" title={title} body={t.failed} links={[{ href: "/my/device", label: t.collarHome }]} />;
  }
  return <WalkControls key={data.pet.petId} page={page} data={data} locale={locale} t={t} title={title} />;
}

function WalkControls({
  page,
  data,
  locale,
  t,
  title,
}: {
  page: Page;
  data: Extract<WalkPageProps, { pet: unknown }>;
  locale: "ko" | "en";
  t: WalkCopy;
  title: string;
}) {
  const { pet, pets, viewerUserId } = data;
  const tabs = petFirstCopy(locale);
  const withBack = useWithBack();
  const keepBack = useKeepBack();
  const living = pet.lifeStatus === "living";
  const [state, setState] = useState<PetWalkState | null>(data.state);
  const [busy, setBusy] = useState<"start" | "end" | null>(null);
  const [notice, setNotice] = useState<string | null>(
    data.status === "not_ready" ? t.notReady : data.status === "load_failed" ? t.failed : null,
  );
  // Browser clock minus server clock; ticks the running walk on server time.
  const [offsetMs, setOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const applyState = useCallback((next: PetWalkState) => {
    setOffsetMs(clockOffsetMs(next.serverNow, Date.now()));
    setState(next);
  }, []);

  // Keep the screen in step with the server: another tab or device may have
  // started or ended this pet's walk while this one was in the background.
  const reload = useCallback(async () => {
    const response = await fetch(`/api/my/pets/${encodeURIComponent(pet.petId)}/walks`, { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const next = (await response.json().catch(() => null)) as PetWalkState | null;
    if (next && Array.isArray(next.history)) applyState(next);
  }, [pet.petId, applyState]);

  // The first render uses the server's own reading; the clock then ticks here.
  useEffect(() => {
    const serverNow = data.state?.serverNow;
    if (!serverNow) return;
    const first = window.setTimeout(() => setOffsetMs(clockOffsetMs(serverNow, Date.now())), 0);
    return () => window.clearTimeout(first);
  }, [data.state?.serverNow]);

  const active = state?.active ?? null;
  const activeWalkId = active?.walkId ?? null;
  useEffect(() => {
    if (!activeWalkId) return;
    const tick = () => setNowMs(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [activeWalkId]);

  useEffect(() => {
    if (data.status !== "ready") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [data.status, reload]);

  async function change(kind: "start" | "end") {
    if (busy) return;
    if (kind === "end" && !active) return;
    setBusy(kind);
    setNotice(null);
    const url = kind === "start"
      ? `/api/my/pets/${encodeURIComponent(pet.petId)}/walks`
      : `/api/my/pets/${encodeURIComponent(pet.petId)}/walks/${encodeURIComponent(active!.walkId)}/end`;
    try {
      const response = await fetch(url, { method: "POST", cache: "no-store" });
      const body = (await response.json().catch(() => null)) as
        | { walk?: PetWalk; alreadyActive?: boolean; serverNow?: string; error?: string }
        | null;
      if (!response.ok || !body?.walk) {
        setNotice(body?.error === "walks_unavailable" ? t.notReady : body?.error === "not_living" ? t.livingOnly : t.failed);
        await reload();
        return;
      }
      const walk = body.walk;
      const serverNow = body.serverNow ?? new Date().toISOString();
      const history = state?.history ?? [];
      applyState(kind === "start"
        ? { active: walk, history, serverNow }
        : { active: null, history: [walk, ...history.filter((item) => item.walkId !== walk.walkId)], serverNow });
      if (kind === "start" && body.alreadyActive) setNotice(t.alreadyActive);
    } catch {
      setNotice(t.failed);
    } finally {
      setBusy(null);
    }
  }

  const elapsed = active
    ? nowMs === null
      ? secondsBetween(active.startedAt, state?.serverNow ?? active.startedAt)
      : elapsedWalkSeconds(active.startedAt, nowMs, offsetMs)
    : 0;
  const canChange = data.status === "ready";
  const links: { href: string; label: string }[] = [
    page === "start"
      // History and start are two views of one feature: they share the way back.
      ? { href: keepBack(walkPagePath(pet.petId, "history")), label: t.openHistory }
      : { href: keepBack(walkPagePath(pet.petId, "start")), label: t.openWalk },
    // Collar settings are owner-only.
    ...(pet.access === "family" ? [] : [{ href: withBack(`/my/device?pet=${encodeURIComponent(pet.petId)}`), label: t.collarHome }]),
  ];

  return (
    <FlowNote lifeStatus={pet.lifeStatus} tab="pet" signedIn petId={pet.petId} backHref={petHomeHref(pet.petId, pet.lifeStatus)} title={title} body={living ? t.intro : t.livingOnly} links={links}>
      <div className="mt-4">
        <PetContextSelector
          pets={pets}
          selectedPetId={pet.petId}
          statusLabels={{ living: tabs.living, memorial: tabs.memorial, unspecified: tabs.unspecified }}
          selectedLabel={locale === "en" ? "Current pet" : "현재 아이"}
          manageLabel={locale === "en" ? "Manage pets" : "반려동물 관리"}
          manageHref={`/my/pets?pet=${encodeURIComponent(pet.petId)}`}
          hrefFor={(item) => item.lifeStatus === "living" ? walkPagePath(item.petId, page) : petHomeHref(item.petId, item.lifeStatus)}
        />
      </div>

      {active ? (
        <section aria-live="polite" className="st-card mt-4 px-5 py-4">
          <p className="text-sm font-medium text-[#1e4d3a]">{t.activeTitle}</p>
          <p className="mt-1 text-[2.4rem] font-semibold leading-none tracking-[-0.04em] text-[#1e4d3a] tabular-nums">{formatWalkClock(elapsed)}</p>
          <p className="mt-2 text-xs leading-5 text-[color:var(--st-text-soft)]">
            {t.activeSince} {formatWalkTime(active.startedAt, locale)} · {t.startedBy} {starterLabel(active, viewerUserId, t)}
          </p>
          <button type="button" onClick={() => void change("end")} disabled={!canChange || busy !== null} className="st-btn st-btn-forest mt-4 w-full">
            {busy === "end" ? t.ending : t.end}
          </button>
        </section>
      ) : living ? (
        <button type="button" onClick={() => void change("start")} disabled={!canChange || busy !== null} className="st-btn st-btn-forest mt-4 w-full">
          {busy === "start" ? t.starting : t.start}
        </button>
      ) : null}

      {notice ? <p role="status" className="mt-3 text-sm leading-6 text-[#3e6274]">{notice}</p> : null}

      {page === "history" || (state?.history.length ?? 0) > 0 ? (
        <WalkHistory walks={page === "history" ? state?.history ?? [] : (state?.history ?? []).slice(0, 3)} viewerUserId={viewerUserId} locale={locale} t={t} />
      ) : null}
    </FlowNote>
  );
}

function WalkHistory({ walks, viewerUserId, locale, t }: { walks: PetWalk[]; viewerUserId: string; locale: "ko" | "en"; t: WalkCopy }) {
  return (
    <section className="mt-6">
      <h2 className="st-headline text-xl text-[#163e2e]">{t.history}</h2>
      {walks.length === 0 ? (
        <p className="mt-2 text-sm leading-6 text-[#3e6274]">{t.historyEmpty}</p>
      ) : (
        <ul className="mt-3 grid gap-2">
          {walks.map((walk) => (
            <li key={walk.walkId} className="st-card px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-[#1e4d3a]">{formatWalkTime(walk.startedAt, locale)}</span>
                <span className="shrink-0 text-sm font-semibold text-[#1e4d3a]">
                  <span className="sr-only">{t.duration} </span>
                  {formatWalkDuration(walk.durationSeconds ?? 0, locale)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-[color:var(--st-text-soft)]">
                {t.startedBy} {starterLabel(walk, viewerUserId, t)} · {syncLabel(walk, t)}
              </p>
              {walk.activity ? <WalkActivityLines walk={walk} activity={walk.activity} locale={locale} t={t} /> : null}
            </li>
          ))}
        </ul>
      )}
      {walks.some((walk) => walk.activitySyncStatus === "pending") ? (
        <p className="mt-3 text-xs leading-5 text-[color:var(--st-text-soft)]">{t.pendingNote}</p>
      ) : null}
      {walks.some((walk) => walk.activitySyncStatus === "partial") ? (
        <p className="mt-2 text-xs leading-5 text-[color:var(--st-text-soft)]">{t.partialNote}</p>
      ) : null}
      {walks.some((walk) => walk.activity) && !ACTIVITY_CLASSIFICATION_VALIDATED ? (
        <p className="mt-2 text-xs leading-5 text-[color:var(--st-text-soft)]">{t.classificationNote}</p>
      ) : null}
    </section>
  );
}

// The server names who started each walk; account ids never reach the browser.
function starterLabel(walk: PetWalk, _viewerUserId: string, t: WalkCopy): string {
  const person = walk.startedBy;
  if (!person) return t.familyMember;
  if (person.kind === "you") return t.you;
  if (person.kind === "owner") return person.name ? `${person.name} · ${t.owner}` : t.owner;
  if (person.kind === "family") return person.name;
  return t.formerMember;
}

/** Collar results for one walk: only stored measurements, never estimates. */
function WalkActivityLines({ walk, activity, locale, t }: { walk: PetWalk; activity: WalkActivityResult; locale: "ko" | "en"; t: WalkCopy }) {
  const other = activity.stillSeconds + activity.unknownSeconds;
  return (
    <dl className="mt-2 grid gap-1 border-t border-[color:var(--st-card-edge)] pt-2 text-xs">
      <WalkActivityLine label={t.actualWalking} value={formatWalkDuration(activity.walkingSeconds, locale)} />
      <WalkActivityLine label={t.strollerMovement} value={formatWalkDuration(activity.strollerSeconds, locale)} />
      {other > 0 ? <WalkActivityLine label={t.otherActivity} value={formatWalkDuration(other, locale)} /> : null}
      <WalkActivityLine label={t.totalOuting} value={formatWalkDuration(walk.durationSeconds ?? 0, locale)} />
    </dl>
  );
}

function WalkActivityLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-[color:var(--st-text-soft)]">{label}</dt>
      <dd className="font-medium text-[#1e4d3a]">{value}</dd>
    </div>
  );
}

function syncLabel(walk: PetWalk, t: WalkCopy): string {
  if (walk.activitySyncStatus === "synced") return t.synced;
  if (walk.activitySyncStatus === "partial") return t.partial;
  if (walk.activitySyncStatus === "unavailable") return t.unavailable;
  return t.pending;
}

// Seoul time on both server and browser, so the first render matches.
function formatWalkTime(iso: string, locale: "ko" | "en"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "ko-KR", {
    timeZone: "Asia/Seoul",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
