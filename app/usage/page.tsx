import type { Metadata } from "next";
import { SubscriptionExperienceBoundary } from "@/components/subscription-experience";
import { loadPagePetStatus } from "@/lib/page-pet-status";
import type { ServerSearchParams } from "@/lib/search-params";

export const metadata: Metadata = { title: "Free Usage | SoulTrace" };

export default async function UsagePage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  return <SubscriptionExperienceBoundary screen="usage" lifeStatus={await loadPagePetStatus(await searchParams)} />;
}
