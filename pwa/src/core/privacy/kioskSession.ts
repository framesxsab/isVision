/**
 * Shared / Clinic Kiosk Session Controller
 *
 * Manages zero-persistence session teardown and complete memory + storage
 * wiping (`endKioskSessionAndWipe`) triggered either via the prominent UI button
 * or the global `Alt+Shift+W` shortcut.
 *
 * Uses dynamic imports for subsystem stores/workers so the main entry bundle
 * stays lean.
 */

import { speechEngine } from "../audio/SpeechEngine";
import { useSettingsStore } from "../store/settingsStore";

export const KIOSK_WIPE_EVENT = "isvision:kiosk-wipe";
export const KIOSK_WIPE_CONFIRMATION =
  "Clinic session ended. All captures, reader documents, and library entries have been wiped.";

const READER_POS_PREFIX = "isvisible.reader.pos:";

export async function endKioskSessionAndWipe(): Promise<void> {
  speechEngine.stop();

  const settings = useSettingsStore.getState();
  settings.setLastSession(null);

  const [
    readerLibMod,
    ocrSessionMod,
    inputAdaptersMod,
    tactileStoreMod,
    offlineOcrMod,
    osInspectorMod,
    personalVaultMod,
    visionQaMod,
  ] = await Promise.all([
    import("../../modules/reader/readerLibrary"),
    import("../document/ocrLayoutSession"),
    import("../../modules/tactile-output/inputAdapters"),
    import("../../modules/tactile-output/tactileStore"),
    import("../ai/offlineOcrProvider"),
    import("../platform/osInspector"),
    import("../vault/personalVaultStore"),
    import("../ai/visionFollowUpQa"),
  ]);

  await readerLibMod.clearLibrary();
  ocrSessionMod.useOcrLayoutStore.getState().clearLayout();
  inputAdaptersMod.clearTactileHandoff();
  try {
    tactileStoreMod.useTactileStore.persist?.clearStorage?.();
  } catch {
    // Ignore when localStorage is unavailable (e.g. Node tests / private mode)
  }
  tactileStoreMod.useTactileStore.setState({
    lastImportedText: "",
    lastImportSource: "",
    persistImportedText: false,
  });
  await offlineOcrMod.terminateOfflineOcrWorker();
  await osInspectorMod.stopOsInspectorAndWipe();
  await personalVaultMod.clearVolatileVaultState();
  visionQaMod.clearVisionQaHistory();

  if (typeof sessionStorage !== "undefined") {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith(READER_POS_PREFIX)) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors in private contexts
    }
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(KIOSK_WIPE_EVENT));
  }
}
