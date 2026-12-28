import { notFound } from "next/navigation";

import { WelcomeBack, type WelcomePet } from "@/components/welcome-back";

export const dynamic = "force-dynamic";

/** Living and memorial samples: short, long and unbroken names; with, without and with a broken photo. */
const SAMPLES: Omit<WelcomePet, "petId">[] = [
  { petName: "Bori", lifeStatus: "living", avatarUrl: "/homepage/pets/gallery-dog.png" },
  { petName: "별처럼 반짝이는 우리 집 막내 보리", lifeStatus: "memorial", avatarUrl: "/homepage/pets/gallery-cat.png" },
  { petName: "Luna", lifeStatus: "memorial", avatarUrl: "/missing-profile-test.jpg" },
  { petName: "Sir Bartholomew Fluffington the Third", lifeStatus: "living", avatarUrl: null },
  { petName: "Mochi", lifeStatus: "memorial", avatarUrl: null },
  { petName: "Maximilianvonwaldhausen", lifeStatus: "living", avatarUrl: "/homepage/pets/gallery-rabbit.png" },
];

/** Temporary Phase 0.2 preview with sample pets (?count=2 to 10, ?name=, ?remembered=1). Development only. */
export default async function WelcomePreviewPage({ searchParams }: { searchParams: Promise<{ name?: string; count?: string; remembered?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { name, count, remembered } = await searchParams;
  const total = Math.min(10, Math.max(2, Number(count) || 4));
  const pets = Array.from({ length: total }, (_, index) => ({
    ...SAMPLES[index % SAMPLES.length],
    petId: `${String(index + 1).padStart(8, "0")}-1111-4111-8111-111111111111`,
  }));
  return <WelcomeBack displayName={name} pets={pets} remembered={remembered === "1"} />;
}
