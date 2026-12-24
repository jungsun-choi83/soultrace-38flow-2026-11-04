import type { FreeStyle } from "@/lib/pet-free-trial";
import type { PolaroidAspectRatio, PolaroidComposition } from "@/lib/polaroid-composition";
import type { TrialThemeId } from "@/lib/trial-polaroid-ai";

const DATABASE = "soultrace-free-trial-handoff";
const STORE = "handoff";
const KEY = "active-result";

export type FreeTrialHandoffSnapshot = {
  name: string;
  lifeStatus: "living" | "memorial";
  file: Blob;
  fileName: string;
  fileType: string;
  style: FreeStyle;
  theme: TrialThemeId;
  aspectRatio: PolaroidAspectRatio;
  composition: PolaroidComposition;
  /** Null when preserving an unfinished guest form rather than a generated result. */
  artwork: string | null;
  resultId: string | null;
  trialPetId: string | null;
  year: number;
  historyKey?: string | null;
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("handoff_store_unavailable"));
  });
}

async function transact<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode);
    const request = operation(transaction.objectStore(STORE));
    transaction.oncomplete = () => {
      database.close();
      resolve(request.result);
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error("handoff_store_unavailable"));
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("handoff_store_unavailable"));
    };
  });
}

// Result history is separate from the single pending account transfer.
export async function saveTrialResult(key: string, snapshot: FreeTrialHandoffSnapshot) {
  // Keep a bounded history of private source photos and generated artwork.
  await transact("readwrite", store => {
    const index = store.get("history");
    index.onsuccess = () => {
      const keys: string[] = [key, ...(index.result ?? [])];
      for (const old of keys.splice(5)) store.delete("result:" + old);
      store.put(keys, "history");
    };
    return store.put(snapshot, "result:" + key);
  });
}

export async function loadTrialResult(key: string): Promise<FreeTrialHandoffSnapshot | null> {
  return (await transact("readonly", store => store.get("result:" + key))) ?? null;
}

export async function saveFreeTrialHandoff(snapshot: FreeTrialHandoffSnapshot): Promise<void> {
  await transact("readwrite", (store) => store.put(snapshot, KEY));
}

export async function loadFreeTrialHandoff(): Promise<FreeTrialHandoffSnapshot | null> {
  return (await transact("readonly", (store) => store.get(KEY))) ?? null;
}

export async function clearFreeTrialHandoff(): Promise<void> {
  await transact("readwrite", store => {
    const handoff = store.get(KEY);
    handoff.onsuccess = () => {
      if (handoff.result?.historyKey) store.delete("result:" + handoff.result.historyKey);
    };
    return store.delete(KEY);
  });
}
