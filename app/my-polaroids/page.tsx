import type { Metadata } from "next";

import { redirect } from "next/navigation";
import { hrefWithSearchParams } from "@/lib/search-params";
import type { ServerSearchParams } from "@/lib/search-params";

export const metadata: Metadata = {
  title: "My Polaroids",
  robots: { index: false, follow: false },
};

export default async function MyPolaroidsRoute({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  const params = await searchParams;
  const { petId, pet, ...rest } = params;
  redirect(hrefWithSearchParams("/memories", {
    ...rest, pet: petId ?? pet, view: "months", category: "polaroid",
  }));
}
