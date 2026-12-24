"use client";

import Link from "next/link";
import { useLocale } from "@/components/locale-provider";
import { CollarProvider, useCollar } from "@/components/collar/collar-provider";
import { BackFromUrlLink, useWithBack } from "@/components/storybook/story-back";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import type { LifeStatus } from "@/lib/pet-first-archive";
import { petFirstCopy } from "@/lib/storybook-copy";
import { storyTabProps } from "@/lib/story-tabs";
import type { ReactNode } from "react";

type DevicePet = { petId: string; petName: string; ownerUserId: string | null; lifeStatus: LifeStatus };

export function ConnectedDevicesOverview({ pet, readOnly = false }: { pet: DevicePet; readOnly?: boolean }) {
  if (readOnly) return <ConnectedDevicesPage pet={pet}><ReadOnlyDeviceCards lifeStatus={pet.lifeStatus} /></ConnectedDevicesPage>;
  return <CollarProvider pet={pet}><LiveDeviceCards pet={pet} /></CollarProvider>;
}

function LiveDeviceCards({ pet }: { pet: DevicePet }) {
  const collar = useCollar();
  const { lang } = useLocale();
  const en = lang === "en";
  const isRealConnected = collar.device.link === "connected" && !collar.device.simulated && !collar.simulated;
  const isPreviewConnection = collar.device.link === "connected" && (collar.device.simulated || collar.simulated);
  const collarStatus = collar.connecting ? (en ? "Connecting…" : "연결 중…")
    : collar.device.link === "reconnecting" ? (en ? "Reconnecting" : "다시 연결 중")
      : collar.device.link === "error" || collar.connectError ? (en ? "Connection error" : "연결 오류")
        : isRealConnected ? (en ? "Connected" : "연결됨")
          : isPreviewConnection ? (en ? "Preview simulation · no hardware connected" : "미리보기 시뮬레이션 · 실제 기기 미연결")
            : collar.serverDevice ? (en ? "Paired · not connected now" : "페어링됨 · 현재 연결되지 않음")
              : (en ? "Not connected" : "연결되지 않음");
  const statusTone = isRealConnected ? "text-[#526447]" : collar.connecting || collar.device.link === "reconnecting" ? "text-[#8C7042]" : "text-[#77786F]";
  return <ConnectedDevicesPage pet={pet}>
    {pet.lifeStatus !== "memorial" ? <DeviceCard
      title="SoulTrace Collar"
      kind="collar"
      status={collarStatus}
      statusTone={statusTone}
      description={en ? "Connect the Collar over Bluetooth, or customize its screen." : "Bluetooth로 Collar를 연결하거나 화면을 꾸며 보세요."}
      actions={[
        { label: en ? "Manage Collar" : "목걸이 관리", href: `/my/collar/send?pet=${encodeURIComponent(pet.petId)}`, primary: true },
        { label: en ? "Connect via Bluetooth" : "Bluetooth 연결", href: `/my/device?pet=${encodeURIComponent(pet.petId)}` },
        { label: en ? "Customize screen" : "화면 꾸미기", href: `/my/collar/face?pet=${encodeURIComponent(pet.petId)}` },
      ]}
    /> : null}
    <DeviceCard
      title="Eternal Beam"
      kind="beam"
      status={en ? "Live connection status unavailable" : "실시간 연결 상태를 확인할 수 없음"}
      statusTone="text-[#77786F]"
      description={en ? "Create and manage Beam scenes. Device pairing and playback are not connected in SoulTrace yet." : "Beam 장면을 만들고 관리할 수 있어요. SoulTrace에서는 아직 기기 페어링과 재생이 연결되지 않았어요."}
      actions={[
        { label: en ? "Manage scenes" : "장면 관리", href: `/beam-scene?pet=${encodeURIComponent(pet.petId)}`, primary: true },
        { label: en ? "Device information" : "기기 안내", href: `/beam/device-info?pet=${encodeURIComponent(pet.petId)}&branch=${pet.lifeStatus}` },
      ]}
    />
  </ConnectedDevicesPage>;
}

function ReadOnlyDeviceCards({ lifeStatus }: { lifeStatus: LifeStatus }) {
  const { lang } = useLocale();
  const en = lang === "en";
  return <>
    {lifeStatus !== "memorial" ? <DeviceCard title="SoulTrace Collar" kind="collar" status={en ? "Owner-managed device" : "보호자 관리 기기"} statusTone="text-[#77786F]" description={en ? "Device status and controls are available to the pet owner." : "기기 상태와 설정은 반려동물 보호자만 확인하고 관리할 수 있어요."} actions={[]} /> : null}
    <DeviceCard title="Eternal Beam" kind="beam" status={en ? "Owner-managed device" : "보호자 관리 기기"} statusTone="text-[#77786F]" description={en ? "Scene and device management are available to the pet owner." : "장면과 기기 관리는 반려동물 보호자만 이용할 수 있어요."} actions={[]} />
  </>;
}

function ConnectedDevicesPage({ pet, children }: { pet: DevicePet; children: ReactNode }) {
  const { lang } = useLocale();
  const en = lang === "en";
  const withBack = useWithBack();
  const tabs = storyTabProps(petFirstCopy(lang), pet.petId, true, pet.lifeStatus);
  return <div className={`st-paper st-body flex min-h-[100svh] flex-col !bg-[#F8F5EE] text-[#2F352D] ${en ? "" : "break-keep"}`}>
    <header className="sticky top-0 z-20 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur">
      <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
        <BackFromUrlLink fallback={`/my/pets?pet=${encodeURIComponent(pet.petId)}`} ariaLabel={en ? "Back to My Pet" : "내 아이로 돌아가기"} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xl text-[#2F352D]">←</BackFromUrlLink>
        <h1 className="min-w-0 flex-1 text-center text-base font-semibold">{en ? "Connected Devices" : "연결된 기기"}</h1>
        <span className="w-9 shrink-0" aria-hidden="true" />
      </div>
    </header>
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 px-5 pb-6 pt-4">
      <p className="text-sm leading-5 text-[#5E6058]">{en ? `Devices for ${pet.petName}. Connection labels reflect the status reported by each device integration.` : `${pet.petName}의 기기를 관리해요. 연결 상태는 각 기기 연동에서 확인된 정보만 표시합니다.`}</p>
      {children}
    </main>
    <StoryTabbar current="pet" {...tabs} className="border-t border-[#E5DFD3] !bg-white" contentClassName="!max-w-md" />
  </div>;
}

function DeviceCard({ title, kind, status, statusTone, description, actions }: { title: string; kind: "collar" | "beam"; status: string; statusTone: string; description: string; actions: { label: string; href: string; primary?: boolean }[] }) {
  const withBack = useWithBack();
  return <section className="rounded-xl border border-[#E5DFD3] bg-white p-4" aria-label={title}>
    <div className="flex items-start gap-3">
      <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center border border-[#E5DFD3] bg-[#F3EFE6] text-[#526447] ${kind === "beam" ? "rounded-lg" : "rounded-full"}`}><DeviceGlyph kind={kind} /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className={`mt-1 text-xs font-semibold ${statusTone}`} aria-live="polite">{status}</p>
      </div>
    </div>
    <p className="mt-3 border-t border-[#E5DFD3] pt-3 text-sm leading-5 text-[#5E6058]">{description}</p>
    {actions.length ? <div className="mt-3 flex flex-wrap gap-2">{actions.map((action) => <Link key={action.href} href={withBack(action.href)} className={`inline-flex min-h-10 flex-1 items-center justify-center rounded-full px-3 text-center text-xs font-semibold ${action.primary ? "bg-[#526447] text-white" : "bg-[#F3EFE6] text-[#2F352D]"}`}>{action.label}</Link>)}</div> : null}
  </section>;
}

function DeviceGlyph({ kind }: { kind: "collar" | "beam" }) {
  return kind === "collar" ? <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M9 2.5h6l1.2 4H7.8L9 2.5ZM7.8 17.5h8.4L15 21.5H9l-1.2-4Z"/><rect x="6.5" y="6.5" width="11" height="11" rx="3"/><path d="m12 9 .1 3-1.7 1.2"/></svg> : <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 18a8 8 0 0 1 16 0M7 18a5 5 0 0 1 10 0M10 18a2 2 0 0 1 4 0"/><path d="M12 3v2M4.5 6.5 6 8M19.5 6.5 18 8"/></svg>;
}
