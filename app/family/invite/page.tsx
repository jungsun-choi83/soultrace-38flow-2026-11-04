import { FamilyInviteScreen, FamilySharingScreen } from "@/components/family-sharing";
import { FlowNote } from "@/components/flow-note";
import { loadFamilyPage } from "@/lib/family-page";
import { isPetFirstArchiveEnabled } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import { noIndexRobots } from "@/lib/site-url";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = { title: "가족 초대", robots: noIndexRobots };

export default async function FamilyInvitePage({ searchParams }: { searchParams: Promise<ServerSearchParams> }) {
  if (!isPetFirstArchiveEnabled()) {
    return (
      <FlowNote
        signedIn
        lifeStatus="memorial"
        tab="home"
        title="가족 초대"
        body="초대 메일과 권한 변경은 아직 열리지 않았습니다. 이 화면에서 가족에게 기록이 전달되지 않습니다."
        links={[{ href: "/family", label: "가족 공유 안내" }]}
      />
    );
  }
  const data = await loadFamilyPage(await searchParams, "invite");
  if (!data.pet || data.status !== "ready") {
    return <FamilySharingScreen pet={data.pet} overview={data.overview} status={data.status} />;
  }
  return <FamilyInviteScreen pet={data.pet} />;
}
