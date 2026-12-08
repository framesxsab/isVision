import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useRef,
  useState,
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

interface AriaLiveContextType {
  announce: (message: string, politeness?: Politeness) => void;
}

const AriaLiveContext = createContext<AriaLiveContextType | null>(null);

export function useAnnounce() {
  const ctx = useContext(AriaLiveContext);
  if (!ctx) throw new Error("useAnnounce must be used within AriaLiveProvider");
  return ctx.announce;
}

export function AriaLiveProvider({ children }: { children: ReactNode }) {
  const [politeMessage, setPoliteMessage] = useState("");
  const [assertiveMessage, setAssertiveMessage] = useState("");
  const politeTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const assertiveTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const deduplicatorRef = useRef(createAnnouncementDeduplicator());

  useEffect(() => {
    return () => {
      clearTimeout(politeTimeoutRef.current);
      clearTimeout(assertiveTimeoutRef.current);
    };
  }, []);

  const announce = useCallback((message: string, politeness: Politeness = "polite") => {
    const spokenMessage = normalizeForSpeech(message);
    if (!deduplicatorRef.current.shouldAnnounce(spokenMessage, politeness)) {
      return;
    }

    // Clear first to ensure screen readers pick up repeated messages;
    // keep polite and assertive timers independent so they never cancel each other.
    if (politeness === "assertive") {
      setAssertiveMessage("");
      clearTimeout(assertiveTimeoutRef.current);
      assertiveTimeoutRef.current = setTimeout(() => {
        setAssertiveMessage(spokenMessage);
      }, 50);
    } else {
      setPoliteMessage("");
      clearTimeout(politeTimeoutRef.current);
      politeTimeoutRef.current = setTimeout(() => {
        setPoliteMessage(spokenMessage);
      }, 50);
    }
  }, []);

  return (
    <AriaLiveContext.Provider value={{ announce }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        role="status"
        className="sr-only"
      >
        {politeMessage}
      </div>
      <div
        aria-live="assertive"
        aria-atomic="true"
        role="alert"
        className="sr-only"
      >
        {assertiveMessage}
      </div>
    </AriaLiveContext.Provider>
  );
}
