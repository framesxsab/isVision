import { useEffect } from "react";
import { useAnnounce } from "@/core/a11y/AriaLive";
import {
  endKioskSessionAndWipe,
  KIOSK_WIPE_CONFIRMATION,
} from "@/core/privacy/kioskSession";

/**
 * Registers the global `Alt+Shift+W` shortcut to end the active Shared / Clinic
 * Kiosk session, wipe all volatile captures, reader documents, and IndexedDB
 * library entries, and announce confirmation via `aria-live="polite"`.
 */
export function useKioskModeHotkey() {
  const announce = useAnnounce();

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
      if (e.key.toLowerCase() !== "w" && e.code !== "KeyW") return;

      e.preventDefault();
      void endKioskSessionAndWipe()
        .catch(() => {
          // Best-effort wipe even if an optional storage backend rejects
        })
        .finally(() => {
          announce(KIOSK_WIPE_CONFIRMATION, "polite");
        });
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [announce]);
}
