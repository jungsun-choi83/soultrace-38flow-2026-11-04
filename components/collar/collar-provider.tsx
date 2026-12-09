"use client";

import {
  canSendToDevice,
  editCollarConfig,
  nextTransferState,
  type CollarConfig,
  type CollarEdit,
  type TransferState,
} from "@/lib/collar-config";
import {
  browserSessionStorage,
  collarConfigInMemory,
  collarScope,
  dropLegacyCollarRecords,
  loadCollarArchivePhoto,
  loadCollarConfig,
  loadCollarPhoto,
  saveCollarArchivePhoto,
  saveCollarConfig,
  saveCollarPhoto,
  type CollarArchivePhoto,
} from "@/lib/collar-session-store";
import { createCollarApiClient } from "@/lib/collar-api-client";
import { COLLAR_BLE_PROFILE } from "@/lib/collar-protocol";
import { runCollarSync, type ServerCollarDevice, type SyncOutcome, type SyncPhase } from "@/lib/collar-sync";
import { createSimulatedCollarTransport, DISCONNECTED, encodeCollarPayload, type CollarTransport, type DeviceSnapshot, type TransferHandle } from "@/lib/collar-transport";
import { createWebBluetoothCollarTransport, detectBluetoothSupport, type BluetoothLike, type BluetoothSupport } from "@/lib/collar-web-bluetooth";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";

const sharedSimulatedTransport = createSimulatedCollarTransport();
let sharedBleTransport: CollarTransport | null = null;
const api = createCollarApiClient();

/**
 * `ownerUserId` is the signed-in account (null for a guest). Settings are kept per
 * account and pet; when it is not given, nothing is read or kept between screens.
 */
type CollarPet = { petId: string; petName: string; ownerUserId?: string | null } | null;

/** Whether the connected collar is the one paired with this pet on the server. */
export type CollarPairing = "unknown" | "paired" | "not_paired" | "other_device" | "unavailable";

type CollarContextValue = {
  pet: CollarPet;
  config: CollarConfig;
  edit: (edit: CollarEdit) => void;
  photoDataUrl: string | null;
  setPhotoDataUrl: (value: string | null) => boolean;
  archivePhoto: CollarArchivePhoto | null;
  setArchivePhoto: (value: CollarArchivePhoto | null) => boolean;
  device: DeviceSnapshot;
  connecting: boolean;
  /** Connects the simulated collar (development and preview only). */
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  transfer: TransferState;
  progress: number;
  lastSyncAt: string | null;
  sentVersion: number | null;
  send: () => void;
  cancel: () => void;
  simulated: boolean;
  /** What real Bluetooth can do in this browser. */
  support: BluetoothSupport | "checking";
  /** Opens the browser's device chooser (must run from a tap). Only when support is "available". */
  connectBluetooth: () => Promise<void>;
  pairing: CollarPairing;
  /** Last server-reported status for this selected pet's real paired Collar. */
  serverDevice: ServerCollarDevice | null;
  pairCollar: () => Promise<void>;
  syncPhase: SyncPhase;
  syncOutcome: SyncOutcome | null;
  syncNow: () => Promise<void>;
  connectError: string | null;
};

const CollarContext = createContext<CollarContextValue | null>(null);

/** The settings on screen, and whose they are (account and pet). */
type ConfigState = { scopeId: string; config: CollarConfig };
type ConfigAction =
  | { type: "load"; scopeId: string; value: CollarConfig }
  | { type: "edit"; scopeId: string; change: CollarEdit };

function configReducer(state: ConfigState, action: ConfigAction): ConfigState {
  if (action.type === "load") return { scopeId: action.scopeId, config: action.value };
  // An edit made for one pet never lands on another pet's settings.
  if (action.scopeId !== state.scopeId) return state;
  return { scopeId: state.scopeId, config: editCollarConfig(state.config, action.change) };
}

function browserBluetooth(): BluetoothLike | undefined {
  return (navigator as Navigator & { bluetooth?: BluetoothLike }).bluetooth;
}

export function CollarProvider({ pet, children, transport }: { pet: CollarPet; children: ReactNode; transport?: CollarTransport }) {
  const transportRef = useRef<CollarTransport>(transport ?? sharedBleTransport ?? sharedSimulatedTransport);
  const handleRef = useRef<TransferHandle | null>(null);
  const syncingRef = useRef(false);
  const scope = useMemo(() => collarScope(pet?.ownerUserId, pet?.petId ?? null), [pet?.ownerUserId, pet?.petId]);
  const scopeId = `${scope.configKey ?? "none"}|${scope.petId ?? ""}`;
  const [configState, dispatch] = useReducer(configReducer, null, () => ({ scopeId, config: collarConfigInMemory(scope) }));
  // Until this pet's own settings are loaded, show the default design, never the last pet's.
  const config = configState.scopeId === scopeId ? configState.config : collarConfigInMemory(scope);
  const [photoSelection, setPhotoSelection] = useState<{ scopeId: string; dataUrl: string | null }>({ scopeId, dataUrl: null });
  const [archivePhotoSelection, setArchivePhotoSelection] = useState<{ scopeId: string; value: CollarArchivePhoto | null }>(() => ({
    scopeId,
    value: loadCollarArchivePhoto(scope, browserSessionStorage()),
  }));
  const [device, setDevice] = useState<DeviceSnapshot>(() => transportRef.current.status());
  const [transportKind, setTransportKind] = useState<CollarTransport["kind"]>(() => transportRef.current.kind);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [transfer, setTransfer] = useState<TransferState>("draft");
  const [progress, setProgress] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [sentVersion, setSentVersion] = useState<number | null>(null);
  const [support, setSupport] = useState<BluetoothSupport | "checking">("checking");
  const [pairing, setPairing] = useState<CollarPairing>("unknown");
  const [serverDevice, setServerDevice] = useState<ServerCollarDevice | null>(null);
  const [serverDevicePetId, setServerDevicePetId] = useState<string | null>(null);
  const [syncPhase, setSyncPhase] = useState<SyncPhase>("idle");
  const [syncOutcome, setSyncOutcome] = useState<SyncOutcome | null>(null);
  // Only an edit is kept; loading a pet's settings never writes them back.
  const pendingSave = useRef(false);
  const scopeRef = useRef(scopeId);

  // Switching account or pet: load only that pet's own settings and photo, and
  // start its send status afresh.
  useEffect(() => {
    scopeRef.current = scopeId;
    const storage = browserSessionStorage();
    dropLegacyCollarRecords(storage);
    pendingSave.current = false;
    dispatch({ type: "load", scopeId, value: loadCollarConfig(scope, storage) });
    setPhotoSelection({ scopeId, dataUrl: loadCollarPhoto(scope, storage) });
    setArchivePhotoSelection({ scopeId, value: loadCollarArchivePhoto(scope, storage) });
    setTransfer("draft");
    setProgress(0);
    setLastSyncAt(null);
    setSentVersion(null);
    setSyncOutcome(null);
  }, [scope, scopeId]);

  useEffect(() => {
    if (!pendingSave.current || configState.scopeId !== scopeId) return;
    pendingSave.current = false;
    saveCollarConfig(scope, configState.config, browserSessionStorage());
  }, [configState, scope, scopeId]);

  const setPhotoDataUrl = useCallback((value: string | null) => {
    if (value && !/^data:image\/(?:webp|jpeg|png);base64,/i.test(value)) return false;
    const storage = browserSessionStorage();
    if (!saveCollarPhoto(scope, value, storage)) return false;
    saveCollarArchivePhoto(scope, null, storage);
    setArchivePhotoSelection({ scopeId, value: null });
    setPhotoSelection({ scopeId, dataUrl: value });
    return true;
  }, [scope, scopeId]);

  const setArchivePhoto = useCallback((value: CollarArchivePhoto | null) => {
    if (!saveCollarArchivePhoto(scope, value, browserSessionStorage())) return false;
    setArchivePhotoSelection({ scopeId, value });
    return true;
  }, [scope, scopeId]);

  useEffect(() => () => handleRef.current?.cancel(), []);

  // What this browser can do with real Bluetooth.
  useEffect(() => {
    let alive = true;
    void detectBluetoothSupport({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
      secureContext: window.isSecureContext,
      bluetooth: browserBluetooth(),
      profile: COLLAR_BLE_PROFILE,
    }).then((value) => { if (alive) setSupport(value); });
    return () => { alive = false; };
  }, []);

  // Unexpected disconnects, automatic reconnects and status changes.
  useEffect(() => transportRef.current.subscribe((snapshot) => setDevice(snapshot)), [transportKind]);

  // Load this pet's stored device status for the hub. This is a single
  // foreground read, not polling or background monitoring.
  const realConnected = device.link === "connected" && !device.simulated && transportKind === "ble";
  useEffect(() => {
    const petId = pet?.petId;
    if (!petId) {
      setServerDevice(null);
      setServerDevicePetId(null);
      return;
    }
    let alive = true;
    setServerDevice(null);
    setServerDevicePetId(null);
    void api.loadDevice(petId).then((result) => {
      if (!alive) return;
      if (!result.ok) {
        if (realConnected) setPairing("unavailable");
        return;
      }
      setServerDevice(result.device);
      setServerDevicePetId(petId);
      if (realConnected && device.deviceId) {
        setPairing(!result.device ? "not_paired" : result.device.deviceId === device.deviceId ? "paired" : "other_device");
      }
    });
    return () => { alive = false; };
  }, [realConnected, pet?.petId, device.deviceId]);

  const edit = useCallback((change: CollarEdit) => {
    pendingSave.current = true;
    dispatch({ type: "edit", scopeId, change });
    setTransfer((current) => nextTransferState(current, "edit"));
  }, [scopeId]);

  const connectWith = useCallback(async (next: CollarTransport) => {
    setConnecting(true);
    setConnectError(null);
    try {
      if (transportRef.current !== next && transportRef.current.status().link === "connected") await transportRef.current.disconnect();
      transportRef.current = next;
      setTransportKind(next.kind);
      setSyncOutcome(null);
      setPairing("unknown");
      setDevice(await next.connect());
    } catch (error) {
      // The user closing the browser's chooser is not an error worth showing.
      const name = error instanceof Error ? error.name : "";
      setConnectError(name === "NotFoundError" || name === "AbortError" ? null : "connect_failed");
      setDevice(next.status().link === "connected" ? next.status() : { ...DISCONNECTED, link: name === "NotFoundError" ? "unpaired" : "error" });
    } finally {
      setConnecting(false);
    }
  }, []);

  const connect = useCallback(async () => {
    await connectWith(transport ?? sharedSimulatedTransport);
  }, [connectWith, transport]);

  const connectBluetooth = useCallback(async () => {
    const bluetooth = browserBluetooth();
    if (support !== "available" || !bluetooth || !COLLAR_BLE_PROFILE) return;
    sharedBleTransport ??= createWebBluetoothCollarTransport({ bluetooth, profile: COLLAR_BLE_PROFILE });
    await connectWith(sharedBleTransport);
  }, [connectWith, support]);

  const disconnect = useCallback(async () => {
    handleRef.current?.cancel();
    setDevice(await transportRef.current.disconnect());
    setPairing("unknown");
  }, []);

  const pairCollar = useCallback(async () => {
    if (!pet?.petId || !realConnected || !device.deviceId) return;
    const result = await api.pair(pet.petId, { deviceId: device.deviceId, firmware: device.firmware, protocolVersion: device.protocolVersion ?? null });
    if (result.ok) {
      setServerDevice(result.device);
      setPairing("paired");
    } else {
      setPairing(result.error === "device_in_use" ? "other_device" : "unavailable");
    }
  }, [pet?.petId, realConnected, device.deviceId, device.firmware, device.protocolVersion]);

  const syncNow = useCallback(async () => {
    if (!pet?.petId || syncingRef.current) return;
    syncingRef.current = true;
    try {
      const outcome = await runCollarSync({ transport: transportRef.current, api, petId: pet.petId, onPhase: setSyncPhase });
      setSyncOutcome(outcome);
      if (outcome.kind === "synced") setLastSyncAt(new Date().toISOString());
      if (outcome.kind === "not_paired") setPairing(serverDevice ? "other_device" : "not_paired");
    } catch {
      setSyncOutcome({ kind: "failed", error: "sync_failed" });
    } finally {
      setSyncPhase("idle");
      syncingRef.current = false;
    }
  }, [pet?.petId, serverDevice]);

  // A paired real collar syncs when connected and whenever the page is back in
  // the foreground; browsers do not allow Bluetooth sync in the background.
  useEffect(() => {
    if (!realConnected || pairing !== "paired") return;
    void syncNow();
    const onVisible = () => { if (document.visibilityState === "visible") void syncNow(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [realConnected, pairing, syncNow]);

  const send = useCallback(() => {
    const payload = { ...config, deviceId: device.deviceId };
    if (!canSendToDevice(device.link, payload)) return;
    encodeCollarPayload(payload);
    setProgress(0);
    const sentFor = scopeId;
    handleRef.current = transportRef.current.send(payload, ({ event, progress: value }) => {
      // The transfer itself carries on; its status is shown only for the pet it was sent for.
      if (scopeRef.current !== sentFor) return;
      setProgress(value);
      setTransfer((current) => {
        const next = nextTransferState(current, event);
        if (next === "applied" && current !== "applied") {
          setLastSyncAt(new Date().toISOString());
          setSentVersion(payload.version);
        }
        return next;
      });
    });
  }, [config, device.deviceId, device.link, scopeId]);

  const cancel = useCallback(() => handleRef.current?.cancel(), []);

  const value = useMemo<CollarContextValue>(() => ({
    pet,
    config,
    edit,
    photoDataUrl: photoSelection.scopeId === scopeId ? photoSelection.dataUrl : null,
    setPhotoDataUrl,
    archivePhoto: archivePhotoSelection.scopeId === scopeId ? archivePhotoSelection.value : null,
    setArchivePhoto,
    device,
    connecting,
    connect,
    disconnect,
    transfer,
    progress,
    lastSyncAt,
    sentVersion,
    send,
    cancel,
    simulated: transportKind === "simulated",
    support,
    connectBluetooth,
    pairing,
    serverDevice: serverDevicePetId === pet?.petId ? serverDevice : null,
    pairCollar,
    syncPhase,
    syncOutcome,
    syncNow,
    connectError,
  }), [pet, config, edit, photoSelection, archivePhotoSelection, scopeId, setPhotoDataUrl, setArchivePhoto, device, connecting, connect, disconnect, transfer, progress, lastSyncAt, sentVersion, send, cancel, transportKind, support, connectBluetooth, pairing, serverDevice, serverDevicePetId, pairCollar, syncPhase, syncOutcome, syncNow, connectError]);

  return <CollarContext.Provider value={value}>{children}</CollarContext.Provider>;
}

export function useCollar() {
  const value = useContext(CollarContext);
  if (!value) throw new Error("useCollar must be used inside CollarProvider");
  return value;
}
