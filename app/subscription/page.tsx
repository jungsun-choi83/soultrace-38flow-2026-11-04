import type { Metadata } from "next";
import { SubscriptionExperienceBoundary } from "@/components/subscription-experience";

export const metadata: Metadata = { title: "Subscription & Usage | SoulTrace" };

export default function SubscriptionPage() {
  return <SubscriptionExperienceBoundary screen="subscription" />;
}
