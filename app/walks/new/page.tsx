import { FlowNote } from "@/components/flow-note";
import { PetWalksScreen } from "@/components/pet-walks";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import { loadWalkPage } from "@/lib/pet-walks-page";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = { title: "산책", robots: noIndexRobots };

export default async function WalkStartPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) {
    return (
      <FlowNote
        lifeStatus="living"
        tab="pet"
        title="산책 안내"
        body="산책을 시작해도 위치나 걸음 수가 기록되지 않습니다. 기기 연결 이후의 측정만 기록으로 남깁니다."
        links={[{ href: "/walks", label: "산책 기록" }]}
      />
    );
  }
  const data = await loadWalkPage(await searchParams, "start");
  return <PetWalksScreen page="start" data={data} />;
}
