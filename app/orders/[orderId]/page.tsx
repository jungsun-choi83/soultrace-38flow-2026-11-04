import type { Metadata } from "next";
import { SubscriptionExperienceBoundary } from "@/components/subscription-experience";

export const metadata: Metadata = { title: "Payment Result | SoulTrace" };

export default function OrderStatusPage() {
  return <SubscriptionExperienceBoundary screen="result" />;
}
