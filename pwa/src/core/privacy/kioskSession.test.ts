import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSettingsStore } from "../store/settingsStore";
import { speechEngine } from "../audio/SpeechEngine";
import { createDocumentFromText } from "../document/AccessibleDocument";
import {
  SAMPLE_PRESCRIPTION_OCR_LAYOUT,
  useOcrLayoutStore,
} from "../document/ocrLayoutSession";
import {
  clearLibrary,
  getLibraryDocument,
  listLibraryDocuments,
  saveLibraryDocument,
  setReaderLibraryEphemeral,
  updateLibraryPosition,
} from "../../modules/reader/readerLibrary";
import {
  clearTactileHandoff,
  pushTactileHandoff,
  takeTactileHandoff,
} from "../../modules/tactile-output/inputAdapters";
import { useTactileStore } from "../../modules/tactile-output/tactileStore";
import { endKioskSessionAndWipe } from "./kioskSession";

describe("kioskSession — Shared / Clinic Kiosk Mode & Zero-Persistence Wipe", () => {
  beforeEach(async () => {
    setReaderLibraryEphemeral(false);
    useSettingsStore.setState({
      kioskMode: false,
      screenReaderMode: false,
      offlineOcrOnly: false,
      visionRetainHistory: true,
      lastSession: null,
    });
    speechEngine.setScreenReaderMode(false);
    clearTactileHandoff();
    useOcrLayoutStore.getState().clearLayout();
    await clearLibrary();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setReaderLibraryEphemeral(false);
    useSettingsStore.setState({
      kioskMode: false,
      screenReaderMode: false,
      offlineOcrOnly: false,
      visionRetainHistory: true,
      lastSession: null,
    });
    speechEngine.setScreenReaderMode(false);
    await clearLibrary();
  });

  it("enforces screenReaderMode, offlineOcrOnly, and privacy defaults when kioskMode is enabled", () => {
    useSettingsStore.getState().setLastSession({
      route: "/reader",
      payload: { url: "https://example.com" },
      updatedAt: Date.now(),
    });

    useSettingsStore.getState().setKioskMode(true);

    const next = useSettingsStore.getState();
    expect(next.kioskMode).toBe(true);
    expect(next.screenReaderMode).toBe(true);
    expect(next.offlineOcrOnly).toBe(true);
    expect(next.visionRetainHistory).toBe(false);
    expect(next.lastSession).toBeNull();
    expect(speechEngine.isScreenReaderMode()).toBe(true);
  });

  it("blocks IndexedDB writes in readerLibrary when kioskMode is true and keeps entries strictly in volatile memory", async () => {
    const openSpy = vi.fn();
    vi.stubGlobal("indexedDB", { open: openSpy });

    useSettingsStore.getState().setKioskMode(true);

    const doc = createDocumentFromText("Rx #12345\nAmoxicillin 500 mg", {
      title: "Patient Rx",
      sourceType: "file",
    });

    await saveLibraryDocument({
      id: "kiosk-doc-1",
      title: "Patient Rx",
      sourceType: "file",
      document: doc,
      position: { blockIndex: 0, sentenceIndex: 0, updatedAt: Date.now() },
      bookmarks: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    expect(openSpy).not.toHaveBeenCalled();

    const list = await listLibraryDocuments();
    expect(list).toHaveLength(1);
    expect(list[0]?.title).toBe("Patient Rx");

    await updateLibraryPosition("kiosk-doc-1", { blockIndex: 1 });
    const loaded = await getLibraryDocument("kiosk-doc-1");
    expect(loaded?.position.blockIndex).toBe(1);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("keeps tactile handoffs strictly in memory without touching sessionStorage in kioskMode", () => {
    const storeMap = new Map<string, string>();
    const setItemSpy = vi.fn((k: string, v: string) => storeMap.set(k, v));
    const getItemSpy = vi.fn((k: string) => storeMap.get(k) ?? null);
    const removeItemSpy = vi.fn((k: string) => {
      storeMap.delete(k);
    });
    vi.stubGlobal("sessionStorage", {
      length: 0,
      key: () => null,
      setItem: setItemSpy,
      getItem: getItemSpy,
      removeItem: removeItemSpy,
      clear: () => storeMap.clear(),
    });

    useSettingsStore.getState().setKioskMode(true);
    pushTactileHandoff("Confidential patient instructions", "Reader");

    expect(setItemSpy).not.toHaveBeenCalled();
    const taken = takeTactileHandoff();
    expect(taken?.text).toBe("Confidential patient instructions");
    expect(takeTactileHandoff()).toBeNull();
  });

  it("wipes all volatile captures, library entries, tactile state, and sessionStorage reader positions", async () => {
    const storeMap = new Map<string, string>([
      ["isvisible.reader.pos:https://clinic.local/doc", '{"blockIndex":2}'],
      ["unrelated-key", "keep"],
    ]);
    vi.stubGlobal("sessionStorage", {
      get length() {
        return storeMap.size;
      },
      key: (i: number) => Array.from(storeMap.keys())[i] ?? null,
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => storeMap.set(k, v),
      removeItem: (k: string) => storeMap.delete(k),
      clear: () => storeMap.clear(),
    });

    useSettingsStore.getState().setKioskMode(true);
    useOcrLayoutStore.getState().setActiveLayout(SAMPLE_PRESCRIPTION_OCR_LAYOUT);
    useTactileStore.getState().rememberImportedText("Patient text", "AI Vision");
    pushTactileHandoff("Handoff text", "Reader");

    const doc = createDocumentFromText("Lab report", {
      title: "Lab Report",
      sourceType: "file",
    });
    await saveLibraryDocument({
      id: "kiosk-doc-2",
      title: "Lab Report",
      sourceType: "file",
      document: doc,
      position: { blockIndex: 0, sentenceIndex: 0, updatedAt: Date.now() },
      bookmarks: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    await endKioskSessionAndWipe();

    expect(useOcrLayoutStore.getState().activeLayout).toBeNull();
    expect(await listLibraryDocuments()).toHaveLength(0);
    expect(takeTactileHandoff()).toBeNull();
    expect(useTactileStore.getState().lastImportedText).toBe("");
    expect(storeMap.has("isvisible.reader.pos:https://clinic.local/doc")).toBe(false);
    expect(storeMap.get("unrelated-key")).toBe("keep");
  });
});
