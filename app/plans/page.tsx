import type { Metadata } from "next";
import { SubscriptionExperienceBoundary } from "@/components/subscription-experience";

export const metadata: Metadata = { title: "Compare Plans | SoulTrace" };

export default function PlansPage() {
  return <SubscriptionExperienceBoundary screen="plans" />;
}
