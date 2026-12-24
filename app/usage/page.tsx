import type { Metadata } from "next";
import { SubscriptionExperienceBoundary } from "@/components/subscription-experience";

export const metadata: Metadata = { title: "Free Usage | SoulTrace" };

export default function UsagePage() {
  return <SubscriptionExperienceBoundary screen="usage" />;
}
