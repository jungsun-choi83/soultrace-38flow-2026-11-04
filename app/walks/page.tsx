import { FlowNote } from "@/components/flow-note";
import { PetWalksScreen } from "@/components/pet-walks";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import { loadWalkPage } from "@/lib/pet-walks-page";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = { title: "산책 기록", robots: noIndexRobots };

export default async function WalkHistoryPage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) {
    return (
      <FlowNote
        lifeStatus="living"
        tab="pet"
        title="산책 기록"
        body="목걸이와 휴대폰이 연결된 뒤에 기록이 남습니다. 지금은 걸음 수와 거리를 만들지 않습니다."
        links={[
          { href: "/walks/new", label: "산책 안내" },
          { href: "/my/device", label: "목걸이 홈" },
        ]}
      />
    );
  }
  const data = await loadWalkPage(await searchParams, "history");
  return <PetWalksScreen page="history" data={data} />;
}
