"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, type MouseEvent, type ReactNode } from "react";

import { backHrefFrom, backNavigationMode, backRouteKey, withBack } from "@/lib/back-link";

/*
 * Reading the address (useSearchParams) inside a prerendered page needs a Suspense
 * boundary. The shared pieces below (StoryBackArrow, BackFromUrlLink, WithBackLink)
 * carry their own boundary, whose fallback is the plain link, so any screen can use
 * them. The hooks are for screens that already render per request.
 */

/** The path of the screen being shown (no hash), for `back` values and self-checks. */
export function useHereHref(): string {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return search ? `${pathname}?${search}` : pathname;
}

/** Adds `back` = this screen to a link that opens another feature. */
export function useWithBack(): (href: string) => string {
  const here = useHereHref();
  return useCallback((href: string) => withBack(href, here), [here]);
}

/**
 * Where this screen's back goes: the `back` it was opened with (when safe and not
 * this screen), else `fallback`.
 */
export function useBackHref(fallback: string): string {
  const searchParams = useSearchParams();
  const here = useHereHref();
  return backHrefFrom(searchParams, fallback, here);
}

/** Keeps the `back` this screen was opened with on a link to a sibling view of the same feature. */
export function useKeepBack(): (href: string) => string {
  const searchParams = useSearchParams();
  const back = searchParams.getAll("back").length === 1 ? searchParams.get("back") : null;
  return useCallback((href: string) => withBack(href, back), [back]);
}

type NavigationEntryLike = { url: string | null; key: string };
type NavigationLike = {
  currentEntry?: { index: number } | null;
  entries?: () => NavigationEntryLike[];
  traverseTo?: (key: string) => { finished: Promise<unknown> };
};

function browserNavigation(): NavigationLike | undefined {
  return (window as Window & { navigation?: NavigationLike }).navigation;
}

function inAppPath(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.origin === window.location.origin ? `${parsed.pathname}${parsed.search}${parsed.hash}` : null;
  } catch {
    return null;
  }
}

/** The in-app path of the history entry just before this one, when the browser can tell. */
export function previousEntryPath(): string | null {
  const navigation = browserNavigation();
  const index = navigation?.currentEntry?.index;
  if (!navigation?.entries || typeof index !== "number" || index < 1) return null;
  return inAppPath(navigation.entries()[index - 1]?.url);
}

/**
 * Goes back through history to the latest earlier entry showing `target` (its `back`
 * aside), then replaces that entry with `replacement`: the screens in between drop out
 * of the way back, so nothing bounces. Without such an entry (or the Navigation API),
 * just replaces this entry.
 */
export async function returnToEntryThenReplace(target: string, replacement: string, replace: (href: string) => void): Promise<void> {
  const navigation = browserNavigation();
  const index = navigation?.currentEntry?.index;
  const targetKey = backRouteKey(target);
  if (navigation?.entries && navigation.traverseTo && typeof index === "number" && targetKey) {
    const entries = navigation.entries();
    for (let i = index - 1; i >= 0; i--) {
      const path = inAppPath(entries[i]?.url);
      if (path && backRouteKey(path) === targetKey) {
        try {
          await navigation.traverseTo(entries[i].key).finished;
          replace(replacement);
          return;
        } catch {
          break;
        }
      }
    }
  }
  replace(replacement);
}

/**
 * A back control that never piles up history: when the entry before this one is
 * the target it steps back; otherwise it replaces this entry with the target.
 * `confirmLeave` may stop the move (unsaved work).
 */
export function BackNavLink({
  href,
  className,
  ariaLabel,
  confirmLeave,
  children,
}: {
  href: string;
  className?: string;
  ariaLabel?: string;
  confirmLeave?: () => boolean;
  children: ReactNode;
}) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (confirmLeave && !confirmLeave()) {
      event.preventDefault();
      return;
    }
    if (backNavigationMode(href, previousEntryPath()) === "history") {
      event.preventDefault();
      window.history.back();
    }
  }
  return (
    <Link href={href} replace onClick={onClick} aria-label={ariaLabel} className={className}>
      {children}
    </Link>
  );
}

type BackFromUrlProps = {
  fallback: string;
  className?: string;
  ariaLabel?: string;
  confirmLeave?: () => boolean;
  children: ReactNode;
};

function BackFromUrlInner({ fallback, ...rest }: BackFromUrlProps) {
  const href = useBackHref(fallback);
  return <BackNavLink href={href} {...rest} />;
}

/** A back control that follows the `back` this screen was opened with, else `fallback`. */
export function BackFromUrlLink(props: BackFromUrlProps) {
  const { fallback, ...rest } = props;
  return (
    <Suspense fallback={<BackNavLink href={fallback} {...rest} />}>
      <BackFromUrlInner {...props} />
    </Suspense>
  );
}

export const STORY_BACK_ARROW_CLASS = "inline-flex min-h-11 items-center text-lg text-[#3e6554]";

/** The existing small ← arrow, following `back` with a pet-aware fallback. */
export function StoryBackArrow({ fallback, label, confirmLeave }: { fallback: string; label: string; confirmLeave?: () => boolean }) {
  return (
    <BackFromUrlLink fallback={fallback} ariaLabel={label} className={STORY_BACK_ARROW_CLASS} confirmLeave={confirmLeave}>
      ←
    </BackFromUrlLink>
  );
}

type WithBackLinkProps = { href: string; className?: string; ariaLabel?: string; children: ReactNode };

function WithBackLinkInner({ href, className, ariaLabel, children }: WithBackLinkProps) {
  const withBackHere = useWithBack();
  return <Link href={withBackHere(href)} aria-label={ariaLabel} className={className}>{children}</Link>;
}

/** A forward link that tells the opened screen how to come back here. */
export function WithBackLink(props: WithBackLinkProps) {
  const { href, className, ariaLabel, children } = props;
  return (
    <Suspense fallback={<Link href={href} aria-label={ariaLabel} className={className}>{children}</Link>}>
      <WithBackLinkInner {...props} />
    </Suspense>
  );
}
