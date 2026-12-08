import { useAnnounce } from "@/core/a11y/AriaLive";
import {
  endKioskSessionAndWipe,
  KIOSK_WIPE_CONFIRMATION,
} from "@/core/privacy/kioskSession";
import { useSettingsStore } from "@/core/store/settingsStore";

/**
 * Persistent top session banner shown whenever Shared / Clinic Kiosk Mode is active.
 * Gives clinicians, receptionists, and blind users a single prominent control
 * (alongside Alt+Shift+W) to wipe all session captures, reader state, and storage.
 */
export function KioskSessionBar() {
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const announce = useAnnounce();

  if (!kioskMode) return null;

  const handleEndSession = async () => {
    await endKioskSessionAndWipe();
    announce(KIOSK_WIPE_CONFIRMATION, "polite");
  };

  return (
    <div
      role="region"
      aria-label="Clinic Kiosk session controls"
      data-testid="kiosk-session-bar"
      className="bg-amber-950/90 border-b border-amber-500/60 px-4 py-2 text-amber-100"
    >
      <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs sm:text-sm font-semibold">
          Clinic Kiosk Mode: Zero Persistence Active (Memory Only)
        </span>
        <button
          type="button"
          onClick={() => void handleEndSession()}
          data-testid="kiosk-end-session-bar"
          aria-keyshortcuts="Alt+Shift+W"
          className="min-h-touch px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-rose-700 hover:bg-rose-600 text-white border border-rose-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-colors"
        >
          End Session &amp; Wipe Data (Alt+Shift+W)
        </button>
      </div>
    </div>
  );
}
