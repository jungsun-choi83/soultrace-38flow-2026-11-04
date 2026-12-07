"use client";

import { useLocale } from "@/components/locale-provider";
import { TabIcon } from "@/components/storybook/story-tabbar";
import type { StoryTab } from "@/lib/story-tabs";
import { petFirstCopy } from "@/lib/storybook-copy";
import { usePathname } from "next/navigation";

const TABS: StoryTab[] = ["home", "memories", "create", "pet"];
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** The tab the destination screen highlights, or null when that screen has no tab bar. */
function tabForPath(pathname: string): StoryTab | null {
  if (/^\/dashboard\/(living|memorial)\/?$/.test(pathname)) return "home";
  if (/^\/memories\/?$/.test(pathname)) return "memories";
  if (/^\/create\/?$/.test(pathname)) return "create";
  if (/^\/my\/pets\/?$/.test(pathname) || new RegExp(`^/my/pets/${UUID}/?$`, "i").test(pathname)) return "pet";
  if (new RegExp(`^/my/pets/${UUID}/memories/?$`, "i").test(pathname)) return "memories";
  return null;
}

/**
 * Shown the moment a link is tapped, while the next screen is prepared on the server.
 * It keeps the page background and tab bar in place so the screen does not jump, and
 * adds no new text. The tab bar here is a still picture; the real one replaces it.
 */
export function RouteLoading({ variant = "cards" }: { variant?: "cards" | "folders" }) {
  const { lang } = useLocale();
  const pathname = usePathname();
  const current = tabForPath(pathname ?? "");
  const labels = petFirstCopy(lang).tabs;
  const block = "rounded-[20px] bg-[#f6ebe3] motion-safe:animate-pulse";

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={`flex min-h-[100svh] flex-col ${pathname?.startsWith("/create") ? "bg-[#f6ebe3]" : "bg-[#e7f0f4]"}`}
    >
      <main className="mx-auto w-full max-w-xl flex-1 px-5 pb-8 pt-5" aria-hidden="true">
        <div className="size-11 rounded-full bg-[#f6ebe3] motion-safe:animate-pulse" />
        <div className="mt-4 h-8 w-40 rounded-full bg-[#f6ebe3] motion-safe:animate-pulse" />
        {variant === "folders" ? (
          <div className="mt-10 grid grid-cols-2 gap-x-4 gap-y-8">
            {[0, 1, 2, 3].map((key) => (
              <div key={key}>
                <div className={`aspect-[5/4] ${block}`} />
                <div className="mt-3 h-4 w-16 rounded-full bg-[#f6ebe3] motion-safe:animate-pulse" />
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3">
            <div className={`col-span-2 h-28 ${block}`} />
            <div className={`aspect-[169/280] ${block}`} />
            <div className={`h-44 ${block}`} />
          </div>
        )}
      </main>
      {current ? (
        <div className="st-tabbar" aria-hidden="true">
          <div className="mx-auto grid max-w-xl grid-cols-4 gap-0.5 px-1 py-1">
            {TABS.map((tab) => (
              <span key={tab} aria-current={current === tab ? "page" : undefined} className="st-tab relative z-[1]">
                <TabIcon tab={tab} />
                <span>{labels[tab]}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
