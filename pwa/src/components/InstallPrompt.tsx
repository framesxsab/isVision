// Install prompt — shown as an inline card on the Settings page (not a popup)
// when the browser signals the PWA is installable. Accessible, dismissible,
// and spoken aloud on first appearance.

import { useEffect, useRef } from "react";
import { useInstallPrompt } from "@/core/hooks/useInstallPrompt";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { Button } from "@/components/Button";

export function InstallPrompt() {
  const { canInstall, promptInstall, dismiss } = useInstallPrompt();
  const announcedRef = useRef(false);

  useEffect(() => {
    if (canInstall && !announcedRef.current) {
      announcedRef.current = true;
      speechEngine.speak(
        "You can install isVisible as an app for faster access and offline support."
      );
    }
  }, [canInstall]);

  if (!canInstall) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="surface-card border border-primary-700/30 rounded-2xl p-4"
    >
      <p className="text-stone-50 font-semibold mb-1">Install isVisible</p>
      <p className="text-sm text-stone-300 leading-relaxed mb-3">
        Add isVisible to your home screen for faster access, full-screen mode,
        and improved offline support.
      </p>
      <div className="flex gap-2">
        <Button
          onClick={() => void promptInstall()}
          aria-label="Install isVisible as an app"
        >
          Install
        </Button>
        <Button
          variant="ghost"
          onClick={dismiss}
          aria-label="Dismiss install prompt"
        >
          Later
        </Button>
      </div>
    </div>
  );
}
