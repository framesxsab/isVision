import { useEffect, useRef } from "react";
import { useConnectivityMonitor } from "@/core/hooks/useConnectivityMonitor";
import { speechEngine } from "@/core/audio/SpeechEngine";

export function OfflineBanner() {
  const { isOnline } = useConnectivityMonitor();
  const wasOnlineRef = useRef(isOnline);

  useEffect(() => {
    if (!isOnline && wasOnlineRef.current) {
      // Transition: online → offline
      speechEngine.init();
      speechEngine.interrupt(
        "You are offline. " +
        "AI Vision, Accessible Reader URL fetch, and Jev voice intent require internet. " +
        "Touch Explorer, Voice Navigation local commands, Tactile Lab, Drills, " +
        "and Reader for already-loaded content still work."
      );
    } else if (isOnline && !wasOnlineRef.current) {
      // Transition: offline → online
      speechEngine.speak("Back online. All features are available.");
    }
    wasOnlineRef.current = isOnline;
  }, [isOnline]);

  if (isOnline) return null;

  return (
    <div
      className="bg-yellow-900/80 text-yellow-200 text-center px-4 py-2 text-sm"
      role="status"
      aria-live="polite"
    >
      You are offline. AI Vision and Reader URL fetch require internet.
      Local features still work.
    </div>
  );
}
