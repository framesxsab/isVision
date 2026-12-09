import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import { normalizeForSpeech } from "./speechTextNormalizer";

export type Politeness = "polite" | "assertive";

export const DEFAULT_DEDUPE_WINDOW_MS = 400;

interface LastAnnouncement {
  text: string;
  at: number;
}

export function createAnnouncementDeduplicator(
  windowMs = DEFAULT_DEDUPE_WINDOW_MS
) {
  const lastByChannel: Record<Politeness, LastAnnouncement | null> = {
    polite: null,
    assertive: null,
  };

  return {
    shouldAnnounce(
      message: string,
      politeness: Politeness,
      now = Date.now()
    ): boolean {
      const normalized = message.trim();
      if (!normalized) return false;
      const prev = lastByChannel[politeness];
      if (prev && prev.text === normalized && now - prev.at < windowMs) {
        return false;
      }
      lastByChannel[politeness] = { text: normalized, at: now };
      return true;
    },
    reset(): void {
      lastByChannel.polite = null;
      lastByChannel.assertive = null;
    },
  };
}

export interface AriaLiveSnapshot {
  polite: string;
  assertive: string;
}

export interface AriaLiveChannel {
  announce: (message: string, politeness?: Politeness) => boolean;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => AriaLiveSnapshot;
  dispose: () => void;
}

export function createAriaLiveChannel(
  windowMs = DEFAULT_DEDUPE_WINDOW_MS
): AriaLiveChannel {
  let snapshot: AriaLiveSnapshot = { polite: "", assertive: "" };
  let disposed = false;
  let politeTimeout: ReturnType<typeof setTimeout> | undefined;
  let assertiveTimeout: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const deduplicator = createAnnouncementDeduplicator(windowMs);

  const emit = (next: AriaLiveSnapshot) => {
    snapshot = next;
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    announce(message: string, politeness: Politeness = "polite"): boolean {
      if (disposed) return false;
      const spokenMessage = normalizeForSpeech(message);
      if (!deduplicator.shouldAnnounce(spokenMessage, politeness)) {
        return false;
      }

      // Clear first to ensure screen readers pick up repeated messages;
      // keep polite and assertive timers independent so they never cancel each other.
      if (politeness === "assertive") {
        if (snapshot.assertive !== "") {
          emit({ ...snapshot, assertive: "" });
        }
        clearTimeout(assertiveTimeout);
        assertiveTimeout = setTimeout(() => {
          if (!disposed) {
            emit({ ...snapshot, assertive: spokenMessage });
          }
        }, 50);
      } else {
        if (snapshot.polite !== "") {
          emit({ ...snapshot, polite: "" });
        }
        clearTimeout(politeTimeout);
        politeTimeout = setTimeout(() => {
          if (!disposed) {
            emit({ ...snapshot, polite: spokenMessage });
          }
        }, 50);
      }
      return true;
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot(): AriaLiveSnapshot {
      return snapshot;
    },
    dispose(): void {
      disposed = true;
      clearTimeout(politeTimeout);
      clearTimeout(assertiveTimeout);
      listeners.clear();
    },
  };
}

interface AriaLiveContextType {
  announce: (message: string, politeness?: Politeness) => void;
}

const AriaLiveContext = createContext<AriaLiveContextType | null>(null);

export function useAnnounce() {
  const ctx = useContext(AriaLiveContext);
  if (!ctx) throw new Error("useAnnounce must be used within AriaLiveProvider");
  return ctx.announce;
}

const LiveRegionOutlets = memo(function LiveRegionOutlets({
  channel,
}: {
  channel: AriaLiveChannel;
}) {
  const { polite, assertive } = useSyncExternalStore(
    channel.subscribe,
    channel.getSnapshot,
    channel.getSnapshot
  );

  return (
    <>
      <div
        aria-live="polite"
        aria-atomic="true"
        role="status"
        className="sr-only"
      >
        {polite}
      </div>
      <div
        aria-live="assertive"
        aria-atomic="true"
        role="alert"
        className="sr-only"
      >
        {assertive}
      </div>
    </>
  );
});

export function AriaLiveProvider({ children }: { children: ReactNode }) {
  const channelRef = useRef<AriaLiveChannel | null>(null);
  if (!channelRef.current) {
    channelRef.current = createAriaLiveChannel();
  }

  useEffect(() => {
    return () => {
      channelRef.current?.dispose();
      channelRef.current = null;
    };
  }, []);

  const announce = useCallback(
    (message: string, politeness: Politeness = "polite") => {
      channelRef.current?.announce(message, politeness);
    },
    []
  );

  const contextValue = useMemo(() => ({ announce }), [announce]);

  return (
    <AriaLiveContext.Provider value={contextValue}>
      {children}
      <LiveRegionOutlets channel={channelRef.current} />
    </AriaLiveContext.Provider>
  );
}
