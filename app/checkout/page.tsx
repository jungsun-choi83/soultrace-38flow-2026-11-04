import type { Metadata } from "next";
import { SubscriptionExperienceBoundary } from "@/components/subscription-experience";

export const metadata: Metadata = { title: "Checkout | SoulTrace" };

export default function CheckoutPage() {
  return <SubscriptionExperienceBoundary screen="checkout" />;
}
