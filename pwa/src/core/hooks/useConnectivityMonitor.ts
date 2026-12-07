// Rich connectivity monitor that replaces the simple useOnlineStatus hook
// with debounced state transitions, timestamp tracking, and sessionStorage
// persistence for the offline readiness report.
//
// Mobile networks often toggle online/offline rapidly ("flapping"). The 1 s
// hysteresis prevents the UI from flip-flopping the banner on brief glitches.

import { useState, useEffect, useCallback, useRef } from "react";

const LAST_ONLINE_KEY = "isvisible.lastOnlineAt";
const HYSTERESIS_MS = 1000;

export interface ConnectivityState {
  isOnline: boolean;
  lastOnlineAt: number | null;
  lastOfflineAt: number | null;
}

function readLastOnline(): number | null {
  try {
    const raw = sessionStorage.getItem(LAST_ONLINE_KEY);
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

function writeLastOnline(ts: number): void {
  try {
    sessionStorage.setItem(LAST_ONLINE_KEY, String(ts));
  } catch {
    // Private browsing may block writes — silently ignore.
  }
}

/**
 * Returns rich connectivity state with debounced transitions.
 * Write `lastOnlineAt` to sessionStorage so the offline readiness report
 * can read it without importing React hooks.
 */
export function useConnectivityMonitor(): ConnectivityState {
  const [state, setState] = useState<ConnectivityState>(() => {
    const online = typeof navigator !== "undefined" ? navigator.onLine : true;
    return {
      isOnline: online,
      lastOnlineAt: online ? Date.now() : readLastOnline(),
      lastOfflineAt: online ? null : Date.now(),
    };
  });

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applyTransition = useCallback((online: boolean) => {
    // Clear any pending debounced transition
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const now = Date.now();
      setState((prev) => {
        if (prev.isOnline === online) return prev;
        if (online) {
          writeLastOnline(now);
          return { isOnline: true, lastOnlineAt: now, lastOfflineAt: prev.lastOfflineAt };
        }
        return { isOnline: false, lastOnlineAt: prev.lastOnlineAt, lastOfflineAt: now };
      });
    }, HYSTERESIS_MS);
  }, []);

  useEffect(() => {
    const onOnline = () => applyTransition(true);
    const onOffline = () => applyTransition(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    // Record current online timestamp on mount
    if (navigator.onLine) {
      writeLastOnline(Date.now());
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, [applyTransition]);

  return state;
}

/**
 * Backward-compatible wrapper that returns a simple boolean.
 * Drop-in replacement for the original useOnlineStatus hook.
 */
export function useOnlineStatus(): boolean {
  return useConnectivityMonitor().isOnline;
}
