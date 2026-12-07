// PWA install prompt hook.
//
// Captures the `beforeinstallprompt` event (Chromium-only) and exposes it
// as React state. The Settings page can render an "Install" CTA when the
// browser signals the PWA is installable.
//
// Non-Chromium browsers never fire the event, so `canInstall` stays false
// and the UI gracefully omits the button — no broken empty state.

import { useState, useEffect, useCallback } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISSED_KEY = "isvisible.installDismissed";

export interface InstallPromptState {
  /** True when the browser has signaled the app is installable. */
  canInstall: boolean;
  /** True when the user has dismissed the prompt in this session. */
  isDismissed: boolean;
  /** Trigger the native install dialog. */
  promptInstall: () => Promise<void>;
  /** Alias for promptInstall — backward compat with existing consumers. */
  install: () => Promise<void>;
  /** Record that the user chose "later". */
  dismiss: () => void;
}

export function useInstallPrompt(): InstallPromptState {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isDismissed, setIsDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const handler = (e: Event) => {
      // Prevent the mini-infobar from showing — we provide our own UI.
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handler);

    // If the app was already installed, the event never fires — canInstall
    // stays false, which is correct.
    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
    }
  }, [deferredPrompt]);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    try {
      sessionStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Private browsing — silently ignore.
    }
  }, []);

  return {
    canInstall: deferredPrompt !== null && !isDismissed,
    isDismissed,
    promptInstall,
    install: promptInstall,
    dismiss,
  };
}
