"use client";

import { useEffect, useSyncExternalStore } from "react";

import { useLocale } from "@/components/locale-provider";

type Notice = { ko: string; en: string };

const VISIBLE_MS = 6000;
let current: Notice | null = null;
const listeners = new Set<() => void>();

function publish(next: Notice | null) {
  current = next;
  listeners.forEach((listener) => listener());
}

/** Shows a short message that stays through in-app navigation, then goes away by itself. */
export function showNotice(notice: Notice) {
  publish({ ...notice });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Mounted once in the root providers. The live region is always present, so screen
 * readers announce new text politely; it never takes focus or blocks taps.
 */
export function NoticeToast() {
  const { lang } = useLocale();
  const notice = useSyncExternalStore(subscribe, () => current, () => null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => publish(null), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4"
      style={{ bottom: "calc(var(--st-tabbar-height, 4.75rem) + env(safe-area-inset-bottom, 0px) + 0.75rem)" }}
    >
      {notice ? (
        <p className="st-body max-w-sm break-keep rounded-2xl border border-[#E5DFD3] bg-white px-4 py-3 text-center text-sm leading-snug text-[#2F352D] shadow-md">
          {lang === "en" ? notice.en : notice.ko}
        </p>
      ) : null}
    </div>
  );
}
