import { useEffect } from "react";
import { useSettingsStore } from "@/core/store/settingsStore";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { useAnnounce } from "@/core/a11y/AriaLive";

/**
 * Syncs `screenReaderMode` to `SpeechEngine` and registers the global
 * `Alt+Shift+S` shortcut to toggle Screen Reader Mode from any route,
 * announcing the new state politely via `aria-live="polite"`.
 */
export function useScreenReaderModeHotkey() {
  const screenReaderMode = useSettingsStore((s) => s.screenReaderMode);
  const announce = useAnnounce();

  useEffect(() => {
    speechEngine.setScreenReaderMode(screenReaderMode);
  }, [screenReaderMode]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
      if (e.key.toLowerCase() !== "s") return;

      e.preventDefault();
      const store = useSettingsStore.getState();
      const next = !store.screenReaderMode;
      store.setScreenReaderMode(next);
      announce(
        next
          ? "Screen Reader Mode enabled. Built-in speech muted."
          : "Screen Reader Mode disabled. Built-in speech active.",
        "polite"
      );
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [announce]);
}
