import type { Metadata } from "next";
import { SubscriptionExperienceBoundary } from "@/components/subscription-experience";

export const metadata: Metadata = { title: "Premium Features | SoulTrace" };

export default function PremiumPage() {
  return <SubscriptionExperienceBoundary screen="premium" />;
}
