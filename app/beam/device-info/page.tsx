import { FlowNote } from "@/components/flow-note";
import { POSE_ART } from "@/lib/pose-art";
import { singleParam, withBack } from "@/lib/back-link";
import { isUuid, type LifeStatus } from "@/lib/pet-first-archive";
import type { ServerSearchParams } from "@/lib/search-params";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Eternal Beam 기기 안내" };

export default async function BeamDeviceInfoPage({
  searchParams,
}: {
  searchParams: Promise<ServerSearchParams>;
}) {
  const params = await searchParams;
  const raw = params.branch;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const lifeStatus: LifeStatus = value === "memorial" ? "memorial" : value === "living" ? "living" : "unspecified";
  const petRaw = params.pet;
  const pet = Array.isArray(petRaw) ? petRaw[0] : petRaw;
  // Back: the screen that opened this page, else this pet's Beam scene.
  const petId = pet && isUuid(pet) ? pet : null;
  const backHref = petId ? `/beam-scene?pet=${encodeURIComponent(petId)}` : "/dashboard";
  return (
    <FlowNote
      backHref={backHref}
      petId={petId}
      art={POSE_ART.shibaHome}
      lifeStatus={lifeStatus}
      tab="memories"
      title="Eternal Beam 기기 안내"
      body="Eternal Beam은 SoulTrace와 따로 있는 기기입니다. 이 안내는 전송 완료가 아니며, 기기가 받기 전에는 장면에 적용되지 않습니다."
      links={[
        // Sibling Beam pages keep the pet and the way back.
        { href: withBack(petId ? `/beam/scenes?pet=${encodeURIComponent(petId)}&branch=${lifeStatus}` : "/beam/scenes", singleParam(params.back)), label: "장면 보관함" },
        { href: petId ? `/beam/scenes/preview?pet=${encodeURIComponent(petId)}` : "/beam/scenes/preview", label: "장면 미리보기" },
      ]}
    />
  );
}
