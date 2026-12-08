import { useEffect, useState } from "react";
import { sectionCard } from "@/components/PageShell";
import { Button } from "@/components/Button";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { earcons } from "@/core/audio/Earcons";
import { spatialAudio } from "@/core/audio/SpatialAudio";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { hapticEngine } from "@/core/haptics/HapticEngine";
import { useSettingsStore } from "@/core/store/settingsStore";
import { KIOSK_WIPE_EVENT } from "@/core/privacy/kioskSession";
import {
  clearOsInspectorTrail,
  formatOsElementAnnouncement,
  getOsInspectorStatus,
  speakOsElementIfAllowed,
  startOsInspector,
  stopOsInspector,
  subscribeOsInspectorEvents,
  useOsInspectorStore,
} from "@/core/platform/osInspector";

export function OsInspectorPanel() {
  const announce = useAnnounce();
  const status = useOsInspectorStore((s) => s.status);
  const currentElement = useOsInspectorStore((s) => s.currentElement);
  const trail = useOsInspectorStore((s) => s.trail);

  const hapticEnabled = useSettingsStore((s) => s.hapticEnabled);
  const spatialAudioEnabled = useSettingsStore((s) => s.spatialAudioEnabled);
  const screenReaderMode = useSettingsStore((s) => s.screenReaderMode);

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getOsInspectorStatus();
  }, []);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    void subscribeOsInspectorEvents({
      onElement: (el, boundaryChanged) => {
        if (!active) return;

        if (boundaryChanged) {
          earcons.boundaryEnter();
          if (hapticEnabled) {
            hapticEngine.vibrate([12, 18, 12]);
          }
        } else if (hapticEnabled) {
          hapticEngine.vibrate([8]);
        }

        if (spatialAudioEnabled) {
          spatialAudio.playAtPosition(
            el.normX * 1000,
            el.normY * 1000,
            1000,
            1000,
            el.controlType
          );
        }

        const spokenText = formatOsElementAnnouncement(el);
        announce(spokenText, "polite");
        speakOsElementIfAllowed(spokenText, {
          screenReaderMode,
          speakFn: (msg) => speechEngine.interrupt(msg),
        });
      },
      onStatus: (nextStatus) => {
        if (!active) return;
        announce(
          nextStatus.active
            ? "OS-Wide Cursor Explorer active."
            : "OS-Wide Cursor Explorer paused.",
          "polite"
        );
      },
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [announce, hapticEnabled, spatialAudioEnabled, screenReaderMode]);

  useEffect(() => {
    function handleWipe() {
      clearOsInspectorTrail();
      void stopOsInspector();
    }
    window.addEventListener(KIOSK_WIPE_EVENT, handleWipe);
    return () => window.removeEventListener(KIOSK_WIPE_EVENT, handleWipe);
  }, []);

  async function handleToggleInspector() {
    setBusy(true);
    try {
      const next = status.active
        ? await stopOsInspector()
        : await startOsInspector();
      if (!next.supported) {
        announce(
          "OS-wide Windows UI Automation is unavailable in Web or PWA mode. Use the Windows desktop shell.",
          "polite"
        );
      } else {
        announce(
          next.active
            ? "Started OS-Wide Cursor Explorer. Move your cursor over any Windows control."
            : "Stopped OS-Wide Cursor Explorer.",
          "polite"
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="px-4 py-4 max-w-3xl w-full mx-auto space-y-4">
      <section aria-labelledby="os-inspector-heading" className={sectionCard}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="os-inspector-heading"
              className="text-base font-semibold text-stone-100 flex items-center gap-2"
            >
              <svg
                className="w-4 h-4 text-primary-300 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M2 12h20M12 2a15.3 15.3 0 0 1 0 20M12 2a15.3 15.3 0 0 0 0 20" />
              </svg>
              OS-Wide Cursor & Touch Explorer
            </h2>
            <p className="text-sm text-stone-300 leading-relaxed">
              Inspect controls across other Windows desktop applications with spatial audio, boundary pulses, and privacy-safe password redaction. Global shortcut:{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-surface-3 border border-surface-border font-mono text-xs text-stone-100">
                Ctrl+Alt+I / Cmd+Option+I
              </kbd>
              .
            </p>
          </div>

          <button
            type="button"
            data-testid="os-inspector-toggle"
            aria-pressed={status.active}
            disabled={busy}
            onClick={handleToggleInspector}
            className={`min-h-touch px-4 py-2 rounded-xl text-sm font-semibold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 ${
              status.active
                ? "bg-emerald-800 hover:bg-emerald-700 border-emerald-400 text-white"
                : "bg-primary-800 hover:bg-primary-700 border-primary-400 text-white"
            }`}
          >
            {status.active ? "Stop OS Explorer" : "Start OS Explorer"}
          </button>
        </div>

        {!status.supported && (
          <div
            data-testid="os-inspector-web-notice"
            className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5 text-sm text-amber-100 flex items-start gap-2.5"
          >
            <svg
              className="w-4 h-4 text-amber-300 shrink-0 mt-0.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M12 8v4M12 16h.01" />
            </svg>
            <div>
              <p className="font-semibold text-amber-50">
                Web / PWA Fallback Active
              </p>
              <p className="text-xs text-amber-200 mt-1 leading-relaxed">
                System-wide inspection across external Windows apps uses Microsoft UI Automation and requires the Windows desktop shell (global toggle{" "}
                <span className="font-mono">Ctrl+Alt+I</span>). Browser mode remains isolated to this page and stays ready with zero background polling.
              </p>
            </div>
          </div>
        )}

        {status.lastError && status.supported && (
          <p className="mt-3 text-xs text-amber-300" role="status" aria-live="off">
            {status.lastError}
          </p>
        )}
      </section>

      <section
        aria-labelledby="os-inspector-live-heading"
        data-testid="os-inspector-live-card"
        role="status"
        aria-live="off"
        className={sectionCard}
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3
            id="os-inspector-live-heading"
            className="text-sm font-semibold uppercase tracking-[0.16em] text-stone-300"
          >
            Live Inspected Control
          </h3>
          <span className="text-xs font-mono text-stone-300">
            {status.active ? `Polling ${status.pollIntervalMs} ms` : "Idle (0% CPU)"}
          </span>
        </div>

        {currentElement ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-surface-2/80 border border-surface-border px-3 py-2">
              <dt className="text-xs text-stone-400">Control Role</dt>
              <dd className="font-semibold text-stone-100 mt-0.5">
                {currentElement.controlType}
              </dd>
            </div>
            <div className="rounded-lg bg-surface-2/80 border border-surface-border px-3 py-2">
              <dt className="text-xs text-stone-400">Control Name</dt>
              <dd className="font-semibold text-stone-100 mt-0.5 break-words">
                {currentElement.name || "Unlabeled control"}
              </dd>
            </div>
            <div className="rounded-lg bg-surface-2/80 border border-surface-border px-3 py-2">
              <dt className="text-xs text-stone-400">Window / App</dt>
              <dd className="text-stone-200 mt-0.5 break-words">
                {currentElement.windowTitle || "Desktop"}
                {currentElement.processName ? ` (${currentElement.processName})` : ""}
              </dd>
            </div>
            <div className="rounded-lg bg-surface-2/80 border border-surface-border px-3 py-2">
              <dt className="text-xs text-stone-400">Spatial Position & State</dt>
              <dd className="text-stone-200 font-mono text-xs mt-1">
                X {Math.round(currentElement.normX * 100)}% · Y{" "}
                {Math.round(currentElement.normY * 100)}% ·{" "}
                {currentElement.isEnabled ? "Enabled" : "Disabled"}
                {currentElement.isPassword ? " · Password Redacted" : ""}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-stone-300">
            No OS element inspected yet. In the Windows desktop app, enable OS Explorer and move the cursor over another window or taskbar button.
          </p>
        )}
      </section>

      <section
        aria-labelledby="os-inspector-trail-heading"
        data-testid="os-inspector-trail"
        className={sectionCard}
      >
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3
            id="os-inspector-trail-heading"
            className="text-sm font-semibold uppercase tracking-[0.16em] text-stone-300"
          >
            Recent Volatile Trail (Max 5)
          </h3>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              clearOsInspectorTrail();
              announce("Cleared OS explorer trail.", "polite");
            }}
            data-testid="os-inspector-clear-trail"
            className="text-xs"
          >
            Clear Trail
          </Button>
        </div>

        {trail.length === 0 ? (
          <p className="text-xs text-stone-400">
            Volatile in-memory trail is empty. Up to 5 recent controls are held in RAM only and wiped immediately on Kiosk Reset (Alt+Shift+W).
          </p>
        ) : (
          <ul className="space-y-2">
            {trail.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2/80 border border-surface-border px-3 py-2 text-xs"
              >
                <span className="font-medium text-stone-100">
                  {item.element.controlType}:{" "}
                  {item.element.name || "Unlabeled control"}
                </span>
                <span className="text-stone-400 font-mono">
                  {item.element.windowTitle || "Desktop"} ·{" "}
                  {Math.round(item.element.normX * 100)}%,{" "}
                  {Math.round(item.element.normY * 100)}%
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
