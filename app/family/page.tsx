import { FamilySharingScreen } from "@/components/family-sharing";
import { FlowNote } from "@/components/flow-note";
import { loadFamilyPage } from "@/lib/family-page";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = { title: "가족 공유", robots: noIndexRobots };

export default async function FamilySharePage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) {
    return (
      <FlowNote
        signedIn
        lifeStatus="memorial"
        tab="home"
        title="가족 공유"
        body="가족 공유는 보호자 권한을 확인한 뒤에만 열립니다. 지금은 초대를 보내지 않고, 추모 기록은 비공개로 남아 있습니다."
        links={[
          { href: "/family/invite", label: "권한 안내" },
          { href: "/dashboard/memorial", label: "추모 홈" },
        ]}
      />
    );
  }
  const data = await loadFamilyPage(await searchParams, "family");
  return <FamilySharingScreen key={data.pet?.petId ?? "none"} pet={data.pet} overview={data.overview} status={data.status} />;
}
