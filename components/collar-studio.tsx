"use client";

import { useLocale } from "@/components/locale-provider";
import { CollarProvider, useCollar } from "@/components/collar/collar-provider";
import { PetThemeController } from "@/components/pet-theme-controller";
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
import { BackFromUrlLink, useBackHref, useHereHref, useWithBack } from "@/components/storybook/story-back";
import { collarGalleryHref, withBack } from "@/lib/back-link";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { settingsPagePath } from "@/lib/pet-family";
import { formatWalkDuration } from "@/lib/pet-walks";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { COLLAR_PHOTO_ACCEPT, processCollarPhoto, validateCollarPhotoFile } from "@/lib/collar-photo";
import { collarContactStorageKey, COLLAR_CONTACT_MAX_LENGTH, validateCollarContactPhone } from "@/lib/collar-contact";
import { buildCollarNotices, type CollarNotice } from "@/lib/collar-notifications";

export type CollarStep = "hub" | "face" | "info" | "send" | "contact" | "notifications" | "motion";
type CollarPetChoice = { petId: string; petName: string; lifeStatus: LifeStatus | null; avatarUrl: string | null };
type CollarPhotoLayout = "centered" | "fit" | "frame";
type CollarGalleryChoice = { id: string; url: string; thumbUrl: string; title: string; kind: "archive" | "polaroid" | "local"; entryId?: string; assetId?: string; createdAt?: string; dataUrl?: string };
type CollarPhotoDraft = { kind: "archive"; entryId: string; assetId: string } | { kind: "polaroid"; resultId: string; dataUrl?: string } | { kind: "local"; id: string; dataUrl: string };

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
  draftArchivePhoto = null,
  petChoices = [],
  result = null,
  polaroidResultId = null,
}: {
  step: CollarStep;
  pet?: { petId: string; petName: string; ownerUserId?: string | null; lifeStatus?: LifeStatus | null; avatarUrl?: string | null } | null;
  archivePhoto?: { entryId: string; assetId: string } | null;
  draftArchivePhoto?: { entryId: string; assetId: string } | null;
  petChoices?: CollarPetChoice[];
  result?: string | null;
  polaroidResultId?: string | null;
}) {
  return (
    <CollarProvider pet={pet}>
      <CollarStudio step={step} pet={pet} archivePhoto={archivePhoto} draftArchivePhoto={draftArchivePhoto} petChoices={petChoices} result={result} polaroidResultId={polaroidResultId} />
    </CollarProvider>
  );
}

export function CollarStudio({ step, pet = null, archivePhoto = null, draftArchivePhoto = null, petChoices = [], result = null, polaroidResultId = null }: { step: CollarStep; pet?: { petId: string; petName: string; ownerUserId?: string | null; lifeStatus?: LifeStatus | null; avatarUrl?: string | null } | null; archivePhoto?: { entryId: string; assetId: string } | null; draftArchivePhoto?: { entryId: string; assetId: string } | null; petChoices?: CollarPetChoice[]; result?: string | null; polaroidResultId?: string | null }) {
  const router = useRouter();
  const { lang } = useLocale();
  const t = COPY[lang === "en" ? "en" : "ko"];
  const labels = collarLabels(lang === "en" ? "en" : "ko");
  const copy = petFirstCopy(lang);
  const collar = useCollar();
  const [phonePhotoSelected, setPhonePhotoSelected] = useState(false);
  const [applyRequested, setApplyRequested] = useState(false);
  const [applyError, setApplyError] = useState(false);
  const [draftPhoto, setDraftPhoto] = useState<CollarPhotoDraft | null>(() => {
    const initialArchive = archivePhoto ?? draftArchivePhoto;
    if (initialArchive) return { kind: "archive", ...initialArchive };
    return polaroidResultId ? { kind: "polaroid", resultId: polaroidResultId } : null;
  });
  const name = collar.pet?.petName || (lang === "en" ? "Your pet" : "우리 아이");
  const sendable = canSendToDevice(collar.device.link, { ...collar.config, deviceId: collar.device.deviceId });
  const busy = collar.transfer === "queued" || collar.transfer === "transferring" || collar.transfer === "awaiting_ack";
  const petId = collar.pet?.petId ?? null;
  const faceHref = withPet(PATHS.face, petId);
  const sendHref = withPet(PATHS.send, petId);
  const collarHubHref = withPet(PATHS.hub, petId);
  const contactHref = withPet(PATHS.contact, petId);
  const notificationsHref = withPet(PATHS.notifications, petId);
  const motionHref = withPet(PATHS.motion, petId);
  const hubHref = withPet("/my/device", petId);
  const designStep = step === "info";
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
  useEffect(() => {
    if (step !== "face") return;
    if (archivePhoto) setDraftPhoto({ kind: "archive", ...archivePhoto });
    else if (draftArchivePhoto) setDraftPhoto({ kind: "archive", ...draftArchivePhoto });
    else if (polaroidResultId) setDraftPhoto((current) => current?.kind === "polaroid" && current.resultId === polaroidResultId ? current : { kind: "polaroid", resultId: polaroidResultId });
    else if (!new URL(here, "http://soultrace.local").searchParams.has("draftLocal")) setDraftPhoto(null);
  }, [archivePhoto, draftArchivePhoto, here, petId, polaroidResultId, step]);
  const selectedArchive = archivePhoto ?? storedArchivePhoto;
  const archivePhotoUrl = selectedArchive && petId
    ? `/api/my/pets/${encodeURIComponent(petId)}/memories/${encodeURIComponent(selectedArchive.entryId)}/assets/${encodeURIComponent(selectedArchive.assetId)}`
    : null;
  const sendResultHref = useCallback((value: string) => {
    const target = new URL(sendHref, "http://soultrace.local");
    target.searchParams.set("result", value);
    return withBack(`${target.pathname}${target.search}`, here);
  }, [here, sendHref]);
  useEffect(() => {
    if (!applyRequested || step !== "face") return;
    if (collar.transfer === "applied") {
      setApplyRequested(false);
      router.push(sendResultHref("real"));
    } else if (collar.transfer === "failed" || collar.transfer === "canceled") {
      setApplyRequested(false);
      router.push(sendResultHref("failed"));
    }
  }, [applyRequested, collar.transfer, router, sendResultHref, step]);

  const applyDesign = () => {
    setApplyError(false);
    if (draftPhoto?.kind === "archive") {
      if (!collar.setArchivePhoto({ entryId: draftPhoto.entryId, assetId: draftPhoto.assetId })) {
        setApplyError(true);
        return;
      }
      collar.setPhotoDataUrl(null);
      collar.edit({ type: "archive_photo", assetId: draftPhoto.assetId });
    } else if (draftPhoto?.kind === "polaroid" && draftPhoto.dataUrl) {
      if (!collar.setPhotoDataUrl(draftPhoto.dataUrl)) {
        setApplyError(true);
        return;
      }
      if (!collar.setArchivePhoto(null)) {
        setApplyError(true);
        return;
      }
      collar.edit({ type: "local_photo" });
    } else if (draftPhoto?.kind === "local") {
      if (!collar.setPhotoDataUrl(draftPhoto.dataUrl)) {
        setApplyError(true);
        return;
      }
      if (!collar.setArchivePhoto(null)) {
        setApplyError(true);
        return;
      }
      collar.edit({ type: "local_photo" });
    }
    if (draftPhoto && petId) {
      try { window.sessionStorage.removeItem(`soultrace:collar:draft-photo:${petId}`); } catch { /* Draft preview remains in memory. */ }
    }
    const photoDesign = Boolean(draftPhoto) || collar.config.face === "photo";
    const demoConnected = collar.device.link === "connected" && (collar.device.simulated || collar.simulated);
    const realConnected = collar.device.link === "connected" && !collar.device.simulated && !collar.simulated;
    if (demoConnected) {
      router.push(sendResultHref("demo"));
      return;
    }
    if (photoDesign) {
      router.push(sendResultHref(realConnected ? "unsupported" : "waiting"));
      return;
    }
    if (realConnected && sendable) {
      setApplyRequested(true);
      collar.send();
      return;
    }
    router.push(sendResultHref("waiting"));
  };

  return (
    <div className={`${step === "hub" || step === "face" || step === "send" ? "st-paper st-body !bg-[#F8F5EE] !bg-none" : "st-paper st-grain st-body"} flex min-h-[100svh] w-full flex-col overflow-x-clip text-[#2F352D] ${lang === "ko" ? "break-keep" : ""}`}>
      <PetThemeController petId={petId} lifeStatus={homeStatus} />
      <main className={`mx-auto w-full ${step === "hub" || step === "face" || step === "send" ? "max-w-md px-5 pb-8 pt-0" : "max-w-xl px-4 pb-8 pt-5 sm:pt-8"} flex-1`}>
        {step === "hub" ? <CollarHubHeader petId={petId} backLabel={lang === "en" ? "Back" : "뒤로"} /> : step === "face" ? <CollarDesignHeader petName={name} fallbackHref={hubHref} /> : step === "send" ? <CollarStatusHeader petId={petId} petName={name} /> : <StoryBrandHeader
          backHref={step === "info" ? faceHref : collarHubHref}
          backLabel={step === "info" ? undefined : t.backToCollar}
          homeHref={storyHomeHref(petId, true, homeStatus)}
          settingsHref={settingsPagePath(petId)}
          settingsLabel={copy.settingsTitle}
        />}
        {designStep ? (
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

        {step === "hub" || step === "face" || step === "send" || step === "contact" || step === "notifications" || step === "motion" ? null : (
          <section className="st-rise mt-6" aria-labelledby="collar-title">
            <p className="st-eyebrow">{t.infoEyebrow}</p>
            <h1 id="collar-title" className="st-headline mt-2 whitespace-pre-line text-[1.75rem]">
              {t.infoTitle}
            </h1>
            <p className="mt-2 text-sm text-[color:var(--st-text-soft)]">
              {t.infoBody}
            </p>
          </section>
        )}

        {step === "hub" ? <HubPanel t={t} name={name} petId={petId} avatarUrl={pet?.avatarUrl ?? null} pets={petChoices} /> : step === "contact" ? (
          <div className="mt-6">
            <CollarContactPanel key={`${pet?.ownerUserId ?? "guest"}:${petId ?? "none"}`} name={name} petId={petId} ownerUserId={pet?.ownerUserId ?? null} />
          </div>
        ) : step === "notifications" ? (
          <div className="mt-6"><CollarNotificationsPanel t={t} id="collar-alerts" /></div>
        ) : step === "face" || step === "send" ? null : (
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

        {step === "face" ? <CollarDesignScreen t={t} labels={labels} name={name} petId={petId} archiveHref={archiveHref} here={here} archivePhoto={archivePhoto ?? draftArchivePhoto} archivePhotoUrl={archivePhotoUrl} polaroidResultId={polaroidResultId} draftPhoto={draftPhoto} applyError={applyError} onDraftPhotoChange={setDraftPhoto} onPhonePhotoSelected={() => setPhonePhotoSelected(true)} /> : null}
        {step === "info" ? <InfoPanel t={t} labels={labels} nextHref={withBack(sendHref, here)} /> : null}
        {step === "send" ? <SendPanel t={t} labels={labels} sendable={sendable} busy={busy} result={result} petId={petId} petName={name} here={here} photoUrl={archivePhotoUrl ?? collar.photoDataUrl ?? pet?.avatarUrl ?? null} /> : null}
      </main>
      {step === "hub" ? <CollarHubFooter href={withBack(faceHref, here)} label={lang === "en" ? "Customize Collar" : "목걸이 꾸미기"} /> : step === "face" ? <CollarApplyFooter label={lang === "en" ? "Apply to Collar" : "목걸이에 적용하기"} busy={applyRequested} preparing={(draftPhoto?.kind === "polaroid" && !draftPhoto.dataUrl) || (draftPhoto?.kind === "local" && !draftPhoto.dataUrl)} onApply={applyDesign} onCancel={collar.cancel} /> : step === "send" ? null : <StoryTabbar current="pet" {...storyTabProps(copy, petId, true, homeStatus)} />}
    </div>
  );
}

type CollarCopy = (typeof COPY)[keyof typeof COPY];

function HubPanel({ t, name, petId, avatarUrl, pets }: { t: CollarCopy; name: string; petId: string | null; avatarUrl: string | null; pets: CollarPetChoice[] }) {
  const backToOrigin = useBackHref(withPet("/my/devices", petId));
  const { lang } = useLocale();
  const en = lang === "en";
  const status = (value: LifeStatus | null) => value === "living" ? (en ? "Living together" : "함께 살고 있어요") : value === "memorial" ? (en ? "In memory" : "추억 속에 있어요") : (en ? "Status not set" : "상태 미지정");
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3 pb-5">
      <section className="flex flex-col items-center gap-3 rounded-2xl border border-[#E5DFD3] bg-white px-5 py-5 text-center" aria-label={en ? "Collar display preview" : "목걸이 화면 미리보기"}>
        <span className="rounded-full border border-[#E5DFD3] bg-[#F3EFE6] px-3 py-1 text-[11px] font-medium text-[#5E6058]">{en ? "Preview" : "미리보기"}</span>
        <div className="size-32 shrink-0 overflow-hidden rounded-full border-4 border-[#E5DFD3] bg-[#F3EFE6] p-1.5 shadow-sm">
          <div className="relative size-full overflow-hidden rounded-full bg-[#E9E3D7]">
            {avatarUrl ? <img src={avatarUrl} alt={en ? `${name}'s profile photo on the Collar` : `${name} 프로필 사진 목걸이 미리보기`} className="absolute inset-0 size-full rounded-full object-cover" /> : null}
          </div>
        </div>
        <div><h2 className="text-base font-semibold text-[#2F352D]">{en ? `${name}'s Collar display` : `${name}의 목걸이 화면`}</h2><p className="mt-2 text-xs leading-5 text-[#5E6058]">{en ? "Your selected pet photo appears on the display preview." : "선택한 아이의 프로필 사진을 화면 미리보기에 표시해요."}</p></div>
      </section>

      <CollarConnectionPanel t={t} name={name} />

      <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4" aria-labelledby="collar-pet-assignment">
        <h2 id="collar-pet-assignment" className="text-xs font-semibold text-[#5E6058]">{en ? "Pet assigned to this Collar" : "이 Collar와 연결할 아이"}</h2>
        {pets.length ? <div className="mt-2 grid grid-cols-3 gap-1.5">{pets.map((item) => {
          const selected = item.petId === petId;
          const unavailable = item.lifeStatus === "memorial";
          const cardClass = `flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-center text-xs font-semibold ${selected ? "border-2 border-[#526447] bg-[#F3EFE6] text-[#526447]" : unavailable ? "border-[#D3C9DC] bg-[#EEE9F1] text-[#372B46]" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`;
          const label = <><span className="max-w-full truncate">{item.petName}</span>{unavailable ? <span className="sr-only">{status(item.lifeStatus)}</span> : selected ? <span aria-hidden="true">✓</span> : null}</>;
          return selected ? <span key={item.petId} aria-current="true" className={cardClass}>{label}</span> : unavailable ? <span key={item.petId} aria-disabled="true" title={status(item.lifeStatus)} className={cardClass}>{label}</span> : <Link key={item.petId} href={withBack(`/my/device?pet=${encodeURIComponent(item.petId)}`, backToOrigin)} className={`${cardClass} hover:bg-[#F3EFE6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]`}>{label}</Link>;
        })}</div> : <p className="mt-2 text-sm text-[#77786F]">{en ? "No registered pets are available." : "선택할 수 있는 등록된 아이가 없어요."}</p>}
        <p className="mt-2 text-[11px] leading-4 text-[#77786F]">{en ? "Memorial profiles cannot be assigned to a Collar." : "추억 공간으로 전환된 프로필은 Collar에 연결할 수 없어요."}</p>
      </section>
    </div>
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
  const [demoDialogOpen, setDemoDialogOpen] = useState(false);
  const [demoDeviceSelected, setDemoDeviceSelected] = useState(true);
  const [demoPairingBusy, setDemoPairingBusy] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);
  const fill = (text: string) => text.replaceAll("%NAME%", name);
  const connected = collar.device.link === "connected";
  const real = connected && !collar.device.simulated && !collar.simulated;
  const demoConnected = connected && !real;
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
  const lastSync = real && collar.lastSyncAt && Number.isFinite(Date.parse(collar.lastSyncAt))
    ? new Intl.DateTimeFormat(lang === "en" ? "en-US" : "ko-KR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(collar.lastSyncAt))
    : null;
  const stageStatus = (kind: "permission" | "nearby" | "connection") => {
    if (kind === "permission") {
      if (real) return { state: "done", text: lang === "en" ? "Allowed" : "허용됨" };
      if (demoConnected) return { state: "pending", text: lang === "en" ? "Skipped in demo mode" : "데모 모드에서는 건너뜀" };
      if (collar.connecting) return { state: "loading", text: lang === "en" ? "Waiting for browser permission" : "브라우저 권한 확인 중" };
      if (collar.support === "available") return { state: "pending", text: lang === "en" ? "Ready to request" : "권한 요청 가능" };
      return { state: "pending", text: supportNote ?? (lang === "en" ? "Checking support" : "지원 확인 중") };
    }
    if (kind === "nearby") {
      if (real && collar.pairing === "paired") return { state: "done", text: lang === "en" ? "Paired" : "페어링됨" };
      if (demoConnected) return { state: "done", text: lang === "en" ? "Demo Collar paired" : "데모 Collar 페어링됨" };
      if (demoPairingBusy || pairingBusy || collar.connecting) return { state: "loading", text: lang === "en" ? "Finding and pairing" : "기기 검색 및 페어링 중" };
      if (real && collar.pairing === "not_paired") return { state: "pending", text: lang === "en" ? "Device found · ready to pair" : "기기 찾음 · 페어링 대기" };
      if (collar.pairing === "other_device") return { state: "pending", text: lang === "en" ? "Paired to another device" : "다른 기기에 페어링됨" };
      if (collar.pairing === "unavailable") return { state: "pending", text: lang === "en" ? "Pairing unavailable" : "페어링할 수 없음" };
      return { state: "pending", text: lang === "en" ? "Waiting to find a device" : "기기 검색 대기 중" };
    }
    if (real && collar.pairing === "paired") return { state: "done", text: lang === "en" ? "Connected" : "연결됨" };
    if (demoConnected) return { state: "done", text: lang === "en" ? "Demo connection active" : "데모 연결 중" };
    if (collar.connecting || collar.device.link === "reconnecting") return { state: "loading", text: lang === "en" ? "Connecting" : "연결 중" };
    if (collar.device.link === "error" || collar.connectError) return { state: "pending", text: lang === "en" ? "Connection failed" : "연결 실패" };
    if (real) return { state: "pending", text: lang === "en" ? "Finish pairing to connect" : "페어링을 완료해 주세요" };
    return { state: "pending", text: lang === "en" ? "Not connected" : "연결되지 않음" };
  };
  const stages = [
    { key: "permission" as const, title: lang === "en" ? "Bluetooth permission" : "블루투스 권한" },
    { key: "nearby" as const, title: lang === "en" ? "Find nearby devices · Pairing" : "주변 기기 찾기 · 페어링" },
    { key: "connection" as const, title: lang === "en" ? "Connection complete" : "연결 완료" },
  ];

  return (
    <section id="collar-connect" className="scroll-mt-6 rounded-2xl border border-[#E5DFD3] bg-white px-4 py-4 text-sm" aria-labelledby="collar-connect-title">
      <div className="mb-4 border-b border-[#E5DFD3] pb-3">
        <div className="mb-2 flex items-center gap-2"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#F3EFE6] text-[#526447]"><BluetoothIcon/></span><h2 id="collar-connect-title" className="text-sm font-semibold text-[#2F352D]">{lang === "en" ? "Bluetooth connection" : "블루투스 연결"}</h2></div>
        <ol className="divide-y divide-[#E5DFD3]" aria-label={lang === "en" ? "Bluetooth connection steps" : "블루투스 연결 단계"}>{stages.map((stage) => {
          const current = stageStatus(stage.key);
          return <li key={stage.key} className="flex items-start gap-3 py-2.5" aria-live="polite">
            <span aria-hidden="true" className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${current.state === "done" ? "bg-[#526447] text-white" : current.state === "loading" ? "border-2 border-[#C6D0B8] border-t-[#526447] animate-spin" : "border border-[#9BAA8D] bg-transparent"}`}>
              {current.state === "done" ? <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2"><path d="m3 8 3 3 7-7"/></svg> : null}
            </span>
            <span className="min-w-0 flex-1"><span className="block font-medium leading-5 text-[#2F352D]">{stage.title}</span><span className={`mt-0.5 block break-words text-xs leading-5 ${current.state === "done" ? "text-[#526447]" : "text-[#5E6058]"}`}>{current.text}</span></span>
          </li>;
        })}</ol>
      </div>
      <dl className="mt-4 grid gap-2 text-xs">
        {real && typeof collar.device.batteryPercent === "number" && collar.device.batteryPercent >= 0 && collar.device.batteryPercent <= 100 ? (
          <div className="flex justify-between gap-3"><dt className="text-[color:var(--st-text-soft)]">{t.battery}</dt><dd className="font-medium">{collar.device.batteryPercent}%</dd></div>
        ) : null}
        {lastSync ? <div className="flex justify-between gap-3"><dt className="text-[color:var(--st-text-soft)]">{t.lastSync}</dt><dd className="text-right font-medium">{lastSync}</dd></div> : null}
      </dl>


      {phaseText || outcomeText ? <p role="status" className="mt-2 text-xs text-[#5E6058]">{phaseText ?? outcomeText}</p> : null}

      <div className="mt-4 grid gap-2">
        {!connected ? <button type="button" disabled={busy} onClick={() => { if (collar.support === "available") void collar.connectBluetooth(); else setDemoDialogOpen(true); }} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#526447] px-4 text-sm font-semibold text-white disabled:opacity-50"><BluetoothIcon/>{lang === "en" ? "Connect via Bluetooth" : "블루투스로 연결"}</button> : null}
        {real && collar.pairing === "not_paired" ? <button type="button" disabled={busy || pairingBusy} onClick={() => { setPairingBusy(true); void collar.pairCollar().catch(() => undefined).finally(() => setPairingBusy(false)); }} className="st-btn st-btn-quiet w-full">{pairingBusy ? (lang === "en" ? "Pairing…" : "페어링 중…") : fill(t.pair)}</button> : null}
        {connected && (collar.device.simulated || collar.pairing === "paired") ? <button type="button" disabled={busy} onClick={() => void collar.syncNow()} className="st-btn st-btn-sage w-full">{phaseText ?? t.syncNow}</button> : null}
        {connected ? <button type="button" disabled={collar.syncPhase !== "idle" || collar.device.link === "reconnecting"} onClick={() => { setDemoDialogOpen(false); setDemoPairingBusy(false); void collar.disconnect(); }} className="st-btn st-btn-quiet w-full">{t.disconnect}</button> : null}
      </div>
      {demoDialogOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2F352D]/45 px-5 py-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !demoPairingBusy) setDemoDialogOpen(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="collar-demo-dialog-title" className="w-full max-w-sm rounded-2xl border border-[#E5DFD3] bg-[#F8F5EE] p-5 shadow-xl">
          <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl border border-[#E5DFD3] bg-white text-[#526447]"><BluetoothIcon/></span><div className="min-w-0"><h3 id="collar-demo-dialog-title" className="text-base font-semibold text-[#2F352D]">{lang === "en" ? "Choose a Collar" : "Collar 선택"}</h3><p className="mt-1 text-xs leading-5 text-[#5E6058]">{lang === "en" ? "Demo mode · no real Bluetooth device will be paired." : "데모 모드 · 실제 블루투스 기기와 페어링되지 않아요."}</p></div></div>
          <p className="mb-2 mt-5 text-xs font-semibold text-[#5E6058]">{lang === "en" ? "Nearby devices" : "주변 기기"}</p>
          <button type="button" aria-pressed={demoDeviceSelected} onClick={() => setDemoDeviceSelected((value) => !value)} className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left ${demoDeviceSelected ? "border-2 border-[#526447] bg-white text-[#2F352D]" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`}><span className="flex min-w-0 items-center gap-3"><BluetoothIcon/><span className="min-w-0"><span className="block break-words text-sm font-semibold">SoulTrace Collar</span><span className="mt-0.5 block text-xs text-[#77786F]">{lang === "en" ? "Demo device · no hardware" : "데모 기기 · 하드웨어 없음"}</span></span></span><span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full border ${demoDeviceSelected ? "border-[#526447] bg-[#526447] text-white" : "border-[#9BAA8D]"}`}>{demoDeviceSelected ? "✓" : null}</span></button>
          <div className="mt-5 grid grid-cols-2 gap-2"><button type="button" disabled={demoPairingBusy} onClick={() => setDemoDialogOpen(false)} className="min-h-11 rounded-full border border-[#E5DFD3] bg-white px-4 text-sm font-semibold text-[#2F352D] disabled:opacity-50">{lang === "en" ? "Cancel" : "취소"}</button><button type="button" disabled={!demoDeviceSelected || demoPairingBusy} onClick={() => { setDemoPairingBusy(true); void collar.connect().then(() => setDemoDialogOpen(false)).finally(() => setDemoPairingBusy(false)); }} className="min-h-11 rounded-full bg-[#526447] px-4 text-sm font-semibold text-white disabled:opacity-50">{demoPairingBusy ? (lang === "en" ? "Pairing…" : "페어링 중…") : lang === "en" ? "Pair" : "페어링"}</button></div>
        </section>
      </div> : null}
      {real ? <p className="mt-3 text-xs leading-5 text-[color:var(--st-text-soft)]">{t.foregroundNote}</p> : null}
    </section>
  );
}

function BluetoothIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m7 7 10 10-5 5V2l5 5L7 17"/></svg>;
}

function CollarHubHeader({ petId, backLabel }: { petId: string | null; backLabel: string }) {
  return <header className="sticky top-0 z-20 -mx-5 mb-3 border-b border-[#E5DFD3] bg-[#F8F5EE] px-5 py-3"><div className="mx-auto grid max-w-md grid-cols-[2.5rem_1fr_2.5rem] items-center"><BackFromUrlLink fallback={withPet("/my/devices", petId)} ariaLabel={backLabel} className="inline-flex size-10 items-center justify-center rounded-full text-xl text-[#2F352D]">←</BackFromUrlLink><h1 className="st-headline text-center text-lg text-[#2F352D]">SoulTrace Collar</h1><span aria-hidden="true" className="size-10"/></div></header>;
}

function CollarHubFooter({ href, label }: { href: string; label: string }) {
  return <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E5DFD3] bg-[#F8F5EE] px-5 py-3"><div className="mx-auto w-full max-w-[408px]"><Link href={href} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#43543A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447]">{label}</Link></div></footer>;
}

function CollarApplyFooter({ label, busy, preparing, onApply, onCancel }: { label: string; busy: boolean; preparing: boolean; onApply: () => void; onCancel: () => void }) {
  const { lang } = useLocale();
  return <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur"><div className="mx-auto w-full max-w-md"><button type="button" disabled={busy || preparing} onClick={onApply} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#526447] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#43543A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] disabled:opacity-60">{busy ? (lang === "en" ? "Applying…" : "적용 중…") : preparing ? (lang === "en" ? "Preparing photo…" : "사진 준비 중…") : label}</button>{busy ? <button type="button" onClick={onCancel} className="mt-1 min-h-8 w-full text-xs font-semibold text-[#5E6058] underline underline-offset-2">{lang === "en" ? "Cancel transfer" : "전송 취소"}</button> : null}</div></footer>;
}

function CollarDesignHeader({ petName, fallbackHref }: { petName: string; fallbackHref: string }) {
  const { lang } = useLocale();
  return <header className="sticky top-0 z-20 -mx-5 mb-4 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur"><div className="mx-auto grid max-w-md grid-cols-[2.5rem_1fr_auto] items-center gap-2"><BackFromUrlLink fallback={fallbackHref} ariaLabel={lang === "en" ? "Back" : "뒤로"} className="inline-flex size-10 items-center justify-center rounded-full text-xl text-[#2F352D]">←</BackFromUrlLink><h1 className="st-headline truncate text-center text-lg text-[#2F352D]">{lang === "en" ? "Customize Collar" : "목걸이 꾸미기"}</h1><span className="max-w-20 truncate rounded-full border border-[#E5DFD3] bg-white px-2.5 py-1 text-xs font-medium text-[#5E6058]" aria-label={lang === "en" ? "Selected pet" : "선택한 아이"}>{petName}</span></div></header>;
}

function CollarStatusHeader({ petId, petName }: { petId: string | null; petName: string }) {
  const { lang } = useLocale();
  const fallback = withPet("/my/devices", petId);
  return <header className="sticky top-0 z-20 -mx-5 mb-4 border-b border-[#E5DFD3] bg-[#F8F5EE]/95 px-5 py-3 backdrop-blur"><div className="mx-auto grid max-w-md grid-cols-[2.5rem_1fr_auto] items-center gap-2"><BackFromUrlLink fallback={fallback} ariaLabel={lang === "en" ? "Back" : "뒤로"} className="inline-flex size-10 items-center justify-center rounded-full text-xl text-[#2F352D]">←</BackFromUrlLink><h1 className="st-headline truncate text-center text-lg text-[#2F352D]">{lang === "en" ? "Collar Connection Status" : "목걸이 연결 상태"}</h1><span className="max-w-20 truncate rounded-full border border-[#E5DFD3] bg-white px-2.5 py-1 text-xs font-medium text-[#5E6058]">{petName}</span></div></header>;
}

function CollarDesignScreen({ t, labels, name, petId, archiveHref, here, archivePhoto, archivePhotoUrl, polaroidResultId, draftPhoto, applyError, onDraftPhotoChange, onPhonePhotoSelected }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; name: string; petId: string | null; archiveHref: string; here: string; archivePhoto: { entryId: string; assetId: string } | null; archivePhotoUrl: string | null; polaroidResultId: string | null; draftPhoto: CollarPhotoDraft | null; applyError: boolean; onDraftPhotoChange: (draft: CollarPhotoDraft | null) => void; onPhonePhotoSelected: () => void }) {
  const collar = useCollar();
  const { lang } = useLocale();
  const en = lang === "en";
  const [layout, setLayout] = useState<CollarPhotoLayout>("centered");
  const [gallery, setGallery] = useState<CollarGalleryChoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [galleryError, setGalleryError] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const [devicePhotoError, setDevicePhotoError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [choosingId, setChoosingId] = useState<string | null>(null);
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [previewCleared, setPreviewCleared] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const draftArchiveUrl = draftPhoto?.kind === "archive" && petId
    ? `/api/my/pets/${encodeURIComponent(petId)}/memories/${encodeURIComponent(draftPhoto.entryId)}/assets/${encodeURIComponent(draftPhoto.assetId)}`
    : null;
  const draftPolaroidUrl = draftPhoto?.kind === "polaroid"
    ? draftPhoto.dataUrl ?? `/api/account-result/seasonal-polaroid?resultId=${encodeURIComponent(draftPhoto.resultId)}`
    : null;
  const draftLocalUrl = draftPhoto?.kind === "local" ? draftPhoto.dataUrl : null;
  const photoUrl = previewCleared ? null : pendingPreviewUrl ?? draftArchiveUrl ?? draftPolaroidUrl ?? draftLocalUrl ?? archivePhotoUrl ?? collar.photoDataUrl;
  const layoutStorageKey = petId ? `soultrace:collar:preview-layout:${petId}` : null;

  function archiveHrefWithDraft() {
    if (!petId) return archiveHref;
    const current = new URL(here, "http://soultrace.local");
    for (const key of ["entry", "asset", "polaroid", "draftEntry", "draftAsset", "draftPolaroid", "draftLocal"]) current.searchParams.delete(key);
    if (draftPhoto?.kind === "archive") {
      current.searchParams.set("draftEntry", draftPhoto.entryId);
      current.searchParams.set("draftAsset", draftPhoto.assetId);
    } else if (draftPhoto?.kind === "polaroid") {
      current.searchParams.set("draftPolaroid", draftPhoto.resultId);
    } else if (draftPhoto?.kind === "local") {
      current.searchParams.set("draftLocal", "1");
    }
    return collarGalleryHref(petId, `${current.pathname}${current.search}`);
  }

  function persistLocalDraftForArchive() {
    if (!petId || draftPhoto?.kind !== "local") return;
    try { window.sessionStorage.setItem(`soultrace:collar:draft-photo:${petId}`, JSON.stringify(draftPhoto)); } catch { /* Current preview remains available until navigation. */ }
  }

  useEffect(() => {
    if (!layoutStorageKey) return;
    const stored = window.sessionStorage.getItem(layoutStorageKey);
    if (stored === "centered" || stored === "fit" || stored === "frame") setLayout(stored);
  }, [layoutStorageKey]);

  useEffect(() => {
    if (!petId || !new URL(here, "http://soultrace.local").searchParams.has("draftLocal")) return;
    try {
      const raw = window.sessionStorage.getItem(`soultrace:collar:draft-photo:${petId}`);
      if (!raw) return;
      const value = JSON.parse(raw) as { kind?: unknown; id?: unknown; dataUrl?: unknown };
      if (value.kind === "local" && typeof value.id === "string" && typeof value.dataUrl === "string") {
        onDraftPhotoChange({ kind: "local", id: value.id, dataUrl: value.dataUrl });
      }
    } catch {
      setPhotoError(true);
    }
  }, [here, onDraftPhotoChange, petId]);

  useEffect(() => {
    if (!petId) return;
    const controller = new AbortController();
    setLoading(true);
    void fetch(`/api/my/pets/${encodeURIComponent(petId)}/memories?scope=photo`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("gallery unavailable");
        return await response.json() as {
          timeline?: Array<{ entryId?: string; title?: string | null; happenedOn?: string | null; createdAt?: string; assets?: Array<{ assetId?: string; url?: string; thumbUrl?: string | null; contentType?: string | null }> }>;
          polaroids?: Array<{ resultId?: string; imageUrl?: string; createdAt?: string; memo?: string; petName?: string }>;
        };
      })
      .then((payload) => {
        const photos: CollarGalleryChoice[] = (payload.timeline ?? []).flatMap((entry) => (entry.assets ?? []).flatMap((asset) => {
          if (!entry.entryId || !asset.assetId || !asset.url || (asset.contentType && !asset.contentType.startsWith("image/"))) return [];
          return [{ id: `archive:${entry.entryId}:${asset.assetId}`, entryId: entry.entryId, assetId: asset.assetId, url: asset.url, thumbUrl: asset.thumbUrl || asset.url, title: entry.title || (en ? "Saved photo" : "저장된 사진"), kind: "archive" as const, createdAt: entry.happenedOn || entry.createdAt }];
        }));
        const polaroids: CollarGalleryChoice[] = (payload.polaroids ?? []).flatMap((item) => item.resultId && item.imageUrl ? [{ id: `polaroid:${item.resultId}`, url: item.imageUrl, thumbUrl: item.imageUrl, title: item.petName || (en ? "Saved Polaroid" : "저장된 폴라로이드"), kind: "polaroid" as const, createdAt: item.createdAt }] : []);
        setGallery([...photos, ...polaroids].sort((left, right) => (right.createdAt ?? "").localeCompare(left.createdAt ?? "")));
        setGalleryError(false);
      })
      .catch((error: unknown) => { if (!(error instanceof DOMException && error.name === "AbortError")) setGalleryError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [en, petId]);

  useEffect(() => {
    if (draftPhoto?.kind === "archive") setSelectedId(`archive:${draftPhoto.entryId}:${draftPhoto.assetId}`);
    else if (draftPhoto?.kind === "polaroid") setSelectedId(`polaroid:${draftPhoto.resultId}`);
    else if (draftPhoto?.kind === "local") setSelectedId(draftPhoto.id);
    else if (archivePhoto) setSelectedId(`archive:${archivePhoto.entryId}:${archivePhoto.assetId}`);
    else if (collar.archivePhoto && collar.config.face === "photo") setSelectedId(`archive:${collar.archivePhoto.entryId}:${collar.archivePhoto.assetId}`);
    else if (polaroidResultId) setSelectedId(`polaroid:${polaroidResultId}`);
    else if (collar.config.face === "photo" && collar.config.assetId) setSelectedId((value) => value ?? `asset:${collar.config.assetId}`);
  }, [archivePhoto, collar.archivePhoto, collar.config.assetId, collar.config.face, draftPhoto, polaroidResultId]);

  useEffect(() => {
    if (!polaroidResultId || !petId) return;
    const controller = new AbortController();
    const securePolaroidUrl = `/api/account-result/seasonal-polaroid?resultId=${encodeURIComponent(polaroidResultId)}`;
    setChoosingId(`polaroid:${polaroidResultId}`);
    setPendingPreviewUrl(securePolaroidUrl);
    void fetch(securePolaroidUrl, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("saved Polaroid unavailable");
        return await response.blob();
      })
      .then(async (blob) => {
        const file = new File([blob], `polaroid-${polaroidResultId}.jpg`, { type: blob.type || "image/jpeg" });
        const problem = validateCollarPhotoFile(file);
        if (problem) throw new Error(problem);
        const dataUrl = await processCollarPhoto(file);
        onDraftPhotoChange({ kind: "polaroid", resultId: polaroidResultId, dataUrl });
        setPendingPreviewUrl(null);
        setPhotoError(false);
      })
      .catch((error: unknown) => { if (!(error instanceof DOMException && error.name === "AbortError")) { setPendingPreviewUrl(null); setPhotoError(true); } })
      .finally(() => { if (!controller.signal.aborted) setChoosingId(null); });
    return () => controller.abort();
  }, [onDraftPhotoChange, petId, polaroidResultId]);

  async function selectPhoto(choice: CollarGalleryChoice) {
    setPreviewCleared(false);
    const previousSelectedId = selectedId;
    setPhotoError(false);
    setDevicePhotoError(null);
    setSelectedId(choice.id);
    setPendingPreviewUrl(choice.url);
    setChoosingId(choice.id);
    try {
      if (choice.kind === "local" && choice.dataUrl) {
        onDraftPhotoChange({ kind: "local", id: choice.id, dataUrl: choice.dataUrl });
        setPendingPreviewUrl(null);
      } else if (choice.kind === "archive" && choice.entryId && choice.assetId) {
        onDraftPhotoChange({ kind: "archive", entryId: choice.entryId, assetId: choice.assetId });
        setPendingPreviewUrl(null);
      } else {
        const response = await fetch(choice.url, { cache: "no-store" });
        if (!response.ok) throw new Error("photo unavailable");
        const blob = await response.blob();
        const file = new File([blob], `${choice.id}.jpg`, { type: blob.type || "image/jpeg" });
        const problem = validateCollarPhotoFile(file);
        if (problem) throw new Error(problem);
        const dataUrl = await processCollarPhoto(file);
        const resultId = choice.id.slice("polaroid:".length);
        onDraftPhotoChange({ kind: "polaroid", resultId, dataUrl });
        setPendingPreviewUrl(null);
      }
    } catch {
      onDraftPhotoChange(draftPhoto);
      setSelectedId(previousSelectedId);
      setPendingPreviewUrl(null);
      setPhotoError(true);
    } finally {
      setChoosingId(null);
    }
  }

  async function chooseDevicePhoto(file: File | null) {
    if (!file) return;
    setPreviewCleared(false);
    const previousSelectedId = selectedId;
    const id = `local:${file.name}:${file.lastModified}`;
    const previewUrl = URL.createObjectURL(file);
    setDevicePhotoError(null);
    setPhotoError(false);
    setSelectedId(id);
    setPendingPreviewUrl(previewUrl);
    setChoosingId("device-photo");
    const problem = validateCollarPhotoFile(file);
    if (problem) {
      URL.revokeObjectURL(previewUrl);
      setPendingPreviewUrl(null);
      setChoosingId(null);
      setSelectedId(previousSelectedId);
      setDevicePhotoError(problem === "size" ? t.uploadPhotoSizeError : t.uploadPhotoTypeError);
      return;
    }
    try {
      const dataUrl = await processCollarPhoto(file);
      onDraftPhotoChange({ kind: "local", id, dataUrl });
      setSelectedId(id);
      setPendingPreviewUrl(null);
    } catch {
      setPendingPreviewUrl(null);
      setSelectedId(previousSelectedId);
      setDevicePhotoError(t.uploadPhotoProcessError);
    } finally {
      URL.revokeObjectURL(previewUrl);
      setChoosingId(null);
    }
  }

  function removeDevicePhoto() {
    if (draftPhoto?.kind !== "local") return;
    const wasSelected = selectedId === draftPhoto.id;
    if (wasSelected && collar.photoDataUrl === draftPhoto.dataUrl) collar.setPhotoDataUrl(null);
    onDraftPhotoChange(null);
    if (petId) {
      try { window.sessionStorage.removeItem(`soultrace:collar:draft-photo:${petId}`); } catch { /* The in-memory draft is still removed. */ }
    }
    setPendingPreviewUrl(null);
    setPhotoError(false);
    setDevicePhotoError(null);
    if (wasSelected) setPreviewCleared(true);
  }

  const chooseLayout = (value: CollarPhotoLayout) => {
    setLayout(value);
    if (layoutStorageKey) window.sessionStorage.setItem(layoutStorageKey, value);
  };

  const layouts: Array<{ id: CollarPhotoLayout; label: string; hint: string }> = en
    ? [{ id: "centered", label: "Centered", hint: "Fill the round display" }, { id: "fit", label: "Zoom to Fit", hint: "Show the whole photo" }, { id: "frame", label: "Border Frame", hint: "Add a soft inner frame" }]
    : [{ id: "centered", label: "가운데 맞춤", hint: "둥근 화면을 채워요" }, { id: "fit", label: "전체 맞춤", hint: "사진 전체를 보여줘요" }, { id: "frame", label: "테두리 프레임", hint: "부드러운 안쪽 테두리" }];

  const selectedGalleryItem = draftPhoto?.kind === "archive"
    ? gallery.find((item) => item.kind === "archive" && item.entryId === draftPhoto.entryId && item.assetId === draftPhoto.assetId)
    : draftPhoto?.kind === "polaroid"
      ? gallery.find((item) => item.kind === "polaroid" && item.id === `polaroid:${draftPhoto.resultId}`)
      : null;
  const recentGallery = gallery.slice(0, 4);
  const visibleGallery = selectedGalleryItem && !recentGallery.some((item) => item.id === selectedGalleryItem.id)
    ? [...recentGallery, selectedGalleryItem]
    : recentGallery;
  const localDraftTile: CollarGalleryChoice | null = draftPhoto?.kind === "local"
    ? { id: draftPhoto.id, url: draftPhoto.dataUrl, thumbUrl: draftPhoto.dataUrl, title: en ? "Device photo" : "기기 사진", kind: "local", dataUrl: draftPhoto.dataUrl }
    : null;

  return <div className="pb-4">
    <section className="rounded-[24px] border border-[#E5DFD3] bg-white px-4 pb-5 pt-5 shadow-[0_8px_28px_-24px_rgba(47,53,45,.35)]" aria-label={en ? "Collar design preview" : "목걸이 디자인 미리보기"}>
      <div className="mx-auto grid size-[min(72vw,280px)] place-items-center overflow-hidden rounded-full border-[7px] border-white bg-[#EEE9E1] shadow-[0_0_0_1px_#E5DFD3,0_10px_28px_-18px_rgba(47,53,45,.45)] sm:size-64">
        {photoUrl ? <img src={photoUrl} alt={en ? `${name}'s selected Collar image` : `${name}의 목걸이 선택 사진`} className={`size-full ${layout === "fit" ? "object-contain p-3" : "object-cover"} ${layout === "frame" ? "rounded-full border-[10px] border-[#F8F5EE]" : ""}`} /> : <div className="px-6 text-center text-sm text-[#77786F]">{en ? "Choose a saved photo or Polaroid below" : "아래에서 저장된 사진이나 폴라로이드를 골라주세요"}</div>}
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2" role="group" aria-label={en ? "Display options" : "화면 옵션"}>
        {layouts.map((item) => <button key={item.id} type="button" aria-pressed={layout === item.id} onClick={() => chooseLayout(item.id)} title={item.hint} className={`min-h-12 rounded-xl border px-2 py-2 text-center text-xs font-semibold leading-4 ${layout === item.id ? "border-[#526447] bg-[#F1F3ED] text-[#43543A] ring-1 ring-[#526447]" : "border-[#E5DFD3] bg-[#F8F5EE] text-[#5E6058]"}`}>{item.label}</button>)}
      </div>
      <p className="mt-2 text-center text-[11px] leading-4 text-[#77786F]">{en ? "These framing choices preview here; the current Collar firmware applies the saved photo without crop settings." : "사진 배치 옵션은 미리보기용이에요. 현재 목걸이 펌웨어는 사진을 전송하지만 자르기 설정은 적용하지 않아요."}</p>
    </section>

    <section className="mt-6" aria-labelledby="collar-saved-photos-title">
      <div className="mb-3 flex items-center justify-between gap-3"><h2 id="collar-saved-photos-title" className="st-headline text-lg">{en ? "Choose a photo" : "사진 선택"}</h2><Link href={archiveHrefWithDraft()} onClick={persistLocalDraftForArchive} className="text-xs font-semibold text-[#526447] underline decoration-[#A8B69B] underline-offset-4">{en ? "Open archive" : "보관함 열기"}</Link></div>
      {loading ? <p className="py-3 text-center text-xs text-[#77786F]">{en ? "Loading recent photos…" : "최근 사진을 불러오는 중…"}</p> : null}
      {!loading && galleryError ? <p className="mb-2 text-xs text-[#9B5B42]">{en ? "Saved photos could not be loaded. You can still add a photo from this device or open the archive." : "저장된 사진을 불러오지 못했어요. 기기에서 사진을 추가하거나 보관함을 열 수 있어요."}</p> : null}
      <div className="grid grid-cols-4 gap-2">
        {visibleGallery.map((item) => <button key={item.id} type="button" aria-label={`${en ? "Select" : "선택"} ${item.title}`} aria-pressed={selectedId === item.id} onClick={() => void selectPhoto(item)} disabled={choosingId !== null} className={`relative aspect-square overflow-hidden rounded-xl border-2 bg-[#EEE9E1] ${selectedId === item.id ? "border-[#526447]" : "border-transparent"}`}><img src={item.thumbUrl} alt="" className="size-full object-cover"/><span className="absolute inset-x-0 bottom-0 truncate bg-[#2F352D]/65 px-1 py-1 text-left text-[9px] font-medium text-white">{item.kind === "polaroid" ? (en ? "Polaroid" : "폴라로이드") : item.kind === "local" ? (en ? "This device" : "기기 사진") : item.title}</span>{choosingId === item.id ? <span className="absolute inset-0 grid place-items-center bg-white/60 text-xs font-semibold text-[#2F352D]">{en ? "Loading…" : "불러오는 중…"}</span> : null}</button>)}
        {localDraftTile ? <div key={localDraftTile.id} className={`relative aspect-square overflow-hidden rounded-xl border-2 bg-[#EEE9E1] ${selectedId === localDraftTile.id ? "border-[#526447]" : "border-transparent"}`}><button type="button" aria-label={en ? "Selected device photo" : "선택한 기기 사진"} aria-pressed={selectedId === localDraftTile.id} onClick={() => void selectPhoto(localDraftTile)} className="size-full"><img src={localDraftTile.thumbUrl} alt="" className="size-full object-cover"/><span className="absolute inset-x-0 bottom-0 truncate bg-[#2F352D]/65 px-1 py-1 text-left text-[9px] font-medium text-white">{en ? "This device" : "기기 사진"}</span></button><button type="button" onClick={removeDevicePhoto} aria-label={en ? "Remove device photo" : "기기 사진 제거"} title={en ? "Remove photo" : "사진 제거"} className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-[#2F352D]/75 text-sm leading-none text-white shadow-sm transition hover:bg-[#2F352D] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white">×</button></div> : null}
        <button type="button" onClick={() => photoInputRef.current?.click()} disabled={choosingId !== null} aria-label={en ? "Add photo from device" : "기기에서 사진 추가"} className="relative grid aspect-square place-items-center rounded-xl border border-dashed border-[#B9C5AF] bg-[#F8F7F3] text-[#526447] transition hover:bg-[#F1F3ED] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#526447] disabled:opacity-50"><span className="flex flex-col items-center gap-1"><svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="m4 13 3.5-3.5L11 13l2-2 3 3M19 8v8m-4-4h8M6.5 6.5h.01"/></svg><span className="text-[10px] font-semibold">{en ? "Add Photo" : "사진 추가"}</span></span></button>
        <input ref={photoInputRef} type="file" accept={COLLAR_PHOTO_ACCEPT} className="sr-only" aria-label={en ? "Choose an image from your device" : "기기에서 이미지 선택"} onChange={(event) => { const file = event.currentTarget.files?.[0] ?? null; event.currentTarget.value = ""; void chooseDevicePhoto(file); }} />
      </div>
      {photoError ? <p role="alert" className="mt-2 text-xs text-[#9B5B42]">{en ? "This image could not be prepared for the preview." : "이 사진을 미리보기용으로 준비하지 못했어요."}</p> : null}
      {devicePhotoError ? <p role="alert" className="mt-2 text-xs text-[#9B5B42]">{devicePhotoError}</p> : null}
      {applyError ? <p role="alert" className="mt-2 text-xs text-[#9B5B42]">{en ? "The design could not be saved in this browser. Please try again." : "이 브라우저에 디자인을 저장하지 못했어요. 다시 시도해주세요."}</p> : null}
    </section>

  </div>;
}

function FacePanel({ t, labels, nextHref, archiveHref, onPhonePhotoSelected, showNext = true }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; nextHref: string; archiveHref: string; onPhonePhotoSelected: () => void; showNext?: boolean }) {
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
      {showNext ? <Link href={nextHref} className="st-btn st-btn-primary mt-6 w-full">{t.toInfo}</Link> : null}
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

function InfoPanel({ t, labels, nextHref, showNext = true }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; nextHref: string; showNext?: boolean }) {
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
      {showNext ? <Link href={nextHref} className="st-btn st-btn-primary w-full">{t.toSend}</Link> : null}
    </div>
  );
}

function LegacySendPanel({ t, labels, sendable, busy, result }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; sendable: boolean; busy: boolean; result?: string | null }) {
  const collar = useCollar();
  const { lang } = useLocale();
  const outcome = result === "demo" ? (lang === "en" ? "Demo mode: this design was simulated in the preview. It was not synchronized with physical hardware." : "데모 모드: 미리보기에서 적용을 시뮬레이션했어요. 실제 기기와 동기화되지 않았어요.")
    : result === "real" ? (lang === "en" ? "The Collar acknowledged the design transfer." : "목걸이가 디자인 전송을 확인했어요.")
      : result === "waiting" ? (lang === "en" ? "Your design is saved. Connect the Collar to send it to a device." : "디자인을 저장했어요. 기기로 보내려면 목걸이를 연결해주세요.")
        : result === "unsupported" ? (lang === "en" ? "The photo is saved for preview, but this Collar protocol cannot send photo designs yet." : "사진은 미리보기로 저장했지만 현재 목걸이 프로토콜은 사진 디자인 전송을 지원하지 않아요.")
          : result === "failed" ? (lang === "en" ? "The Collar did not confirm the transfer. You can retry when connected." : "목걸이에서 전송 확인을 받지 못했어요. 연결한 뒤 다시 시도할 수 있어요.") : null;
  return (
    <>
      {outcome ? <p role="status" className={`mt-5 rounded-2xl border px-4 py-3 text-sm leading-5 ${result === "real" ? "border-[#C9D8BF] bg-[#F1F3ED] text-[#43543A]" : "border-[#E5DFD3] bg-white text-[#5E6058]"}`}>{outcome}</p> : null}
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

function SendPanel({ t, labels, sendable, busy, result, petId, petName, here, photoUrl }: { t: CollarCopy; labels: ReturnType<typeof collarLabels>; sendable: boolean; busy: boolean; result?: string | null; petId: string | null; petName: string; here: string; photoUrl: string | null }) {
  const collar = useCollar();
  const { lang } = useLocale();
  const en = lang === "en";
  const realConnection = collar.device.link === "connected" && !collar.device.simulated && !collar.simulated;
  const demoConnection = collar.device.link === "connected" && (collar.device.simulated || collar.simulated);
  const realApplied = result === "real" || (realConnection && collar.transfer === "applied" && collar.sentVersion === collar.config.version);
  const statusText = demoConnection ? (en ? "Demo mode · simulated connection" : "데모 모드 · 시뮬레이션 연결") : realConnection ? (en ? "Connected via Bluetooth" : "Bluetooth 연결됨") : collar.connecting ? (en ? "Connecting…" : "연결 중…") : collar.serverDevice ? (en ? "Paired · not connected now" : "페어링됨 · 현재 연결되지 않음") : (en ? "Not connected" : "연결되지 않음");
  const outcome = result === "demo" || demoConnection ? (en ? "Demo mode: this design is saved in the app only. No physical device was synchronized." : "데모 모드: 디자인은 앱에만 저장돼요. 실제 기기와 동기화되지 않았어요.") : result === "unsupported" ? (en ? "This photo design is saved in the app, but the current Collar protocol cannot send photo designs yet." : "사진 디자인은 앱에 저장했지만 현재 목걸이 프로토콜은 사진 전송을 지원하지 않아요.") : result === "failed" ? (en ? "The device did not confirm the transfer. Reconnect and retry." : "기기에서 전송을 확인하지 못했어요. 다시 연결한 뒤 재시도해주세요.") : !realApplied ? (en ? "The design is saved in the app and is waiting for a physical Collar connection." : "디자인이 앱에 저장되었고 실제 목걸이 연결을 기다리고 있어요.") : (en ? "The physical Collar confirmed this design." : "실제 목걸이에서 디자인 적용을 확인했어요.");
  const canRetry = !busy && realConnection && sendable && collar.config.face !== "photo";
  const customizeHref = withBack(withPet(PATHS.face, petId), here);
  const changePetHref = withBack(withPet("/my/device", petId), here);
  return <div className="mx-auto flex w-full max-w-md flex-col gap-3 pb-8">
    <section className="flex items-center gap-4 rounded-2xl border border-[#E5DFD3] bg-white p-4">
      <div className={`size-20 shrink-0 overflow-hidden rounded-full border-[5px] border-[#F0ECE3] ${collar.config.face === "photo" ? "bg-[#EEE9DF]" : "bg-[#2F352D]"}`}>{collar.config.face === "photo" && photoUrl ? <img src={photoUrl} alt="" className="size-full rounded-full object-cover" /> : collar.config.face === "photo" ? <span className="grid size-full place-items-center text-xl font-semibold text-[#526447]">{petName.slice(0, 1)}</span> : <span className="flex size-full flex-col items-center justify-center px-1 text-center text-[9px] font-semibold leading-3 text-[#F8F5EE]"><span>{labels.faces[collar.config.face]}</span><span className="mt-1 text-[8px] font-normal text-[#D5C8AA]">{labels.metrics[collar.config.top]}</span></span>}</div>
      <div className="min-w-0"><p className="text-xs text-[#77786F]">{en ? "Assigned pet" : "연결된 아이"}</p><h2 className="st-headline mt-0.5 truncate text-lg">{petName}</h2><p className={`mt-1 text-xs font-semibold ${demoConnection ? "text-[#8C7042]" : realConnection ? "text-[#526447]" : "text-[#77786F]"}`} aria-live="polite">{statusText}</p></div>
    </section>
    <section className="rounded-2xl border border-[#E5DFD3] bg-white p-4" aria-labelledby="collar-sync-heading">
      <h2 id="collar-sync-heading" className="st-headline text-lg">{en ? "Design synchronization" : "디자인 동기화"}</h2>
      <p role="status" className={`mt-3 rounded-xl border px-3 py-2.5 text-xs leading-5 ${demoConnection || result === "demo" ? "border-[#E7D7B7] bg-[#F8F3E9] text-[#725B31]" : "border-[#E5DFD3] bg-[#F8F5EE] text-[#5E6058]"}`}>{outcome}</p>
      <ol className="mt-3 divide-y divide-[#EEE9DF]">
        <SyncStatusRow label={en ? "Saved in App" : "앱에 저장됨"} state="done" />
        <SyncStatusRow label={en ? "Waiting for Sync" : "동기화 대기 중"} state={realApplied ? "done" : busy ? "loading" : "pending"} detail={busy ? `${collar.progress}%` : undefined} />
        <SyncStatusRow label={en ? "Applied to Device" : "기기에 적용됨"} state={realApplied ? "done" : "pending"} detail={demoConnection || result === "demo" ? (en ? "Demo only" : "데모 전용") : undefined} />
      </ol>
      {busy ? <button type="button" onClick={collar.cancel} className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-full border border-[#E5DFD3] bg-[#F8F5EE] px-4 text-sm font-semibold text-[#2F352D]">{t.cancelSend}</button> : <button type="button" disabled={!canRetry} onClick={collar.send} className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-full bg-[#526447] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{en ? "Retry Sync" : "동기화 재시도"}</button>}
      {collar.config.face === "photo" ? <p className="mt-2 text-center text-[11px] leading-4 text-[#77786F]">{t.photoTransferUnavailable}</p> : null}
    </section>
    <section className="overflow-hidden rounded-2xl border border-[#E5DFD3] bg-white" aria-label={en ? "Collar actions" : "목걸이 작업"}>
      <Link href={customizeHref} className="flex min-h-12 items-center justify-between gap-3 border-b border-[#EEE9DF] px-4 text-sm font-medium"><span>{en ? "Customize Again" : "다시 꾸미기"}</span><span aria-hidden="true" className="text-lg text-[#77786F]">›</span></Link>
      <Link href={changePetHref} className="flex min-h-12 items-center justify-between gap-3 border-b border-[#EEE9DF] px-4 text-sm font-medium"><span>{en ? "Change Assigned Pet" : "연결된 아이 변경"}</span><span aria-hidden="true" className="text-lg text-[#77786F]">›</span></Link>
      {collar.device.link === "connected" ? <button type="button" onClick={() => void collar.disconnect()} className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-sm font-medium text-[#76564C]"><span>{en ? "Disconnect" : "연결 해제"}</span><span aria-hidden="true" className="text-lg">×</span></button> : <p className="px-4 py-3 text-xs text-[#77786F]">{en ? "Disconnect is available while a Collar connection is active." : "목걸이가 연결되어 있을 때 연결을 해제할 수 있어요."}</p>}
    </section>
  </div>;
}

function SyncStatusRow({ label, state, detail }: { label: string; state: "done" | "pending" | "loading"; detail?: string }) {
  return <li className="flex min-h-11 items-center gap-3 py-2 text-sm"><span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full ${state === "done" ? "bg-[#526447] text-white" : state === "loading" ? "animate-spin border-2 border-[#526447] border-t-transparent" : "border border-[#B9B8AE] text-transparent"}`}>{state === "done" ? "✓" : null}</span><span className="flex-1 font-medium">{label}</span>{detail ? <span className="text-[11px] font-medium text-[#8C7042]">{detail}</span> : null}</li>;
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
