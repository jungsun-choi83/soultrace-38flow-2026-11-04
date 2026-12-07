"use client";

import { useLinkStatus } from "next/link";

/**
 * Marks its tab while the tapped screen is still on its way, so the tab bar can show the
 * tap at once (see `.st-tab:has([data-link-pending])`). It renders nothing visible itself.
 */
export function TabPendingMark() {
  const { pending } = useLinkStatus();
  return <span hidden data-link-pending={pending ? "" : undefined} />;
}
