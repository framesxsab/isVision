import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAnnounce } from "@/core/a11y/AriaLive";
import type { AccessibleDocument } from "@/core/document/AccessibleDocument";
import {
  routeClipboardToBraille,
  routeClipboardToReader,
  subscribeDesktopShortcuts,
} from "@/core/platform/desktopShortcuts";

async function forwardDocToConnectedBraille(doc: AccessibleDocument): Promise<void> {
  const { useBridgeStore } = await import("@/core/bridge/bridgeStore");
  const bridgeState = useBridgeStore.getState().state;
  if (bridgeState !== "ready") return;

  const [{ bridgeClient }, { documentToTactileText }] = await Promise.all([
    import("@/core/bridge/bridgeClient"),
    import("@/core/document/AccessibleDocument"),
  ]);

  const tactile = documentToTactileText(doc);
  const firstBlock = doc.blocks[0];
  bridgeClient.sendBlock({
    id: firstBlock?.id ?? "clipboard_block_0",
    type: firstBlock?.type ?? "paragraph",
    text: tactile.text,
    sourceType: "clipboard",
    recommendedBrailleMode: tactile.recommendedMode,
    tactileText: tactile.text,
  });
}

/**
 * Listens for system-wide Tauri global shortcuts (Clipboard → Reader and
 * Clipboard → Braille) when running inside the Desktop shell.
 * Cleanly acts as a no-op in pure browser / PWA mode.
 */
export function useDesktopGlobalShortcuts() {
  const navigate = useNavigate();
  const announce = useAnnounce();

  useEffect(() => {
    return subscribeDesktopShortcuts({
      onClipboardToReader: (payload) => {
        void routeClipboardToReader(payload, { navigate, announce });
      },
      onClipboardToBraille: (payload) => {
        void routeClipboardToBraille(payload, {
          navigate,
          announce,
          sendToConnectedBraille: forwardDocToConnectedBraille,
        });
      },
    });
  }, [announce, navigate]);
}
