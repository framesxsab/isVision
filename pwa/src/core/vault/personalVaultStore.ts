/**
 * IndexedDB-backed Personal Recognition Memory Vault & Reconnect/Routine Store.
 *
 * Architecture guarantees:
 * - 100% local persistence in IndexedDB (`isvision-personal-vault`).
 * - Falls back cleanly to volatile in-memory state when IndexedDB is unavailable.
 * - When Shared / Clinic Kiosk Mode (`kioskMode`) is active, IndexedDB writes
 *   are disabled and all entries remain strictly in volatile memory until wiped
 *   via `endKioskSessionAndWipe()` (`Alt+Shift+W`).
 */

import { useSettingsStore } from "../store/settingsStore";
import {
  buildOcrFingerprint,
  type VaultItemCategory,
  type VaultKnownItem,
} from "./itemMatcher";
import {
  getLocalDateKey,
  type DailyRoutine,
  type ReconnectContact,
  type ReconnectContactMethod,
} from "./reconnectLogic";

const DB_NAME = "isvision-personal-vault";
const DB_VERSION = 1;
const STORE_NAME = "vault_state";
const SNAPSHOT_KEY = "primary";

export const VAULT_UPDATED_EVENT = "isvision:vault-updated";

export interface PersonalVaultSnapshot {
  schemaVersion: 1;
  items: VaultKnownItem[];
  contacts: ReconnectContact[];
  routines: DailyRoutine[];
  updatedAt: number;
}

export function createEmptyVaultSnapshot(): PersonalVaultSnapshot {
  return {
    schemaVersion: 1,
    items: [],
    contacts: [],
    routines: [],
    updatedAt: 0,
  };
}

let memorySnapshot: PersonalVaultSnapshot = createEmptyVaultSnapshot();
let ephemeralOverride = false;

export function setPersonalVaultEphemeral(enabled: boolean): void {
  ephemeralOverride = Boolean(enabled);
}

export function isPersonalVaultEphemeral(): boolean {
  return ephemeralOverride || Boolean(useSettingsStore.getState().kioskMode);
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function shouldUseVolatileMemory(): boolean {
  return !hasIndexedDb() || isPersonalVaultEphemeral();
}

function notifyVaultUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(VAULT_UPDATED_EVENT));
  }
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Failed to open Personal Vault DB."));
  });
}

function normalizeSnapshot(raw: unknown): PersonalVaultSnapshot {
  if (!raw || typeof raw !== "object") {
    return createEmptyVaultSnapshot();
  }
  const obj = raw as Partial<PersonalVaultSnapshot>;
  return {
    schemaVersion: 1,
    items: Array.isArray(obj.items) ? structuredClone(obj.items) : [],
    contacts: Array.isArray(obj.contacts) ? structuredClone(obj.contacts) : [],
    routines: Array.isArray(obj.routines) ? structuredClone(obj.routines) : [],
    updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now(),
  };
}

export function createVaultEntryId(prefix = "vault"): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export async function loadVaultSnapshot(): Promise<PersonalVaultSnapshot> {
  if (shouldUseVolatileMemory()) {
    return structuredClone(memorySnapshot);
  }

  const db = await openVaultDb();
  try {
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(req.error ?? new Error("Failed to read Personal Vault."));
    });
    return normalizeSnapshot(raw);
  } finally {
    db.close();
  }
}

export async function replaceVaultSnapshot(
  snapshot: PersonalVaultSnapshot
): Promise<PersonalVaultSnapshot> {
  const next: PersonalVaultSnapshot = {
    ...normalizeSnapshot(snapshot),
    schemaVersion: 1,
    updatedAt: Date.now(),
  };

  if (shouldUseVolatileMemory()) {
    memorySnapshot = structuredClone(next);
    notifyVaultUpdated();
    return structuredClone(next);
  }

  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(next, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Failed to write Personal Vault."));
    });
    notifyVaultUpdated();
    return structuredClone(next);
  } finally {
    db.close();
  }
}

export async function listKnownItems(): Promise<VaultKnownItem[]> {
  const snapshot = await loadVaultSnapshot();
  return [...snapshot.items].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveKnownItem(input: {
  id?: string;
  label: string;
  spokenNote: string;
  category: VaultItemCategory;
  codes?: string[];
  keywords?: string[];
  ocrSampleText?: string;
}): Promise<VaultKnownItem> {
  const label = input.label.trim();
  if (!label) {
    throw new Error("Item label is required.");
  }

  const snapshot = await loadVaultSnapshot();
  const now = Date.now();
  const existing = input.id
    ? snapshot.items.find((item) => item.id === input.id)
    : undefined;

  const cleanCodes = Array.from(
    new Set((input.codes ?? []).map((c) => c.trim()).filter(Boolean))
  );
  const cleanKeywords = Array.from(
    new Set((input.keywords ?? []).map((k) => k.trim()).filter(Boolean))
  );
  const fingerprint = buildOcrFingerprint(
    [label, input.ocrSampleText ?? "", existing?.fingerprint ?? ""]
      .filter(Boolean)
      .join(" "),
    cleanKeywords
  );

  const entry: VaultKnownItem = {
    id: existing?.id ?? input.id ?? createVaultEntryId("item"),
    label,
    spokenNote: input.spokenNote.trim(),
    category: input.category,
    codes: cleanCodes,
    keywords: cleanKeywords,
    fingerprint,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const remaining = snapshot.items.filter((item) => item.id !== entry.id);
  await replaceVaultSnapshot({
    ...snapshot,
    items: [entry, ...remaining],
  });

  return entry;
}

export async function deleteKnownItem(id: string): Promise<void> {
  if (!id) return;
  const snapshot = await loadVaultSnapshot();
  await replaceVaultSnapshot({
    ...snapshot,
    items: snapshot.items.filter((item) => item.id !== id),
  });
}

export async function listReconnectContacts(): Promise<ReconnectContact[]> {
  const snapshot = await loadVaultSnapshot();
  return [...snapshot.contacts].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveReconnectContact(input: {
  id?: string;
  name: string;
  relationshipContext: string;
  contactMethod: ReconnectContactMethod;
  contactValue: string;
  lastContactedAt?: number | null;
  reconnectEveryDays: number;
  personalNotes: string;
}): Promise<ReconnectContact> {
  const name = input.name.trim();
  if (!name) {
    throw new Error("Contact name is required.");
  }

  const snapshot = await loadVaultSnapshot();
  const now = Date.now();
  const existing = input.id
    ? snapshot.contacts.find((c) => c.id === input.id)
    : undefined;

  const entry: ReconnectContact = {
    id: existing?.id ?? input.id ?? createVaultEntryId("contact"),
    name,
    relationshipContext: input.relationshipContext.trim(),
    contactMethod: input.contactMethod,
    contactValue: input.contactValue.trim(),
    lastContactedAt:
      input.lastContactedAt !== undefined
        ? input.lastContactedAt
        : (existing?.lastContactedAt ?? null),
    reconnectEveryDays: Math.max(
      1,
      Math.min(365, Math.round(input.reconnectEveryDays || 7))
    ),
    personalNotes: input.personalNotes.trim(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const remaining = snapshot.contacts.filter((c) => c.id !== entry.id);
  await replaceVaultSnapshot({
    ...snapshot,
    contacts: [entry, ...remaining],
  });

  return entry;
}

export async function markContactReconnected(
  id: string,
  now: number = Date.now()
): Promise<ReconnectContact | null> {
  const snapshot = await loadVaultSnapshot();
  const target = snapshot.contacts.find((c) => c.id === id);
  if (!target) return null;

  const updated: ReconnectContact = {
    ...target,
    lastContactedAt: now,
    updatedAt: now,
  };

  await replaceVaultSnapshot({
    ...snapshot,
    contacts: snapshot.contacts.map((c) => (c.id === id ? updated : c)),
  });
  return updated;
}

export async function deleteReconnectContact(id: string): Promise<void> {
  if (!id) return;
  const snapshot = await loadVaultSnapshot();
  await replaceVaultSnapshot({
    ...snapshot,
    contacts: snapshot.contacts.filter((c) => c.id !== id),
  });
}

export async function listDailyRoutines(): Promise<DailyRoutine[]> {
  const snapshot = await loadVaultSnapshot();
  return [...snapshot.routines].sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveDailyRoutine(input: {
  id?: string;
  title: string;
  cue?: string;
  completedDates?: string[];
}): Promise<DailyRoutine> {
  const title = input.title.trim();
  if (!title) {
    throw new Error("Routine title is required.");
  }

  const snapshot = await loadVaultSnapshot();
  const now = Date.now();
  const existing = input.id
    ? snapshot.routines.find((r) => r.id === input.id)
    : undefined;

  const entry: DailyRoutine = {
    id: existing?.id ?? input.id ?? createVaultEntryId("routine"),
    title,
    cue: (input.cue ?? "").trim(),
    completedDates: Array.from(
      new Set(input.completedDates ?? existing?.completedDates ?? [])
    ).sort(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const remaining = snapshot.routines.filter((r) => r.id !== entry.id);
  await replaceVaultSnapshot({
    ...snapshot,
    routines: [...remaining, entry],
  });

  return entry;
}

export async function toggleRoutineCompletedToday(
  id: string,
  todayKey: string = getLocalDateKey()
): Promise<DailyRoutine | null> {
  const snapshot = await loadVaultSnapshot();
  const target = snapshot.routines.find((r) => r.id === id);
  if (!target) return null;

  const alreadyDone = target.completedDates.includes(todayKey);
  const completedDates = alreadyDone
    ? target.completedDates.filter((d) => d !== todayKey)
    : [...target.completedDates, todayKey].sort();

  const updated: DailyRoutine = {
    ...target,
    completedDates,
    updatedAt: Date.now(),
  };

  await replaceVaultSnapshot({
    ...snapshot,
    routines: snapshot.routines.map((r) => (r.id === id ? updated : r)),
  });
  return updated;
}

export async function deleteDailyRoutine(id: string): Promise<void> {
  if (!id) return;
  const snapshot = await loadVaultSnapshot();
  await replaceVaultSnapshot({
    ...snapshot,
    routines: snapshot.routines.filter((r) => r.id !== id),
  });
}

/**
 * Clears volatile in-memory vault data immediately without touching IndexedDB,
 * and clears IndexedDB store too if called from Kiosk Wipe (`endKioskSessionAndWipe`).
 */
export async function clearVolatileVaultState(): Promise<void> {
  memorySnapshot = createEmptyVaultSnapshot();
  notifyVaultUpdated();
  if (!isPersonalVaultEphemeral() || !hasIndexedDb()) {
    return;
  }
  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Failed to clear Personal Vault DB."));
    });
  } finally {
    db.close();
  }
}

export async function clearAllVaultData(): Promise<void> {
  memorySnapshot = createEmptyVaultSnapshot();
  if (hasIndexedDb()) {
    const db = await openVaultDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error("Failed to clear Personal Vault DB."));
      });
    } finally {
      db.close();
    }
  }
  notifyVaultUpdated();
}
