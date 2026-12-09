"use client";

import { useLocale } from "@/components/locale-provider";
import { CollarProvider, useCollar } from "@/components/collar/collar-provider";
import { storyTabProps } from "@/components/pet-first-home";
import { storyHomeHref } from "@/lib/story-tabs";
import { StoryBrandHeader } from "@/components/storybook/story-chrome";
import { StoryTabbar } from "@/components/storybook/story-tabbar";
import {
  canSendToDevice,
  COLLAR_FACES,
  collarLabels,
  OVERLAY_METRICS,
  WAKE_POLICIES,
  type CollarConfig,
  type OverlayMetric,
} from "@/lib/collar-config";
import { petFirstCopy, type LifeStatus } from "@/lib/pet-first-archive";
import { useHereHref, useWithBack } from "@/components/storybook/story-back";
import { collarGalleryHref, withBack } from "@/lib/back-link";
import Image from "next/image";
import Link from "next/link";
import { settingsPagePath } from "@/lib/pet-family";
import { formatWalkDuration } from "@/lib/pet-walks";
import { memoriesCategoryHref } from "@/lib/memory-library";
import { useCallback, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { COLLAR_PHOTO_ACCEPT, processCollarPhoto, validateCollarPhotoFile } from "@/lib/collar-photo";
import { collarContactStorageKey, COLLAR_CONTACT_MAX_LENGTH, validateCollarContactPhone } from "@/lib/collar-contact";
import { buildCollarNotices, type CollarNotice } from "@/lib/collar-notifications";

export type CollarStep = "hub" | "face" | "info" | "send" | "contact" | "notifications" | "motion";

const PATHS = {
  hub: "/my/collar",
  face: "/my/collar/face",
  info: "/my/collar/info",
  send: "/my/collar/send",
  contact: "/my/collar/contact",
  notifications: "/my/collar/notifications",
  motion: "/my/collar/motion",
} as const;

const CONNECTION_COPY = {
  ko: {
    bluetoothConnected: "블루투스 연결됨",
    bluetoothDisconnected: "블루투스 연결 안 됨",
    bluetoothSimulated: "시뮬레이션 연결",
    noCollarTitle: "목걸이가 연결되어 있지 않아요",
    noCollarBody: "목걸이 없이도 디자인을 꾸미고 미리 볼 수 있어요.",
    hardwarePending: "실제 블루투스 연결은 목걸이 설정이 준비된 뒤 사용할 수 있어요.",
    realConnecting: "블루투스로 목걸이를 찾고 연결하는 중이에요…",
    reconnectingTitle: "다시 연결하는 중",
    reconnectingBody: "목걸이를 가까이 두고 화면을 열어 두세요.",
    connectionFailedTitle: "연결하지 못했어요",
  },
  en: {
    bluetoothConnected: "Bluetooth connected",
    bluetoothDisconnected: "Bluetooth not connected",
    bluetoothSimulated: "Simulated connection",
    noCollarTitle: "No Collar connected",
    noCollarBody: "You can customize and preview your design without connecting a Collar.",
    hardwarePending: "Real Bluetooth connection will be available when Collar setup is ready.",
    realConnecting: "Searching for and connecting to a Collar…",
    reconnectingTitle: "Reconnecting",
    reconnectingBody: "Keep this screen open and the Collar nearby.",
    connectionFailedTitle: "Connection failed",
  },
} as const;

const CONTACT_COPY = {
  ko: {
    title: "분실 연락처",
    phoneLabel: "연락받을 전화번호",
    ownerOnly: "이 정보는 반려동물 보호자만 관리할 수 있어요.",
    invalidPhone: "전화번호 형식을 확인해 주세요.",
    tooLong: "전화번호는 40자 이내로 입력해 주세요.",
    saveError: "이 브라우저에 저장하지 못했어요. 저장 공간을 확인하고 다시 시도해 주세요.",
    saved: "연락처를 저장했어요.",
    removed: "저장된 연락처를 삭제했어요.",
    save: "저장",
  },
  en: {
    title: "Lost-pet contact",
    phoneLabel: "Contact phone number",
    ownerOnly: "Only this pet's owner can manage this information.",
    invalidPhone: "Check the phone number format.",
    tooLong: "Keep the phone number to 40 characters or fewer.",
    saveError: "Could not save in this browser. Check available storage and try again.",
    saved: "Contact number saved.",
    removed: "Saved contact number removed.",
    save: "Save",
  },
} as const;

const COLLAR_CONTACT_CHANGE_EVENT = "soultrace:collar-contact-change";
const COLLAR_NOTIFICATIONS_CHANGE_EVENT = "soultrace:collar-notifications-change";

function withPet(path: string, petId: string | null) {
  return petId ? `${path}?pet=${encodeURIComponent(petId)}` : path;
}

const COPY = {
  ko: {
    demo: "시뮬레이션 · 실제 블루투스 기기는 연결되지 않았어요",
    hubEyebrow: "SOULTRACE / SMART COLLAR",
    hubTitle: "%NAME%의 스마트 목걸이",
    hubBody: "사진과 일상을 작고 특별한 원형 화면에 담아주세요.",
    screenCardTitle: "%NAME%만의 작은 화면",
    screenCardBody: "사진 · 시간 · 활동 · 보호자 정보",
    beforeConnect: "기기 연결 전",
    deviceCardTitle: "%NAME%의 목걸이",
    beforeConnectBody: "배터리와 동기화 정보는 실제 연결 이후 확인할 수 있어요.",
    howToConnect: "다음 화면 보기",
    connectTitle: "아직 기기를 찾을 수 없어요",
    connectBody: "블루투스 페어링은 목걸이 펌웨어가 준비된 뒤에 열려요. 지금은 화면 꾸미기만 미리 볼 수 있고, 연결되었다고 표시하지 않아요.",
    todayTitle: "오늘은 무엇을 할까요?",
    todayCount: "4가지 핵심 기능",
    faceTile: "원형 화면 꾸미기",
    faceTileBody: "사진 · 시계 · 활동량 페이스",
    photoTile: "추억 사진 보내기",
    photoTileBody: "아카이브의 사진 고르기",
    uploadPhoto: "휴대폰에서 사진 업로드",
    uploadPhotoTypeError: "JPG, PNG 또는 WebP 사진을 선택해 주세요.",
    uploadPhotoSizeError: "10MB 이하의 사진을 선택해 주세요.",
    uploadPhotoProcessError: "사진 미리보기를 준비하지 못했어요. 다른 사진을 선택해 주세요.",
    uploadPhotoSaveError: "이 아이의 디자인에 사진을 저장하지 못했어요. 다시 시도해 주세요.",
    activityTile: "활동 기록",
    activityTileBody: "Sense 움직임 센서",
    contactTile: "분실 연락처",
    contactTileBody: "이름과 연락처 화면",
    moreTitle: "더 많은 기능",
    animTile: "움직이는 사진 설정",
    notifyTile: "휴대폰 알림",
    notificationPageBody: "SoulTrace에서 목걸이 알림을 확인해요.",
    inAppNotices: "앱 알림",
    showDeviceNotices: "기기 알림 보기",
    simulationConnected: "시뮬레이션 연결됨",
    motionBody: "반려동물의 원형 화면에 담을 사진을 준비해요.",
    motionUnavailableTitle: "움직이는 사진 재생은 아직 지원하지 않아요",
    motionUnavailableBody: "목걸이 형식이 확인되면 사용할 수 있어요. 지금은 사진을 선택해 주세요.",
    backToFaceDesign: "페이스 꾸미기로 돌아가기",
    noticeLowBattery: "목걸이 배터리가 낮아요 · {percent}%",
    noticeLowBatteryReported: "마지막으로 보고된 배터리가 낮아요 · {percent}%",
    noticeDisconnected: "목걸이 연결이 예기치 않게 끊겼어요. 다시 연결을 확인해 주세요.",
    noticeSyncInterrupted: "활동 기록 동기화가 완료되지 않았어요. 다시 연결하면 이어서 진행할 수 있어요.",
    noticeSyncFailed: "활동 기록을 동기화하지 못했어요. 연결 상태를 확인해 주세요.",
    noticeActivityStale: "활동 기록이 24시간 넘게 동기화되지 않았어요. 마지막 동기화: {time}",
    deviceStatus: "기기 상태",
    link: "연결 상태",
    battery: "배터리",
    lastSync: "마지막 동기화",
    noRecord: "기록 없음",
    recentWalk: "최근 산책",
    walkSoon: "휴대폰 GPS 산책 기록은 준비 중이에요. 기록이 없으면 숫자를 만들어 보여주지 않아요.",
    design: "화면 꾸미기",
    simulateConnect: "시뮬레이션으로 연결해 보기",
    disconnect: "연결 끊기",
    connecting: "연결하는 중",
    noDeviceNote: "기기가 연결되지 않으면 배터리와 동기화 시각은 추측해서 표시하지 않아요.",
    connectReal: "목걸이 연결하기",
    supportIos: "이 기기에서는 블루투스 연결을 지원하지 않아요.",
    supportBrowser: "현재 브라우저에서는 블루투스 연결을 지원하지 않아요.",
    supportInsecure: "보안 연결에서만 블루투스를 쓸 수 있어요.",
    supportAdapter: "블루투스를 켜고 다시 시도해 주세요.",
    foregroundNote: "기록은 이 화면이 열려 있는 동안 받아요. 화면을 닫으면 목걸이가 기록을 보관했다가 다음 연결 때 이어서 보내요.",
    pairTitle: "이 목걸이를 %NAME%와 연결할까요?",
    pair: "%NAME%와 연결하기",
    pairedOther: "이 목걸이는 다른 아이와 연결되어 있어요. 그 아이에서 연결을 해제한 뒤 다시 시도해 주세요.",
    pairUnavailable: "목걸이 정보를 아직 저장할 수 없어요. 잠시 후 다시 시도해 주세요.",
    syncNow: "활동 기록 받기",
    syncReading: "목걸이에서 기록을 받는 중…",
    syncUploading: "기록을 저장하는 중…",
    syncAcknowledging: "목걸이에 저장 완료를 알리는 중…",
    syncDone: "동기화 완료 · 새 기록 %COUNT%개",
    syncInterrupted: "전송이 중간에 끊겼어요. 받은 기록은 저장됐고, 다시 연결하면 이어서 받아요.",
    syncFailed: "동기화하지 못했어요. 잠시 후 다시 시도해 주세요.",
    simulatedResult: "시뮬레이션 결과 (저장하지 않음)",
    actualWalking: "실제 걷기",
    strollerMovement: "유모차 이동",
    totalRecorded: "전체 측정",
    connectFailed: "연결하지 못했어요. 목걸이를 가까이 두고 다시 시도해 주세요.",
    steps: ["페이스", "표시 정보", "목걸이로 보내기"],
    faceEyebrow: "CHOOSE A FACE",
    faceTitle: "우리 아이에게 어울리는\n페이스를 골라요",
    faceBody: "아래 스타일을 누르면 원형 화면이 바로 바뀌어요. 고른 값은 다음 화면에도 그대로 남아요.",
    faceList: "페이스 스타일 5가지",
    videoNote: "영상형은 움직이는 모습을 보여주는 콘셉트예요. 1.28인치 화면의 실제 영상 재생은 프레임 형식·저장 공간·전력·BLE 전송량을 검증한 뒤 정해져요.",
    toInfo: "보여줄 정보 정하기",
    infoEyebrow: "MAKE IT YOURS",
    infoTitle: "필요한 정보를\n예쁘게 배치해요",
    infoBody: "위·아래 정보와 밝기를 바꾸면 원형 미리보기에 바로 반영돼요.",
    top: "위쪽에 보여줄 정보",
    bottom: "아래쪽에 보여줄 정보",
    brightness: "화면 밝기",
    wake: "화면 켜짐 방식",
    wakeNote: "항상 켜짐은 배터리 소모가 커요. 움직임 감지는 실제 착용 조건에서 펌웨어를 검증한 뒤 지원 여부를 정해요.",
    toSend: "설정 요약 보기",
    sendEyebrow: "READY TO SEND",
    sendTitle: "이 화면을\n목걸이에 보내기",
    sendBody: "앞에서 고른 설정이 그대로 요약돼요. 적용됨은 기기가 받았다는 확인이 온 뒤에만 표시해요.",
    summary: "내가 고른 설정",
    face: "페이스",
    content: "보여줄 콘텐츠",
    contentSample: "고야 일러스트 (예시)",
    contentPhotoPrepared: "선택한 사진 · 미리보기 준비됨",
    transfer: "전송 상태",
    sendButton: "목걸이로 보내기",
    sending: "보내는 중",
    cancelSend: "보내기 취소",
    sendDisabled: "먼저 기기 상태에서 시뮬레이션 연결을 해 주세요. 실제 전송은 나중에 블루투스 어댑터로 바꿉니다.",
    photoTransferUnavailable: "사진 미리보기는 준비됐어요. Collar로 사진을 보내는 기능은 아직 제공되지 않아요.",
    ackNote: "기기가 받았다는 확인(ACK)이 오기 전에는 '적용됨'으로 표시하지 않아요.",
    previewCaption: "1.28″ 원형 화면 구성 미리보기 · 걸음·거리 숫자는 예시이며 실제 색·움직임과 다를 수 있어요",
    back: "홈",
    backToCollar: "목걸이 설정으로 돌아가기",
  },
  en: {
    demo: "Simulation · no real Bluetooth device is connected",
    hubEyebrow: "SOULTRACE / SMART COLLAR",
    hubTitle: "%NAME%'s smart collar",
    hubBody: "Keep photos and daily moments on a small round screen.",
    screenCardTitle: "A small screen for %NAME%",
    screenCardBody: "Photo · time · activity · caregiver",
    beforeConnect: "Before the device connects",
    deviceCardTitle: "%NAME%'s collar",
    beforeConnectBody: "Battery and sync appear only after a real connection.",
    howToConnect: "Open the next screen",
    connectTitle: "No Collar connected",
    connectBody: "You can customize and preview your design without connecting a Collar.",
    todayTitle: "What shall we do today?",
    todayCount: "4 main tools",
    faceTile: "Design the round face",
    faceTileBody: "Photo, clock, and activity faces",
    photoTile: "Send a memory photo",
    photoTileBody: "Choose a photo from the archive",
    uploadPhoto: "Upload from phone",
    uploadPhotoTypeError: "Choose a JPG, PNG, or WebP image.",
    uploadPhotoSizeError: "Choose an image smaller than 10 MB.",
    uploadPhotoProcessError: "Could not prepare this photo. Please choose another image.",
    uploadPhotoSaveError: "Could not save this photo to this pet's design. Please try again.",
    activityTile: "Activity",
    activityTileBody: "Sense motion sensor",
    contactTile: "Lost-pet contact",
    contactTileBody: "Name and phone on the face",
    moreTitle: "More",
    animTile: "Motion photo settings",
    notifyTile: "Phone notifications",
    notificationPageBody: "See Collar notices when opening SoulTrace.",
    inAppNotices: "In-app notices",
    showDeviceNotices: "Show device notices",
    simulationConnected: "Simulation connected",
    motionBody: "Prepare a picture for your pet’s round display.",
    motionUnavailableTitle: "Motion playback not available yet",
    motionUnavailableBody: "Animation transfer needs a confirmed device format. For now, choose a still photo.",
    backToFaceDesign: "Back to face design",
    noticeLowBattery: "Collar battery is low · {percent}%",
    noticeLowBatteryReported: "Last reported battery is low · {percent}%",
    noticeDisconnected: "The Collar disconnected unexpectedly. Check the connection.",
    noticeSyncInterrupted: "Activity sync did not finish. Reconnect to continue syncing.",
    noticeSyncFailed: "Activity could not sync. Check the connection and try again.",
    noticeActivityStale: "Collar activity has not synced for over 24 hours. Last sync: {time}",
    deviceStatus: "Device status",
    link: "Connection",
    battery: "Battery",
    lastSync: "Last sync",
    noRecord: "No record",
    recentWalk: "Recent walk",
    walkSoon: "Phone-GPS walk records are in preparation. Without records, no numbers are invented.",
    design: "Design the screen",
    simulateConnect: "Connect in simulation",
    disconnect: "Disconnect",
    connecting: "Connecting",
    noDeviceNote: "Without a connected device, battery and sync time are never guessed.",
    connectReal: "Connect collar",
    supportIos: "Bluetooth is not supported on this device.",
    supportBrowser: "Bluetooth is not supported in this browser.",
    supportInsecure: "Bluetooth requires a secure connection.",
    supportAdapter: "Turn on Bluetooth and try again.",
    foregroundNote: "Records arrive while this screen is open. If you close it, the collar keeps its records and sends them at the next connection.",
    pairTitle: "Link this collar with %NAME%?",
    pair: "Link with %NAME%",
    pairedOther: "This collar is linked with another pet. Unlink it there first, then try again.",
    pairUnavailable: "Collar details can't be saved yet. Please try again in a moment.",
    syncNow: "Get activity records",
    syncReading: "Receiving records from the collar…",
    syncUploading: "Saving records…",
    syncAcknowledging: "Telling the collar the records are saved…",
    syncDone: "Synced · %COUNT% new records",
    syncInterrupted: "The transfer stopped part way. Received records are saved; reconnect to continue.",
    syncFailed: "Could not sync. Please try again in a moment.",
    simulatedResult: "Simulated result (not saved)",
    actualWalking: "Actual walking",
    strollerMovement: "Stroller movement",
    totalRecorded: "Total measured",
    connectFailed: "Could not connect. Keep the collar close and try again.",
    steps: ["Face", "Information", "Send"],
    faceEyebrow: "CHOOSE A FACE",
    faceTitle: "Pick a face\nthat suits your pet",
    faceBody: "Tap a style and the round preview changes right away. The choice stays on the next screens.",
    faceList: "5 face styles",
    videoNote: "Motion is a concept for showing your pet moving. Real playback on the 1.28-inch screen depends on verified frame format, storage, power and BLE throughput.",
    toInfo: "Choose what to show",
    infoEyebrow: "MAKE IT YOURS",
    infoTitle: "Arrange the details\nyou need",
    infoBody: "Changes to top, bottom and brightness appear in the preview immediately.",
    top: "Top information",
    bottom: "Bottom information",
    brightness: "Brightness",
    wake: "Screen wake",
    wakeNote: "Always-on uses much more battery. Motion wake will be confirmed after firmware testing on a worn collar.",
    toSend: "Review settings",
    sendEyebrow: "READY TO SEND",
    sendTitle: "Send this screen\nto the collar",
    sendBody: "The summary uses the settings you chose. Applied appears only after the device confirms it.",
    summary: "Your settings",
    face: "Face",
    content: "Content",
    contentSample: "Goya illustration (sample)",
    contentPhotoPrepared: "Selected photo · preview ready",
    transfer: "Transfer status",
    sendButton: "Send to collar",
    sending: "Sending",
    cancelSend: "Cancel send",
    sendDisabled: "Connect in simulation from the device status screen first. Real sending will later use a Bluetooth adapter.",
    photoTransferUnavailable: "Your photo preview is ready. Sending photos to the Collar is not available yet.",
    ackNote: "Nothing is shown as applied until the device confirms it (ACK).",
    previewCaption: "1.28″ round screen layout preview · step and distance numbers are samples; real colors and motion may differ",
    back: "Home",
    backToCollar: "Back to Collar",
  },
} as const;

export function CollarStudioRoute({
  step,
  pet = null,
  archivePhoto = null,
}: {
  step: CollarStep;
  pet?: { petId: string; petName: string; ownerUserId?: string | null; lifeStatus?: LifeStatus | null } | null;
  archivePhoto?: { entryId: string; assetId: string } | null;
}) {
  return (
    <CollarProvider pet={pet}>
      <CollarStudio step={step} pet={pet} archivePhoto={archivePhoto} />
    </CollarProvider>
  );
}

export function CollarStudio({ step, pet = null, archivePhoto = null }: { step: CollarStep; pet?: { petId: string; petName: string; ownerUserId?: string | null; lifeStatus?: LifeStatus | null } | null; archivePhoto?: { entryId: string; assetId: string } | null }) {
  const { lang } = useLocale();
  const t = COPY[lang === "en" ? "en" : "ko"];
  const labels = collarLabels(lang === "en" ? "en" : "ko");
  const copy = petFirstCopy(lang);
  const collar = useCollar();
  const [phonePhotoSelected, setPhonePhotoSelected] = useState(false);
  const name = collar.pet?.petName || (lang === "en" ? "Your pet" : "우리 아이");
  const sendable = canSendToDevice(collar.device.link, { ...collar.config, deviceId: collar.device.deviceId });
  const busy = collar.transfer === "queued" || collar.transfer === "transferring" || collar.transfer === "awaiting_ack";
  const petId = collar.pet?.petId ?? null;
  const faceHref = withPet(PATHS.face, petId);
  const infoHref = withPet(PATHS.info, petId);
  const sendHref = withPet(PATHS.send, petId);
  const collarHubHref = withPet(PATHS.hub, petId);
  const contactHref = withPet(PATHS.contact, petId);
  const notificationsHref = withPet(PATHS.notifications, petId);
  const motionHref = withPet(PATHS.motion, petId);
  const hubHref = withPet("/my/device", petId);
  const designStep = step === "face" || step === "info" || step === "send";
  // The pet's saved status (guests try the living Collar); never assumed for a signed-in pet.
  const homeStatus: LifeStatus = pet?.lifeStatus ?? "living";
  // This screen, with its own way back: the gallery opened from here returns to it,
  // and Information and Send keep the way back to where the Collar was opened from.
  const here = useHereHref();
  // "Choose from archive": this pet's Photos, marked as opened from the Collar.
  const archiveHref = petId ? collarGalleryHref(petId, here) : "/memories";
  const storedArchivePhoto = collar.archivePhoto && collar.config.face === "photo" && collar.config.assetId === collar.archivePhoto.assetId
    ? collar.archivePhoto
    : null;
  const selectedArchive = archivePhoto ?? storedArchivePhoto;
  const archivePhotoUrl = selectedArchive && petId
    ? `/api/my/pets/${encodeURIComponent(petId)}/memories/${encodeURIComponent(selectedArchive.entryId)}/assets/${encodeURIComponent(selectedArchive.assetId)}`
    : null;

  return (
    <div className={`st-paper st-grain st-body flex min-h-[100svh] flex-col overflow-x-clip ${lang === "ko" ? "break-keep" : ""}`}>
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-8 pt-5 sm:pt-8">
        <StoryBrandHeader
          backHref={step === "hub" ? storyHomeHref(petId, true, homeStatus) : step === "contact" || step === "notifications" || step === "motion" ? collarHubHref : step === "face" ? hubHref : step === "info" ? faceHref : infoHref}
          backLabel={step === "hub" ? t.back : step === "contact" || step === "notifications" || step === "motion" ? t.backToCollar : undefined}
          homeHref={storyHomeHref(petId, true, homeStatus)}
          settingsHref={settingsPagePath(petId)}
          settingsLabel={copy.settingsTitle}
        />
        {step === "hub" ? (
          <section className="st-rise mt-4">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#3e6274]">{t.hubEyebrow}</p>
            <h1 id="collar-title" className="st-headline mt-2 text-[1.7rem]">{t.hubTitle.replaceAll("%NAME%", name)}</h1>
            <p className="mt-2 text-sm text-[color:var(--st-text-soft)]">{t.hubBody}</p>
          </section>
        ) : designStep ? (
          <p role="note" className="mt-3 rounded-full bg-[color:var(--st-beige)] px-4 py-2 text-center text-xs">{t.demo}</p>
        ) : null}

        {step === "notifications" ? (
          <section className="st-rise mt-6" aria-labelledby="collar-notifications-title">
            <h1 id="collar-notifications-title" className="st-headline text-[1.75rem]">{t.notifyTile}</h1>
            <p className="mt-2 text-sm text-[color:var(--st-text-soft)]">{t.notificationPageBody}</p>
          </section>
        ) : null}

        {step === "motion" ? (
          <section className="st-rise mt-6" aria-labelledby="collar-motion-title">
            <h1 id="collar-motion-title" className="st-headline text-[1.75rem]">{t.animTile}</h1>
            <p className="mt-2 text-sm text-[color:var(--st-text-soft)]">{t.motionBody}</p>
          </section>
        ) : null}

        {designStep ? (
          <ol className="mt-5 grid grid-cols-3 gap-2" aria-label={t.design}>
            {(["face", "info", "send"] as const).map((value, index) => (
              <li key={value}>
                <Link
                  href={withBack(withPet(PATHS[value], petId), here)}
                  aria-current={step === value ? "step" : undefined}
                  className={`st-btn min-h-11 w-full px-2 text-xs ${step === value ? "st-btn-sage" : "st-btn-quiet"}`}
                >
                  {index + 1} · {t.steps[index]}
                </Link>
              </li>
            ))}
          </ol>
        ) : null}

        {step === "hub" || step === "contact" || step === "notifications" || step === "motion" ? null : (
          <section className="st-rise mt-6" aria-labelledby="collar-title">
            <p className="st-eyebrow">{step === "face" ? t.faceEyebrow : step === "info" ? t.infoEyebrow : t.sendEyebrow}</p>
            <h1 id="collar-title" className="st-headline mt-2 whitespace-pre-line text-[1.75rem]">
              {step === "face" ? t.faceTitle : step === "info" ? t.infoTitle : t.sendTitle}
            </h1>
            <p className="mt-2 text-sm text-[color:var(--st-text-soft)]">
              {step === "face" ? t.faceBody : step === "info" ? t.infoBody : t.sendBody}
            </p>
          </section>
        )}

        {step === "hub" ? <HubPanel t={t} name={name} petId={petId} faceHref={faceHref} contactHref={contactHref} notificationsHref={notificationsHref} motionHref={motionHref} /> : step === "contact" ? (
          <div className="mt-6">
            <CollarContactPanel key={`${pet?.ownerUserId ?? "guest"}:${petId ?? "none"}`} name={name} petId={petId} ownerUserId={pet?.ownerUserId ?? null} />
          </div>
        ) : step === "notifications" ? (
          <div className="mt-6"><CollarNotificationsPanel t={t} id="collar-alerts" /></div>
        ) : (
          <CollarPreview
            config={collar.config}
            name={name}
            labels={labels}
            caption={t.previewCaption}
            connected={collar.device.link === "connected"}
            archivePhotoUrl={!phonePhotoSelected ? archivePhotoUrl : null}
            uploadedPhotoUrl={collar.photoDataUrl}
            onArchivePhotoLoad={archivePhoto ? () => {
              collar.setPhotoDataUrl(null);
              collar.setArchivePhoto(archivePhoto);
              setPhonePhotoSelected(false);
              collar.edit({ type: "archive_photo", assetId: archivePhoto.assetId });
            } : undefined}
            onUploadedPhotoLoad={phonePhotoSelected && (collar.config.face !== "photo" || collar.config.assetId !== null)
              ? () => collar.edit({ type: "local_photo" })
              : undefined}
          />
        )}

        {step === "motion" ? <MotionPanel t={t} archiveHref={archiveHref} faceHref={faceHref} onPhonePhotoSelected={() => setPhonePhotoSelected(true)} /> : null}

        {step === "face" ? <FacePanel t={t} labels={labels} nextHref={withBack(infoHref, here)} archiveHref={archiveHref} onPhonePhotoSelected={() => setPhonePhotoSelected(true)} /> : null}
        {step === "info" ? <InfoPanel t={t} labels={labels} nextHref={withBack(sendHref, here)} /> : null}
        {step === "send" ? <SendPanel t={t} labels={labels} sendable={sendable} busy={busy} /> : null}
      </main>
      <StoryTabbar current="pet" {...storyTabProps(copy, petId, true, homeStatus)} />
    </div>
  );
}

type CollarCopy = (typeof COPY)[keyof typeof COPY];

function HubPanel({ t, name, petId, faceHref, contactHref, notificationsHref, motionHref }: { t: CollarCopy; name: string; petId: string | null; faceHref: string; contactHref: string; notificationsHref: string; motionHref: string }) {
  const withBack = useWithBack();
  const album = petId ? memoriesCategoryHref(petId, "photo", "living") : "/memories";
  return (
    <>
      <div className="mt-6 flex flex-col items-center text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/collar/face-photo-240.png"
          alt=""
          width={240}
          height={240}
          className="aspect-square w-[min(68vw,15rem)] rounded-full bg-[#1d1916] object-cover ring-4 ring-[#efe4d2]"
        />
        <p className="mt-4 text-lg font-medium text-[#1e4d3a]">{t.screenCardTitle.replaceAll("%NAME%", name)}</p>
        <p className="mt-1 text-xs text-[color:var(--st-text-soft)]">{t.screenCardBody}</p>
      </div>

      <div className="mt-6">
        <Link href={faceHref} className="st-btn st-btn-primary w-full text-sm">{t.howToConnect}</Link>
      </div>

      <div className="mt-8 flex items-end justify-between gap-3">
        <h2 className="st-headline text-xl">{t.todayTitle}</h2>
        <p className="text-xs text-[color:var(--st-text-soft)]">{t.todayCount}</p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <HubTile href={faceHref} title={t.faceTile} body={t.faceTileBody} />
        <HubTile href={album} title={t.photoTile} body={t.photoTileBody} />
        <HubTile href={withBack(withPet("/walks", petId))} title={t.activityTile} body={t.activityTileBody} />
        <HubTile href={contactHref} title={t.contactTile} body={t.contactTileBody} />
      </div>

      <h2 className="st-headline mt-8 text-xl">{t.moreTitle}</h2>
      <div className="mt-3 grid gap-3">
        <HubLinkRow href={motionHref} title={t.animTile} />
        <HubLinkRow href={notificationsHref} title={t.notifyTile} />
      </div>
      <div className="mt-4">
        <CollarConnectionPanel t={t} name={name} />
      </div>
    </>
  );
}

function MotionPanel({ t, archiveHref, faceHref, onPhonePhotoSelected }: { t: CollarCopy; archiveHref: string; faceHref: string; onPhonePhotoSelected: () => void }) {
  return (
    <section className="mt-5" aria-labelledby="collar-motion-unavailable-title">
      <div className="st-card px-5 py-4 text-sm">
        <h2 id="collar-motion-unavailable-title" className="font-medium">{t.motionUnavailableTitle}</h2>
        <p className="mt-1 text-[color:var(--st-text-soft)]">{t.motionUnavailableBody}</p>
      </div>
      <PhotoSourceActions t={t} archiveHref={archiveHref} onPhotoSelected={onPhonePhotoSelected} />
      <Link href={faceHref} className="st-btn st-btn-quiet mt-5 w-full">{t.backToFaceDesign}</Link>
    </section>
  );
}

function CollarNotificationsPanel({ t, id }: { t: CollarCopy; id: string }) {
  const collar = useCollar();
  const storageKey = collar.pet?.petId
    ? `soultrace:collar-notices:${collar.pet.ownerUserId ?? "owner"}:${collar.pet.petId}`
    : "soultrace:collar-notices:preview";
  const [fallbackNoticesEnabled, setFallbackNoticesEnabled] = useState(true);
  const subscribe = useCallback((onStoreChange: () => void) => {
    window.addEventListener("storage", onStoreChange);
    window.addEventListener(COLLAR_NOTIFICATIONS_CHANGE_EVENT, onStoreChange);
    return () => {
      window.removeEventListener("storage", onStoreChange);
      window.removeEventListener(COLLAR_NOTIFICATIONS_CHANGE_EVENT, onStoreChange);
    };
  }, []);
  const getNoticesEnabled = useCallback(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved === null ? fallbackNoticesEnabled : saved !== "off";
    } catch {
      return fallbackNoticesEnabled;
    }
  }, [fallbackNoticesEnabled, storageKey]);
  const noticesEnabled = useSyncExternalStore(subscribe, getNoticesEnabled, () => true);
  const notices = buildCollarNotices({
    device: collar.device,
    simulated: collar.simulated,
    pairing: collar.pairing,
    serverDevice: collar.serverDevice,
    syncOutcome: collar.syncOutcome,
  });
  const { lang } = useLocale();
  const locale = lang === "en" ? "en-US" : "ko-KR";
  const formatTime = (value: string | null | undefined) => {
    if (!value || !Number.isFinite(Date.parse(value))) return null;
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  };
  const textFor = (notice: CollarNotice) => {
    if (notice.kind === "low_battery") {
      const template = notice.reported ? t.noticeLowBatteryReported : t.noticeLowBattery;
      const detail = template.replace("{percent}", String(notice.batteryPercent));
      const time = formatTime(notice.reportedAt);
      return time ? `${detail} · ${time}` : detail;
    }
    if (notice.kind === "unexpected_disconnect") return t.noticeDisconnected;
    if (notice.kind === "sync_interrupted") return t.noticeSyncInterrupted;
    if (notice.kind === "sync_failed") return t.noticeSyncFailed;
    return t.noticeActivityStale.replace("{time}", formatTime(notice.occurredAt) ?? "—");
  };
  const connected = collar.device.link === "connected";
  const real = connected && !collar.device.simulated && !collar.simulated;
  const statusCopy = CONNECTION_COPY[lang === "en" ? "en" : "ko"];
  const deviceTitle = connected
    ? real ? statusCopy.bluetoothConnected : t.simulationConnected
    : collar.connecting ? t.connecting
      : collar.device.link === "reconnecting" ? statusCopy.reconnectingTitle
        : collar.device.link === "error" || collar.connectError ? statusCopy.connectionFailedTitle
          : statusCopy.noCollarTitle;
  const lastSync = real && collar.lastSyncAt && Number.isFinite(Date.parse(collar.lastSyncAt))
    ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(collar.lastSyncAt))
    : null;
  const toggleNotices = () => {
    const next = !noticesEnabled;
    setFallbackNoticesEnabled(next);
    try {
      window.localStorage.setItem(storageKey, next ? "on" : "off");
    } catch {
      // Keep the switch available when browser storage is restricted.
    }
    window.dispatchEvent(new Event(COLLAR_NOTIFICATIONS_CHANGE_EVENT));
  };

  return (
    <div id={id} className="grid scroll-mt-6 gap-3 text-sm" aria-label={t.notifyTile}>
      <section className="st-card px-5 py-4" aria-live="polite">
        <h2 className="font-medium">{t.inAppNotices}</h2>
        <div className="mt-3 flex items-center justify-between gap-4">
          <span className="text-sm">{t.showDeviceNotices}</span>
          <button
            type="button"
            role="switch"
            aria-checked={noticesEnabled}
            aria-label={t.showDeviceNotices}
            onClick={toggleNotices}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--st-sage-deep)] ${noticesEnabled ? "bg-[#536944]" : "bg-[#b9c0b7]"}`}
          >
            <span className={`size-5 rounded-full bg-white shadow-sm transition-transform ${noticesEnabled ? "translate-x-6" : "translate-x-1"}`} />
          </button>
        </div>
        {noticesEnabled && notices.length > 0 ? (
          <ul className="mt-3 grid gap-3 text-sm text-[color:var(--st-text-soft)]">
            {notices.map((notice) => (
              <li key={notice.kind} className="flex items-start gap-3 leading-6">
                <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-[color:var(--st-olive)]" />
                <span className="min-w-0 break-words">{textFor(notice)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <section className="st-card px-5 py-4">
        <h2 className="font-medium">{deviceTitle}</h2>
        {real && typeof collar.device.batteryPercent === "number" && collar.device.batteryPercent >= 0 && collar.device.batteryPercent <= 100 ? (
          <p className="mt-1 text-sm text-[color:var(--st-text-soft)]">{t.battery}: {collar.device.batteryPercent}%</p>
        ) : null}
        {lastSync ? <p className="mt-1 text-sm text-[color:var(--st-text-soft)]">{t.lastSync}: {lastSync}</p> : null}
      </section>
    </div>
  );
}

function CollarContactPanel({ name, petId, ownerUserId }: { name: string; petId: string | null; ownerUserId: string | null }) {
  const { lang } = useLocale();
  const copy = CONTACT_COPY[lang === "en" ? "en" : "ko"];
  const collar = useCollar();
  const labels = collarLabels(lang === "en" ? "en" : "ko");
  const storageKey = collarContactStorageKey(ownerUserId, petId);
  const subscribe = useCallback((onStoreChange: () => void) => {
    if (!storageKey) return () => {};
    window.addEventListener("storage", onStoreChange);
    window.addEventListener(COLLAR_CONTACT_CHANGE_EVENT, onStoreChange);
    return () => {
      window.removeEventListener("storage", onStoreChange);
      window.removeEventListener(COLLAR_CONTACT_CHANGE_EVENT, onStoreChange);
    };
  }, [storageKey]);
  const getSnapshot = useCallback(() => {
    if (!storageKey) return "";
    try {
      return window.localStorage.getItem(storageKey) ?? "";
    } catch {
      return "";
    }
  }, [storageKey]);
  const savedPhone = useSyncExternalStore(subscribe, getSnapshot, () => "");
  const [draftPhone, setDraftPhone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saved" | "removed" | null>(null);
  const phone = draftPhone ?? savedPhone;
  const editable = Boolean(storageKey);
  const connected = collar.device.link === "connected";
  const archivePhotoUrl = collar.archivePhoto && petId && collar.config.assetId === collar.archivePhoto.assetId
    ? `/api/my/pets/${encodeURIComponent(petId)}/memories/${encodeURIComponent(collar.archivePhoto.entryId)}/assets/${encodeURIComponent(collar.archivePhoto.assetId)}`
    : null;

  function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!storageKey) return;
    const normalizedPhone = phone.trim();
    const validationError = validateCollarContactPhone(normalizedPhone);
    if (validationError) {
      setError(validationError === "too_long" ? copy.tooLong : copy.invalidPhone);
      setSaveStatus(null);
      return;
    }
    try {
      if (normalizedPhone) window.localStorage.setItem(storageKey, normalizedPhone);
      else window.localStorage.removeItem(storageKey);
      window.dispatchEvent(new Event(COLLAR_CONTACT_CHANGE_EVENT));
      setDraftPhone(null);
      setError(null);
      setSaveStatus(normalizedPhone ? "saved" : "removed");
    } catch {
      setError(copy.saveError);
      setSaveStatus(null);
    }
  }

  return (
    <section id="collar-contact" className="st-card scroll-mt-6 px-5 py-4" aria-labelledby="collar-contact-title">
      <h2 id="collar-contact-title" className="st-headline text-lg">{copy.title}</h2>
      {editable ? (
        <>
          <CollarPreview
            config={collar.config}
            name={name}
            labels={labels}
            connected={connected && !collar.simulated}
            archivePhotoUrl={archivePhotoUrl}
            uploadedPhotoUrl={collar.photoDataUrl}
            contactPreview
            contactPhone={phone.trim()}
          />
          <form className="mt-5 space-y-3" onSubmit={saveContact}>
            <label htmlFor="collar-contact-phone" className="block text-sm font-medium">{copy.phoneLabel}</label>
            <input
              id="collar-contact-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={COLLAR_CONTACT_MAX_LENGTH}
              value={phone}
              onChange={(event) => {
                setDraftPhone(event.currentTarget.value);
                setError(null);
                setSaveStatus(null);
              }}
              className="st-field"
            />
            {error ? <p role="alert" className="text-xs text-[#9b5b42]">{error}</p> : null}
            {saveStatus ? <p role="status" className="text-xs text-[#3e6274]">{saveStatus === "saved" ? copy.saved : copy.removed}</p> : null}
            <button type="submit" className="st-btn st-btn-primary w-full">{copy.save}</button>
          </form>
        </>
      ) : (
        <p className="mt-2 text-sm text-[color:var(--st-text-soft)]">{copy.ownerOnly}</p>
      )}
    </section>
  );
}

/**
 * Device status, connection and activity sync, in the card that used to say
 * "No device to find yet". Real Bluetooth appears only where the browser and a
 * confirmed collar contract allow it; the simulation is always labelled.
 */
function CollarConnectionPanel({ t, name }: { t: CollarCopy; name: string }) {
  const { lang } = useLocale();
  const statusCopy = CONNECTION_COPY[lang === "en" ? "en" : "ko"];
  const collar = useCollar();
  const fill = (text: string) => text.replaceAll("%NAME%", name);
  const connected = collar.device.link === "connected";
  const real = connected && !collar.device.simulated && !collar.simulated;
  const busy = collar.connecting || collar.syncPhase !== "idle" || collar.device.link === "reconnecting";
  const supportNote = {
    checking: null,
    available: null,
    ios: t.supportIos,
    unsupported_browser: t.supportBrowser,
    insecure_context: t.supportInsecure,
    adapter_off: t.supportAdapter,
    profile_pending: statusCopy.hardwarePending,
  }[collar.support];
  const outcome = collar.syncOutcome;
  const phaseText = { idle: null, reading: t.syncReading, uploading: t.syncUploading, acknowledging: t.syncAcknowledging }[collar.syncPhase];
  const outcomeText = !outcome || phaseText ? null
    : outcome.kind === "synced" ? t.syncDone.replace("%COUNT%", String(outcome.uploaded))
      : outcome.kind === "interrupted" ? t.syncInterrupted
        : outcome.kind === "failed" ? t.syncFailed
          : null;
  const minutes = (seconds: number) => formatWalkDuration(seconds, lang === "en" ? "en" : "ko");
  const statusLabel = connected
    ? collar.device.simulated || collar.simulated ? statusCopy.bluetoothSimulated : statusCopy.bluetoothConnected
    : collar.connecting ? (collar.simulated ? t.connecting : statusCopy.realConnecting)
      : collar.device.link === "reconnecting" ? statusCopy.reconnectingTitle
        : collar.device.link === "error" || collar.connectError ? statusCopy.connectionFailedTitle
          : statusCopy.bluetoothDisconnected;
  const lastSync = real && collar.lastSyncAt && Number.isFinite(Date.parse(collar.lastSyncAt))
    ? new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(collar.lastSyncAt))
    : null;

  return (
    <section id="collar-connect" className="st-card scroll-mt-6 px-5 py-4 text-sm" aria-labelledby="collar-connect-title">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-[#e8f0f2] text-[#456c78]">
          <svg viewBox="0 0 24 24" className="size-6" fill="currentColor"><path d="M17.71 7.71 12 2h-1v7.59L6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 11 14.41V22h1l5.71-5.71L13.41 12l4.3-4.29ZM13 5.83l1.88 1.88L13 9.59V5.83Zm1.88 10.46L13 18.17v-3.76l1.88 1.88Z" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="collar-connect-title" className="font-medium">{lang === "en" ? "Bluetooth" : "블루투스"}</h2>
          <p className="mt-1 flex items-center gap-2 text-sm font-semibold" aria-live="polite">
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${real ? "bg-[#74865d]" : connected ? "bg-[#a18c56]" : collar.connecting || collar.device.link === "reconnecting" ? "animate-pulse bg-[#628a99]" : "bg-[#9aa3a2]"}`} />
            <span className="min-w-0 break-words">{statusLabel}</span>
          </p>
        </div>
      </div>
      <dl className="mt-4 grid gap-2 text-xs">
        {real && typeof collar.device.batteryPercent === "number" && collar.device.batteryPercent >= 0 && collar.device.batteryPercent <= 100 ? (
          <div className="flex justify-between gap-3"><dt className="text-[color:var(--st-text-soft)]">{t.battery}</dt><dd className="font-medium">{collar.device.batteryPercent}%</dd></div>
        ) : null}
        {lastSync ? <div className="flex justify-between gap-3"><dt className="text-[color:var(--st-text-soft)]">{t.lastSync}</dt><dd className="text-right font-medium">{lastSync}</dd></div> : null}
      </dl>
      {collar.device.link === "reconnecting" ? <p role="status" className="mt-2 text-xs text-[color:var(--st-text-soft)]">{statusCopy.reconnectingBody}</p> : null}
      {!connected && supportNote ? <p className="mt-2 text-[color:var(--st-text-soft)]">{supportNote}</p> : null}
      {collar.connectError || collar.device.link === "error" ? <p role="status" className="mt-2 text-xs text-[#3e6274]">{t.connectFailed}</p> : null}

      {real && collar.pairing === "not_paired" ? <p className="mt-3 font-medium">{fill(t.pairTitle)}</p> : null}
      {real && collar.pairing === "other_device" ? <p role="status" className="mt-2 text-xs text-[#3e6274]">{t.pairedOther}</p> : null}
      {real && collar.pairing === "unavailable" ? <p role="status" className="mt-2 text-xs text-[#3e6274]">{t.pairUnavailable}</p> : null}

      {phaseText || outcomeText ? <p role="status" className="mt-2 text-xs text-[#3e6274]">{phaseText ?? outcomeText}</p> : null}
      {outcome?.kind === "simulated" && !phaseText ? (
        <div className="mt-2 rounded-[14px] bg-[color:var(--st-beige)] px-3 py-2 text-xs">
          <p className="font-medium">{t.simulatedResult}</p>
          <p className="mt-1">{t.actualWalking} {minutes(outcome.summary.walkingSeconds)} · {t.strollerMovement} {minutes(outcome.summary.strollerSeconds)} · {t.totalRecorded} {minutes(outcome.summary.recordedSeconds)}</p>
        </div>
      ) : null}

      <div className="mt-3 grid gap-2">
        {!connected && collar.support === "available" ? (
          <button type="button" disabled={busy} onClick={() => void collar.connectBluetooth()} className="st-btn st-btn-forest w-full">{collar.connecting ? t.connecting : t.connectReal}</button>
        ) : null}
        {real && collar.pairing === "not_paired" ? (
          <button type="button" disabled={busy} onClick={() => void collar.pairCollar()} className="st-btn st-btn-forest w-full">{fill(t.pair)}</button>
        ) : null}
        {connected && (collar.device.simulated || collar.pairing === "paired") ? (
          <button type="button" disabled={busy} onClick={() => void collar.syncNow()} className="st-btn st-btn-sage w-full">{phaseText ?? t.syncNow}</button>
        ) : null}
        {connected ? (
          <button type="button" disabled={collar.syncPhase !== "idle" || collar.device.link === "reconnecting"} onClick={() => void collar.disconnect()} className="st-btn st-btn-quiet w-full">{t.disconnect}</button>
        ) : (
          <button type="button" disabled={busy} onClick={() => void collar.connect()} className="st-btn st-btn-quiet w-full">{collar.connecting ? t.connecting : t.simulateConnect}</button>
        )}
      </div>
      {real ? <p className="mt-3 text-xs leading-5 text-[color:var(--st-text-soft)]">{t.foregroundNote}</p> : null}
    </section>
  );
}

function HubTile({ href, title, body }: { href: string; title: string; body: string }) {
  return (
    <Link href={href} className="st-card flex min-h-28 flex-col justify-center px-4 py-4">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-xs leading-5 text-[color:var(--st-text-soft)]">{body}</p>
    </Link>
  );
}

function HubLinkRow({ href, title }: { href: string; title: string }) {
  return (
    <Link href={href} className="st-card flex min-h-14 items-center justify-between px-5 py-3">
      <span className="font-medium">{title}</span>
      <span aria-hidden="true">›</span>
    </Link>
  );
}

function FacePanel({ t, labels, nextHref, archiveHref, onPhonePhotoSelected }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; nextHref: string; archiveHref: string; onPhonePhotoSelected: () => void }) {
  const collar = useCollar();
  return (
    <>
      <h2 className="st-headline mt-8 text-xl">{t.faceList}</h2>
      <div className="mt-3 grid grid-cols-3 gap-3" role="group" aria-label={t.faceList}>
        {COLLAR_FACES.map((face) => (
          <button
            key={face}
            type="button"
            aria-pressed={collar.config.face === face}
            onClick={() => collar.edit({ type: "face", value: face })}
            className={`st-card flex min-h-20 flex-col items-center justify-center gap-1 px-2 py-3 text-sm ${collar.config.face === face ? "ring-2 ring-[color:var(--st-sage-deep)]" : ""}`}
          >
            <FaceGlyph face={face} />
            {labels.faces[face]}
          </button>
        ))}
      </div>
      {collar.config.face === "photo" ? (
        <PhotoSourceActions t={t} archiveHref={archiveHref} onPhotoSelected={onPhonePhotoSelected} />
      ) : null}
      {collar.config.face === "video" ? <p className="st-card mt-4 px-5 py-4 text-sm">{t.videoNote}</p> : null}
      <Link href={nextHref} className="st-btn st-btn-primary mt-6 w-full">{t.toInfo}</Link>
    </>
  );
}

function PhotoSourceActions({ t, archiveHref, onPhotoSelected }: { t: CollarCopy; archiveHref: string; onPhotoSelected: () => void }) {
  const collar = useCollar();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function choosePhoto(file: File | null) {
    if (!file) return;
    const validationError = validateCollarPhotoFile(file);
    if (validationError) {
      setError(validationError === "size" ? t.uploadPhotoSizeError : t.uploadPhotoTypeError);
      return;
    }
    setError(null);
    try {
      const dataUrl = await processCollarPhoto(file);
      if (!collar.setPhotoDataUrl(dataUrl)) setError(t.uploadPhotoSaveError);
      else {
        collar.edit({ type: "local_photo" });
        onPhotoSelected();
      }
    } catch {
      setError(t.uploadPhotoProcessError);
    }
  }

  return (
    <div className="mt-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Link href={archiveHref} className="st-btn st-btn-quiet min-h-11 w-full px-3 text-sm">{t.photoTileBody}</Link>
        <button type="button" onClick={() => inputRef.current?.click()} className="st-btn st-btn-quiet min-h-11 w-full px-3 text-sm">{t.uploadPhoto}</button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={COLLAR_PHOTO_ACCEPT}
        className="sr-only"
        aria-label={t.uploadPhoto}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0] ?? null;
          event.currentTarget.value = "";
          void choosePhoto(file);
        }}
      />
      {error ? <p role="alert" className="mt-2 text-xs text-[#9b5b42]">{error}</p> : null}
    </div>
  );
}

function InfoPanel({ t, labels, nextHref }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; nextHref: string }) {
  const collar = useCollar();
  return (
    <div className="mt-8 space-y-5">
      <MetricSelect id="collar-top" label={t.top} value={collar.config.top} labels={labels.metrics} onChange={(value) => collar.edit({ type: "top", value })} />
      <MetricSelect id="collar-bottom" label={t.bottom} value={collar.config.bottom} labels={labels.metrics} onChange={(value) => collar.edit({ type: "bottom", value })} />
      <div>
        <label htmlFor="collar-brightness" className="mb-1.5 block text-sm font-medium">{t.brightness} <strong>{collar.config.brightness}%</strong></label>
        <input id="collar-brightness" type="range" min={10} max={100} step={5} value={collar.config.brightness} onChange={(event) => collar.edit({ type: "brightness", value: Number(event.target.value) })} className="w-full accent-[color:var(--st-sage-deep)]" />
      </div>
      <div>
        <label htmlFor="collar-wake" className="mb-1.5 block text-sm font-medium">{t.wake}</label>
        <select id="collar-wake" value={collar.config.wake} onChange={(event) => collar.edit({ type: "wake", value: event.target.value as CollarConfig["wake"] })} className="st-field">
          {WAKE_POLICIES.map((value) => <option key={value} value={value}>{labels.wake[value]}</option>)}
        </select>
      </div>
      <p className="text-xs text-[color:var(--st-text-soft)]">{t.wakeNote}</p>
      <Link href={nextHref} className="st-btn st-btn-primary w-full">{t.toSend}</Link>
    </div>
  );
}

function SendPanel({ t, labels, sendable, busy }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; sendable: boolean; busy: boolean }) {
  const collar = useCollar();
  return (
    <>
      <h2 className="st-headline mt-8 text-xl">{t.summary}</h2>
      <dl className="st-card mt-3 divide-y divide-[color:var(--st-card-edge)] px-5">
        <Row label={t.face} value={labels.faces[collar.config.face]} />
        <Row label={t.top} value={labels.metrics[collar.config.top]} />
        <Row label={t.bottom} value={labels.metrics[collar.config.bottom]} />
        <Row label={t.brightness} value={`${collar.config.brightness}%`} />
        <Row label={t.wake} value={labels.wake[collar.config.wake]} />
        <Row label={t.content} value={collar.config.face === "photo" ? t.contentPhotoPrepared : t.contentSample} />
      </dl>
      <h2 className="st-headline mt-8 text-xl">{t.transfer}</h2>
      <div className="st-card mt-3 px-5 py-4">
        <p className="font-medium" aria-live="polite">
          {labels.transfer[collar.transfer]} · {labels.link[collar.device.link]}
          {busy ? ` · ${collar.progress}%` : ""}
        </p>
        <p className="mt-1 text-xs text-[color:var(--st-text-soft)]">{t.ackNote}</p>
      </div>
      {busy ? (
        <button type="button" onClick={collar.cancel} className="st-btn st-btn-quiet mt-6 w-full">{t.cancelSend}</button>
      ) : (
        <button type="button" disabled={!sendable} onClick={collar.send} aria-describedby="collar-send-hint" className="st-btn st-btn-primary mt-6 w-full">
          {t.sendButton}
        </button>
      )}
      <p id="collar-send-hint" className="mt-3 text-xs text-[color:var(--st-text-soft)]">{sendable ? t.ackNote : collar.config.face === "photo" ? t.photoTransferUnavailable : t.sendDisabled}</p>
    </>
  );
}

function CollarPreview({
  config,
  name,
  labels,
  caption,
  connected,
  archivePhotoUrl,
  uploadedPhotoUrl,
  onArchivePhotoLoad,
  onUploadedPhotoLoad,
  contactPreview = false,
  contactPhone = "",
}: {
  config: CollarConfig;
  name: string;
  labels: ReturnType<typeof collarLabels>;
  caption?: string;
  connected: boolean;
  archivePhotoUrl?: string | null;
  uploadedPhotoUrl?: string | null;
  onArchivePhotoLoad?: () => void;
  onUploadedPhotoLoad?: () => void;
  contactPreview?: boolean;
  contactPhone?: string;
}) {
  const sample: Record<OverlayMetric, string> = {
    name,
    steps: connected ? "예시" : "--",
    elapsed: connected ? "예시" : "--",
    distance: connected ? "예시" : "--",
    battery: "--",
    heart: "♡",
    none: "",
  };
  const photoUrl = archivePhotoUrl ?? uploadedPhotoUrl ?? null;
  const onPhotoLoad = archivePhotoUrl ? onArchivePhotoLoad : onUploadedPhotoLoad;
  return (
    <figure className="mt-6 flex flex-col items-center">
      <div className="rounded-full bg-gradient-to-br from-[#d9cdb8] via-[#b9ab94] to-[#8b7e6b] p-3 shadow-[0_18px_40px_-18px_rgba(58,44,30,0.7)]">
        <div
          className="relative size-56 overflow-hidden rounded-full bg-[#1d1916] ring-4 ring-[#2b2622] sm:size-60"
          style={{ filter: `brightness(${0.55 + config.brightness / 220})` }}
          role="img"
          aria-label={`${labels.faces[config.face]} · ${labels.metrics[config.top]} · ${labels.metrics[config.bottom]}`}
        >
          {photoUrl ? (
            // Archive images use the owner-checked endpoint; phone images remain in this pet's session.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" className="hidden" onLoad={onPhotoLoad} />
          ) : null}
          {config.face === "video" && !contactPreview ? <Image src="/images/design/spring-running.jpg" alt="" fill sizes="240px" quality={90} className="object-cover object-[center_30%]" /> : null}
          {(config.face === "photo" || contactPreview) && photoUrl ? (
            // Never substitute the generic illustration for a selected photo that is still loading.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" className="absolute inset-0 size-full object-cover" />
          ) : null}
          {config.face === "steps" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-[#f3e9d8]">
              <span className="st-headline text-5xl">{connected ? "—" : "--"}</span>
              <span className="mt-1 text-[0.65rem] tracking-[0.3em] text-[#d8bf8a]">STEPS</span>
            </div>
          ) : null}
          {config.face === "ring" ? (
            <div className="absolute inset-0 flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="absolute inset-4" aria-hidden="true">
                <circle cx="50" cy="50" r="44" fill="none" stroke="#3b332c" strokeWidth="6" />
                {connected ? (
                  <circle cx="50" cy="50" r="44" fill="none" stroke="#b8955a" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${0.35 * 276.5} 276.5`} transform="rotate(-90 50 50)" />
                ) : null}
              </svg>
              <span className="st-headline text-4xl text-[#f3e9d8]">{connected ? "예시" : "--"}</span>
            </div>
          ) : null}
          {config.face === "minimal" ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-[#d8bf8a]">
              <span className="text-5xl" aria-hidden="true">♡</span>
            </div>
          ) : null}
          {contactPreview ? (
            <div className="absolute inset-x-7 top-[45%] -translate-y-1/2 rounded-xl bg-[#1d1916]/80 px-2 py-2 text-center text-[#f3e9d8] shadow-sm">
              <p className="break-words text-xs font-semibold">{name}</p>
              {contactPhone ? <p className="mt-1 break-all text-[0.68rem] leading-4">{contactPhone}</p> : null}
            </div>
          ) : null}
          {!contactPreview && config.top !== "none" ? <span className="absolute inset-x-0 top-6 text-center text-sm font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">{sample[config.top]}</span> : null}
          {!contactPreview && config.bottom !== "none" ? <span className="absolute inset-x-0 bottom-6 text-center text-sm font-medium text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">{sample[config.bottom]}</span> : null}
        </div>
      </div>
      {!contactPreview && caption ? <figcaption className="mt-3 max-w-xs text-center text-xs text-[color:var(--st-text-soft)]">{caption}</figcaption> : null}
    </figure>
  );
}

function FaceGlyph({ face }: { face: CollarConfig["face"] }) {
  const glyph = { video: "▣", steps: "◎", ring: "◉", minimal: "♡", photo: "▧" }[face];
  return <span aria-hidden="true" className="text-xl text-[color:var(--st-brown)]">{glyph}</span>;
}

function MetricSelect({ id, label, value, labels, onChange }: { id: string; label: string; value: OverlayMetric; labels: Record<OverlayMetric, string>; onChange: (value: OverlayMetric) => void }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as OverlayMetric)} className="st-field">
        {OVERLAY_METRICS.map((metric) => <option key={metric} value={metric}>{labels[metric]}</option>)}
      </select>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 text-sm">
      <dt className="text-[color:var(--st-text-soft)]">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
