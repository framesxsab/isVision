import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/Button";
import {
  PageShell,
  toggleActive,
  toggleInactive,
  textareaClass,
} from "@/components/PageShell";
import {
  IconBraille,
  IconClipboard,
  IconRefresh,
  IconUpload,
} from "@/components/Icons";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { speechEngine } from "@/core/audio/SpeechEngine";
import {
  detectClipboardRead,
  detectWebHid,
  detectWebSerial,
} from "@/core/utils/capabilities";
import {
  buildTactileFrames,
  serializeCompactFrames,
  serializeFrames,
  translateGrade1Debug,
  type BrailleCell,
  type TactileFrame,
} from "./brailleFrames";
import {
  ALLOWED_FILE_EXTENSIONS,
  detectCodeOrMath,
  MAX_INPUT_CHARS,
  readTextFile,
  takeTactileHandoff,
} from "./inputAdapters";
import {
  formatExportTime,
  recordExport,
  type ExportAction,
  type ExportHistoryEntry,
} from "./exportHistory";
import { ScaledPreview, ZoomControls, type ZoomLevel } from "./previewZoom";
import { useTactileStore } from "./tactileStore";
import { downloadBrfFile } from "./brfExporter";
import { useBridgeStore } from "@/core/bridge/bridgeStore";
import { bridgeClient } from "@/core/bridge/bridgeClient";
import type { AccessibleDocument } from "@/core/document/AccessibleDocument";

type SerialPortLike = {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  writable: WritableStream<Uint8Array> | null;
};

type NavigatorWithSerial = Navigator & {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
};

const DEFAULT_TEXT = "isVisible tactile output lab";
const GROUP_SIZES = [1, 4, 8] as const;
const SERIAL_BAUD_RATE = 115200;
const SERIAL_FRAME_MARGIN_MS = 25;

// Languages we expose for Grade 2 (Liblouis). The id is a subset of
// LiblouisTableId; the label is the accessible name shown in the UI.
const LANGUAGE_OPTIONS = [
  { id: "en-g2", label: "English UEB" },
  { id: "fr-g2", label: "Français" },
  { id: "de-g2", label: "Deutsch" },
  { id: "en-comp8", label: "8-Dot Computer Braille" },
  { id: "es-g1", label: "Español" },
  { id: "hi-g1", label: "हिन्दी (Hindi)" },
  { id: "nemeth", label: "Nemeth Math" },
] as const;

function moveLanguageSelection(
  event: ReactKeyboardEvent<HTMLElement>,
  current: string,
  select: (next: (typeof LANGUAGE_OPTIONS)[number]["id"]) => void
) {
  const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
  const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
  const first = event.key === "Home";
  const last = event.key === "End";
  if (!forward && !backward && !first && !last) return;

  event.preventDefault();
  const currentIndex = Math.max(0, LANGUAGE_OPTIONS.findIndex((option) => option.id === current));
  const nextIndex = first
    ? 0
    : last
      ? LANGUAGE_OPTIONS.length - 1
      : forward
        ? (currentIndex + 1) % LANGUAGE_OPTIONS.length
        : (currentIndex - 1 + LANGUAGE_OPTIONS.length) % LANGUAGE_OPTIONS.length;
  const next = LANGUAGE_OPTIONS[nextIndex]!.id;
  select(next);
  window.setTimeout(() => {
    const target = document.querySelector<HTMLElement>(`[data-radio-value="${next}"]`);
    target?.focus();
  }, 0);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function TactileOutputPage() {
  const navigate = useNavigate();
  const announce = useAnnounce();

  // Persisted settings (zustand persist; survives reload + reinstall).
  const translatorMode = useTactileStore((s) => s.translatorMode);
  const setTranslatorMode = useTactileStore((s) => s.setTranslatorMode);
  const language = useTactileStore((s) => s.language);
  const setLanguage = useTactileStore((s) => s.setLanguage);
  const groupSize = useTactileStore((s) => s.groupSize);
  const setGroupSize = useTactileStore((s) => s.setGroupSize);
  const outputFormat = useTactileStore((s) => s.outputFormat);
  const setOutputFormat = useTactileStore((s) => s.setOutputFormat);
  const holdMs = useTactileStore((s) => s.holdMs);
  const setHoldMs = useTactileStore((s) => s.setHoldMs);
  const blankBetweenFrames = useTactileStore((s) => s.blankBetweenFrames);
  const setBlankBetweenFrames = useTactileStore((s) => s.setBlankBetweenFrames);
  const lastImportedText = useTactileStore((s) => s.lastImportedText);
  const lastImportSource = useTactileStore((s) => s.lastImportSource);
  const rememberImportedText = useTactileStore((s) => s.rememberImportedText);

  // Transient state — not worth persisting, derived on every render or only
  // meaningful within the current session.
  const [text, setText] = useState<string>(() => lastImportedText || DEFAULT_TEXT);
  const [status, setStatus] = useState("Ready");
  const [cells, setCells] = useState<BrailleCell[]>(() =>
    translateGrade1Debug(lastImportedText || DEFAULT_TEXT)
  );
  const [translatorBusy, setTranslatorBusy] = useState(false);
  const [translatorError, setTranslatorError] = useState<string | null>(null);
  // Incremented when the user clicks Retry after a Liblouis failure; the
  // translator effect watches it so the click triggers a fresh attempt
  // without us having to expose an imperative handle.
  const [retryToken, setRetryToken] = useState(0);

  // Phase 2 UX polish: preview zoom level and the session export history
  // (last 5 copy/save/send actions, replayable). Both are transient — zoom
  // resets per visit and history is intentionally not persisted.
  const [zoom, setZoom] = useState<ZoomLevel>(1);
  const [exportHistory, setExportHistory] = useState<ExportHistoryEntry[]>([]);

  // Browser-feature detection. Memoised so re-renders don't re-probe globals
  // and the consumer can compare report references cheaply.
  const serialCap = useMemo(() => detectWebSerial(), []);
  const hidCap = useMemo(() => detectWebHid(), []);
  const clipboardReadCap = useMemo(() => detectClipboardRead(), []);

  // Phase 6: Local OS Companion Bridge State
  const bridgeState = useBridgeStore((s) => s.state);
  const bridgeCaps = useBridgeStore((s) => s.capabilities);
  const bridgeToken = useBridgeStore((s) => s.pairingToken);
  const bridgeError = useBridgeStore((s) => s.errorMessage);
  const reconnectAttempts = useBridgeStore((s) => s.reconnectAttempts);
  const [tokenInput, setTokenInput] = useState(bridgeToken);
  const [handoffDoc, setHandoffDoc] = useState<AccessibleDocument | null>(null);

  useEffect(() => {
    setTokenInput(bridgeToken);
  }, [bridgeToken]);

  const bridgeStatusDescription = {
    disabled: "Local OS companion is disabled.",
    connecting: "Connecting to local companion on 127.0.0.1:8765...",
    pairing: "Companion requires authentication. Enter pairing token below.",
    ready: bridgeCaps?.mock
      ? "Simulation mode: No physical braille display is receiving output."
      : bridgeCaps?.brltty && bridgeCaps.cellCount === 0
      ? "BRLTTY detected: No braille display connected."
      : bridgeCaps?.brltty && !bridgeCaps.mock
      ? `Physical braille display connected: Output: BRLTTY. Cells: ${bridgeCaps.cellCount}. Dots: ${bridgeCaps.dotCount}.`
      : "Companion bridge authenticated and ready.",
    reconnecting: `Connection lost. Reconnecting (attempt ${reconnectAttempts} of 3)...`,
    error: `Bridge error: ${bridgeError || "Unknown error"}`,
    disconnected: "Local companion not running or disconnected.",
  }[bridgeState];

  const bridgeBadgeLabel = {
    disabled: "Not Connected",
    disconnected: "Disconnected",
    connecting: "Connecting...",
    pairing: "Pairing Required",
    reconnecting: `Reconnecting (${reconnectAttempts}/3)...`,
    ready: bridgeCaps?.mock
      ? "Connected — Mock display"
      : bridgeCaps?.brltty && bridgeCaps.cellCount === 0
      ? "BRLTTY (No Display)"
      : bridgeCaps?.brltty && !bridgeCaps.mock
      ? "Connected — BRLTTY"
      : (bridgeCaps?.deviceName ? `${bridgeCaps.deviceName} Connected` : "Connected"),
    error: "Connection Error",
  }[bridgeState];

  const bridgeBadgeClass = {
    disabled: "bg-surface-3 text-stone-400 border border-surface-border",
    disconnected: "bg-surface-3 text-stone-400 border border-surface-border",
    connecting: "bg-amber-950/80 text-amber-300 border border-amber-800",
    pairing: "bg-amber-950/80 text-amber-300 border border-amber-800",
    reconnecting: "bg-amber-950/80 text-amber-300 border border-amber-800",
    ready: "bg-emerald-950/80 text-emerald-300 border border-emerald-800",
    error: "bg-rose-950/80 text-rose-300 border border-rose-800",
  }[bridgeState];

  const handleConnectCompanion = () => {
    announce("Connecting to local OS companion...");
    bridgeClient.connect();
  };

  const handleConfirmPairing = () => {
    if (!tokenInput.trim()) return;
    announce("Submitting pairing token...");
    bridgeClient.authenticate(tokenInput.trim());
  };

  const handleSendBridgeText = () => {
    if (bridgeState !== "ready") return;
    if (handoffDoc?.blocks?.length === 1) {
      const b = handoffDoc.blocks[0]!;
      const recMode =
        b.type === "code" || b.type === "terminal_output" || b.type === "math"
          ? "g1"
          : "g2";
      bridgeClient.sendBlock({
        id: b.id,
        type: b.type,
        text: b.text,
        sourceType: "reader",
        recommendedBrailleMode: recMode,
        tactileText: b.text,
      });
      announce("Sent current accessible block to local companion");
    } else if (cells && cells.length > 0 && bridgeCaps?.supportsFrames) {
      bridgeClient.sendFrame({
        index: 0,
        cellStart: 0,
        masks: cells.map((c) => c.mask),
      });
      announce(`Sent ${cells.length} braille cells to local companion`);
    } else {
      bridgeClient.sendText(text);
      announce("Sent text to local companion");
    }
  };

  const handleClearBridge = () => {
    if (bridgeState !== "ready") return;
    bridgeClient.clearDisplay();
    announce("Cleared display on companion");
  };

  const handleDisconnectCompanion = () => {
    bridgeClient.disconnect();
    announce("Disconnected from companion");
  };

  useEffect(() => {
    // Consume any text another module handed off (e.g. Reader). One-shot so
    // a stale handoff doesn't keep stomping the textarea on later mounts.
    const handoff = takeTactileHandoff();
    if (handoff && handoff.text.trim().length > 0) {
      setText(handoff.text);
      if (handoff.document) {
        setHandoffDoc(handoff.document);
      }
      if (handoff.recommendedMode) {
        setTranslatorMode(handoff.recommendedMode);
      }
      rememberImportedText(handoff.text, handoff.source);
      const label = handoff.source ? `text from ${handoff.source}` : "imported text";
      const blockCount = handoff.document?.blocks?.length;
      const structSummary = blockCount ? ` with ${blockCount} accessible blocks` : "";
      const modeNotice = handoff.recommendedMode === "g1" ? " Switched to Grade 1 Computer Braille for code clarity." : "";
      announce(`Loaded ${label}${structSummary}.${modeNotice} ${handoff.text.length} characters.`);
      return;
    }
    if (lastImportedText && lastImportedText.length > 0) {
      // No fresh handoff — but the user has imported text from a previous
      // session, which is what's currently in the textarea. Tell them where
      // it came from so they're not surprised by stale content.
      const label = lastImportSource ? `from ${lastImportSource}` : "imported earlier";
      announce(`Tactile Lab. Restored last imported text ${label}.`);
      return;
    }
    announce(
      "Tactile Lab. Edit the source text, pick a translator, and stream frames to a connected device."
    );
    // Only run on mount; the deps are stable selectors / setters that
    // don't change identity, so adding them would just create noise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Don't steal keystrokes from the source-text textarea, the hold-time
      // input, or any other form control the user is actively typing into.
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable
      ) {
        return;
      }
      // Plain unmodified letters only — leave OS chords alone.
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

      switch (e.key.toLowerCase()) {
        case "c":
          e.preventDefault();
          copyFramesRef.current();
          break;
        case "s":
          e.preventDefault();
          saveFramesRef.current();
          break;
        case "n":
          e.preventDefault();
          sendSerialRef.current();
          break;
        case "v":
          e.preventDefault();
          speakPreviewRef.current();
          break;
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (translatorMode === "g1") {
      setTranslatorBusy(false);
      setTranslatorError(null);
      setCells(translateGrade1Debug(text));
      return;
    }

    let cancelled = false;
    setTranslatorBusy(true);
    setTranslatorError(null);

    // Dynamic import keeps the ~1.6 MB Liblouis WASM off the initial bundle.
    // Race against a 30s timeout so a stalled WASM download shows an error
    // instead of leaving the UI permanently in "Loading Liblouis…" state.
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Liblouis took too long to load. Check your connection and press Retry.")), 30_000)
    );
    Promise.race([
      import("./liblouisAdapter").then(({ translateWithTable }) => translateWithTable(text, language)),
      timeout,
    ])
      .then((result) => {
        if (cancelled) return;
        setCells(result);
        setTranslatorBusy(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : "Liblouis failed to translate.";
        setTranslatorError(message);
        setCells(translateGrade1Debug(text));
        setTranslatorBusy(false);
      });

    return () => {
      cancelled = true;
    };
    // retryToken is included so the Retry button can force a new attempt
    // even when text/mode/language haven't changed.
  }, [text, translatorMode, language, retryToken]);

  const frames = useMemo(() => buildTactileFrames(cells, groupSize), [cells, groupSize]);
  const frameText = useMemo(() => serializeFrames(frames), [frames]);
  const compactText = useMemo(
    () => serializeCompactFrames(frames, { holdMs, blankBetweenFrames }),
    [blankBetweenFrames, frames, holdMs]
  );
  const activeOutput = outputFormat === "json" ? frameText : compactText;
  const braillePreview = useMemo(() => cells.map((cell) => cell.unicode).join(""), [cells]);

  const updateStatus = (message: string) => {
    setStatus(message);
    announce(message);
  };

  const recordExportNow = (action: ExportAction) => {
    setExportHistory((history) =>
      recordExport(history, {
        at: Date.now(),
        action,
        format: outputFormat,
        cellCount: cells.length,
        text,
      })
    );
  };

  const replayExport = (entry: ExportHistoryEntry) => {
    setText(entry.text);
    updateStatus(`Replayed ${entry.action} from ${formatExportTime(entry.at)}.`);
  };

  const copyFrames = async () => {
    try {
      await navigator.clipboard.writeText(activeOutput);
      recordExportNow("copy");
      updateStatus(`${outputFormat === "json" ? "JSON" : "Compact"} output copied.`);
      speechEngine.interrupt("Output copied.");
    } catch {
      updateStatus("Copy failed. Select the JSON text manually.");
      speechEngine.interrupt("Copy failed.");
    }
  };

  const saveFrames = () => {
    const extension = outputFormat === "json" ? "jsonl" : "txt";
    const blob = new Blob([activeOutput], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `isvisible-tactile-frames.${extension}`;
    anchor.click();
    URL.revokeObjectURL(url);
    recordExportNow("save");
    updateStatus("Frame file created.");
  };

  const exportBrf = () => {
    const lineWidth: 40 | 80 = bridgeCaps?.cellCount === 80 ? 80 : 40;
    const result = downloadBrfFile(braillePreview, {
      title: lastImportSource || handoffDoc?.metadata?.title || "isvision-braille",
      lineWidth,
    });
    if (!result.content) {
      updateStatus("Nothing to export as BRF yet. Enter text first.");
      announce("Nothing to export as BRF yet.", "polite");
      return;
    }
    recordExportNow("save");
    const msg = `Exported ${result.filename} (${result.lineCount} lines, ${result.pageCount} ${result.pageCount === 1 ? "page" : "pages"}, ${lineWidth} cells).`;
    updateStatus(msg);
    announce(msg, "polite");
    speechEngine.interrupt(msg);
  };

  // Bidirectional Braille Input: pan through frames and re-emit to connected display
  const activeFrameIndexRef = useRef(0);
  useEffect(() => {
    return bridgeClient.onInput((ev) => {
      if (frames.length === 0) return;
      if (ev.type === "pan_right") {
        activeFrameIndexRef.current = Math.min(frames.length - 1, activeFrameIndexRef.current + 1);
      } else if (ev.type === "pan_left") {
        activeFrameIndexRef.current = Math.max(0, activeFrameIndexRef.current - 1);
      } else if (ev.type === "route_cursor") {
        const frame = frames[activeFrameIndexRef.current];
        if (frame) {
          announce(`Routed cursor to cell ${ev.cellIndex + 1}.`, "polite");
        }
        return;
      } else {
        return;
      }
      const nextFrame = frames[activeFrameIndexRef.current];
      if (nextFrame) {
        if (useBridgeStore.getState().state === "ready") {
          bridgeClient.sendFrame({
            index: nextFrame.index,
            cellStart: nextFrame.cellStart,
            masks: nextFrame.cells.map((c) => c.mask),
          });
        }
        announce(`Frame ${activeFrameIndexRef.current + 1} of ${frames.length}.`, "polite");
      }
    });
  }, [frames, announce]);

  const speakPreview = () => {
    speechEngine.interrupt(`${cells.length} cells in ${frames.length} frames. ${braillePreview}`);
  };

  // Refs are updated by every render so the keydown handler always calls
  // the latest closure without us having to re-attach the listener.
  const copyFramesRef = useRef<() => void>(() => {});
  const saveFramesRef = useRef<() => void>(() => {});
  const speakPreviewRef = useRef<() => void>(() => {});
  const sendSerialRef = useRef<() => void>(() => {});

  const sendHid = async () => {
    if (!hidCap.available) {
      updateStatus(`${hidCap.reason} ${hidCap.suggestion}`);
      speechEngine.interrupt(hidCap.reason);
      return;
    }
    // Dynamic import: the adapter file is ~3 KB but only the HID-curious
    // users ever need it, so deferring keeps it out of the initial chunk.
    const { sendBraille } = await import("./webHidAdapter");
    const result = await sendBraille(cells);
    updateStatus(result.message);
    speechEngine.interrupt(result.message);
  };

  const sendSerial = async () => {
    if (!serialCap.available) {
      updateStatus(`${serialCap.reason} ${serialCap.suggestion}`);
      speechEngine.interrupt(serialCap.reason);
      return;
    }
    const serial = (navigator as NavigatorWithSerial).serial!;

    let port: SerialPortLike | null = null;
    let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;

    try {
      port = await serial.requestPort();
      await port.open({ baudRate: SERIAL_BAUD_RATE });

      if (!port.writable) {
        throw new Error("Serial port is not writable.");
      }

      writer = port.writable.getWriter();
      const encoder = new TextEncoder();

      for (const line of compactText.split(/\r?\n/)) {
        await writer.write(encoder.encode(`${line}\n`));
        if (line.startsWith("F ")) {
          await sleep(holdMs + SERIAL_FRAME_MARGIN_MS);
        }
      }

      recordExportNow("send");
      updateStatus(`Sent ${frames.length} compact frames over serial.`);
      speechEngine.interrupt(`Sent ${frames.length} frames.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Serial send failed.";
      updateStatus(message);
      speechEngine.interrupt(message);
    } finally {
      writer?.releaseLock();
      await port?.close().catch(() => undefined);
    }
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const pasteFromClipboard = async () => {
    if (!clipboardReadCap.available) {
      updateStatus(`${clipboardReadCap.reason} ${clipboardReadCap.suggestion}`);
      speechEngine.interrupt(clipboardReadCap.reason);
      return;
    }
    try {
      const pasted = await navigator.clipboard.readText();
      // Cap matches the file and handoff paths so all three sources clip at
      // the same length — drift between them would surprise users who hit
      // the limit on one path but not another.
      const trimmed = pasted.slice(0, MAX_INPUT_CHARS);
      if (trimmed.length === 0) {
        updateStatus("Clipboard is empty. Copy some text first, then try again.");
        return;
      }
      setText(trimmed);
      rememberImportedText(trimmed, "clipboard");
      updateStatus(`Pasted ${trimmed.length} characters from clipboard.`);
    } catch {
      // Permission denied or focus issues — surface a concrete next step
      // rather than the raw browser error.
      updateStatus(
        "Clipboard read was blocked. Allow clipboard access in your browser settings, or paste into the textarea by hand."
      );
      speechEngine.interrupt("Clipboard read blocked.");
    }
  };

  const onFileChosen = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset the input so picking the same file twice re-fires onChange.
    event.target.value = "";
    if (!file) return;
    const result = await readTextFile(file);
    if (!result.ok) {
      updateStatus(result.message);
      speechEngine.interrupt(result.message);
      return;
    }
    setText(result.text);
    rememberImportedText(result.text, result.filename);
    updateStatus(`Loaded ${result.filename} (${result.text.length} characters).`);
  };

  copyFramesRef.current = copyFrames;
  saveFramesRef.current = saveFrames;
  speakPreviewRef.current = speakPreview;
  sendSerialRef.current = sendSerial;

  return (
    <PageShell
      title="Tactile Lab"
      accent="rose"
      headerRight={
        <span className="text-sm text-stone-400" aria-hidden="true">{status}</span>
      }
    >
      <div className="flex-1 px-4 py-5 pb-nav-action max-w-3xl mx-auto w-full">
        <div className="lg:grid lg:grid-cols-2 lg:gap-8">
          {/* Left column: Source Text, Translator, Frame Size, Device Protocol */}
          <div className="space-y-6">
            <section aria-labelledby="input-heading">
              <div className="flex items-center justify-between mb-2">
                <h2 id="input-heading" className="text-lg font-semibold text-white">
                  Source Text
                </h2>
                <div className="flex items-center gap-1" role="group" aria-label="Source actions">
                  <Button
                    variant="ghost"
                    onClick={pasteFromClipboard}
                    disabled={!clipboardReadCap.available}
                    aria-label={
                      clipboardReadCap.available
                        ? "Paste text from clipboard"
                        : `Paste from clipboard unavailable. ${clipboardReadCap.suggestion}`
                    }
                  >
                    <IconClipboard className="w-5 h-5" />
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Upload a text or markdown file"
                  >
                    <IconUpload className="w-5 h-5" />
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setText(DEFAULT_TEXT)}
                    aria-label="Reset text to the example phrase"
                  >
                    <IconRefresh className="w-5 h-5" />
                  </Button>
                </div>
              </div>
              <label htmlFor="tactile-source" className="sr-only">
                Text to convert into braille tactile frames
              </label>
              <textarea
                id="tactile-source"
                value={text}
                onChange={(event) => setText(event.target.value)}
                className={`${textareaClass} min-h-36`}
                spellCheck={false}
              />
              {text.trim().length === 0 && (
                <p
                  role="status"
                  aria-live="polite"
                  data-testid="tactile-empty-text"
                  className="text-sm text-stone-400 mt-2 px-3 py-2 rounded-lg bg-surface-2 border border-surface-border leading-relaxed"
                >
                  No text yet. Paste from the clipboard, upload a .txt or .md file, or type above to
                  generate braille frames.
                </p>
              )}
              {/* Visually hidden file picker; the Upload button triggers click().
                  accept narrows the system picker, but the adapter still validates
                  extension + MIME because mobile browsers ignore accept hints. */}
              <input
                ref={fileInputRef}
                type="file"
                accept={ALLOWED_FILE_EXTENSIONS.join(",") + ",text/*"}
                className="sr-only"
                onChange={onFileChosen}
                aria-hidden="true"
                tabIndex={-1}
              />
            </section>

            <section aria-labelledby="translator-heading">
              <h2 id="translator-heading" className="text-lg font-semibold text-white mb-3">
                Translator
              </h2>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Braille translation mode">
                <button
                  type="button"
                  onClick={() => setTranslatorMode("g1")}
                  className={`px-3 py-2 ${
                    translatorMode === "g1" ? toggleActive : toggleInactive
                  }`}
                  aria-pressed={translatorMode === "g1"}
                >
                  Grade 1 (debug)
                </button>
                <button
                  type="button"
                  onClick={() => setTranslatorMode("g2")}
                  className={`px-3 py-2 ${
                    translatorMode === "g2" ? toggleActive : toggleInactive
                  }`}
                  aria-pressed={translatorMode === "g2"}
                  aria-describedby="translator-help"
                >
                  Grade 2 (Liblouis)
                </button>
              </div>
              <p id="translator-help" className="text-sm text-stone-300 mt-2">
                Grade 1 uses the bundled debug mapping. Grade 2 loads Liblouis on demand —
                first use downloads about 1.6 MB.
              </p>

              {translatorMode === "g2" && (
                <fieldset className="mt-3">
                  <legend className="text-sm font-semibold text-stone-200 mb-2">Language</legend>
                  <div
                    className="grid grid-cols-2 sm:grid-cols-3 gap-2"
                    role="radiogroup"
                    aria-label="Liblouis braille language"
                  >
                    {LANGUAGE_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={language === option.id}
                        tabIndex={language === option.id ? 0 : -1}
                        data-radio-value={option.id}
                        onClick={() => setLanguage(option.id)}
                        onKeyDown={(event) =>
                          moveLanguageSelection(event, language, setLanguage)
                        }
                        className={`px-3 py-2 text-sm ${
                          language === option.id ? toggleActive : toggleInactive
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              {(handoffDoc?.blocks.some(
                (b) => b.type === "code" || b.type === "terminal_output"
              ) ||
                detectCodeOrMath(text)) &&
                !(translatorMode === "g2" && language === "en-comp8") && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary-800/60 bg-primary-950/30 p-2.5">
                    <span className="text-xs text-stone-200 flex-1">
                      Code or technical syntax detected — 8-Dot Computer Braille preserves exact punctuation and indentation.
                    </span>
                    <button
                      type="button"
                      data-testid="tactile-recommend-comp8"
                      onClick={() => {
                        setTranslatorMode("g2");
                        setLanguage("en-comp8");
                        announce(
                          "Switched to 8-Dot Computer Braille for exact code punctuation and indentation",
                          "polite"
                        );
                      }}
                      className="min-h-touch rounded-lg border border-primary-500/60 bg-primary-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                    >
                      Switch to 8-Dot Computer Braille (Code)
                    </button>
                  </div>
                )}

              {handoffDoc?.blocks.some((b) => b.type === "math") &&
                !(translatorMode === "g2" && language === "nemeth") && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary-800/60 bg-primary-950/30 p-2.5">
                    <span className="text-xs text-stone-200 flex-1">
                      Mathematical expression detected — Nemeth Math preserves math notation.
                    </span>
                    <button
                      type="button"
                      data-testid="tactile-recommend-nemeth"
                      onClick={() => {
                        setTranslatorMode("g2");
                        setLanguage("nemeth");
                        announce("Switched to Nemeth Math braille table", "polite");
                      }}
                      className="min-h-touch rounded-lg border border-primary-500/60 bg-primary-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                    >
                      Switch to Nemeth Math Braille
                    </button>
                  </div>
                )}

              {translatorBusy && (
                <p className="text-sm text-primary-300 mt-2" role="status" aria-live="polite">
                  Translating with Liblouis…
                </p>
              )}
              {translatorError && (
                <div role="alert" className="mt-2">
                  <p className="text-sm text-red-300">
                    Liblouis failed ({translatorError}). Showing Grade 1 in the meantime.
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setTranslatorError(null);
                      setRetryToken((token) => token + 1);
                    }}
                    className="mt-2"
                    aria-label="Retry the Liblouis translation"
                  >
                    Retry Liblouis
                  </Button>
                </div>
              )}
            </section>

            <section aria-labelledby="frame-heading">
              <h2 id="frame-heading" className="text-lg font-semibold text-white mb-3">
                Frame Size
              </h2>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="Cells per frame">
                {GROUP_SIZES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setGroupSize(size)}
                    className={`px-3 py-2 ${
                      groupSize === size ? toggleActive : toggleInactive
                    }`}
                    aria-pressed={groupSize === size}
                  >
                    {size} cell{size > 1 ? "s" : ""}
                  </button>
                ))}
              </div>
            </section>

            <section aria-labelledby="device-heading">
              <h2 id="device-heading" className="text-lg font-semibold text-white mb-3">
                Device Protocol
              </h2>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Output format">
                <button
                  type="button"
                  onClick={() => setOutputFormat("compact")}
                  className={`px-3 py-2 ${
                    outputFormat === "compact" ? toggleActive : toggleInactive
                  }`}
                  aria-pressed={outputFormat === "compact"}
                >
                  Compact
                </button>
                <button
                  type="button"
                  onClick={() => setOutputFormat("json")}
                  className={`px-3 py-2 ${
                    outputFormat === "json" ? toggleActive : toggleInactive
                  }`}
                  aria-pressed={outputFormat === "json"}
                >
                  JSON
                </button>
              </div>

              <div className="mt-4 grid grid-cols-[1fr_auto] gap-3 items-center">
                <label htmlFor="hold-ms" className="text-stone-300">
                  Frame hold time
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="hold-ms"
                    type="number"
                    min={100}
                    max={5000}
                    step={50}
                    value={holdMs}
                    onChange={(event) => setHoldMs(Math.max(100, Math.min(5000, Number(event.target.value) || 900)))}
                    className="w-24 bg-surface-2 text-white border border-surface-border rounded-lg px-3 py-2"
                    aria-describedby="hold-ms-unit"
                  />
                  <span id="hold-ms-unit" className="text-stone-300" aria-label="milliseconds">
                    ms
                  </span>
                </div>
              </div>

              <label className="mt-3 flex items-center gap-3 min-h-touch">
                <input
                  type="checkbox"
                  checked={blankBetweenFrames}
                  onChange={(event) => setBlankBetweenFrames(event.target.checked)}
                  className="w-6 h-6"
                />
                <span className="text-stone-300">Blank pins between frames</span>
              </label>

              <div className="mt-4">
                <Button
                  variant="secondary"
                  onClick={sendHid}
                  disabled={!hidCap.available}
                  aria-label="Send to a connected HID braille display"
                  aria-describedby="hid-hint"
                  className="w-full"
                >
                  <IconBraille className="w-5 h-5 inline mr-1" /> Send to HID braille display
                </Button>
                <p id="hid-hint" className="text-xs text-stone-400 mt-2">
                  {hidCap.available
                    ? "WebHID requires Chrome/Edge over HTTPS. Pick a braille display when prompted."
                    : `${hidCap.reason} ${hidCap.suggestion}`}
                </p>
              </div>
            </section>

            {/* Local OS Companion Bridge Section */}
            <section
              aria-labelledby="bridge-heading"
              className="bg-surface-1 border border-surface-border rounded-xl p-4 space-y-3"
              data-testid="local-companion-bridge"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 id="bridge-heading" className="text-lg font-semibold text-white">
                  Local OS Bridge (BRLTTY / Companion)
                </h2>
                <span
                  className={`text-xs px-2.5 py-1 rounded-full font-medium ${bridgeBadgeClass}`}
                  role="status"
                  aria-live="polite"
                  data-testid="bridge-status-badge"
                >
                  {bridgeBadgeLabel}
                </span>
              </div>
              <p className="text-xs text-stone-400 m-0" data-testid="bridge-status-desc">
                {bridgeStatusDescription}
              </p>

              {bridgeState === "ready" && bridgeCaps ? (
                <div className="space-y-3" data-testid="bridge-device-info">
                  {bridgeCaps.mock ? (
                    <div
                      className="p-3 bg-amber-950/40 border border-amber-800/80 rounded-lg text-amber-200 text-xs"
                      role="status"
                      data-testid="mock-simulation-notice"
                    >
                      <strong className="block font-semibold">Simulation mode</strong>
                      <span>No physical braille display is receiving output.</span>
                    </div>
                  ) : bridgeCaps.brltty && bridgeCaps.cellCount === 0 ? (
                    <div
                      className="p-3 bg-amber-950/40 border border-amber-800/80 rounded-lg text-amber-200 text-xs"
                      role="status"
                      data-testid="brltty-no-display-notice"
                    >
                      <strong className="block font-semibold">BRLTTY detected</strong>
                      <span>No braille display connected.</span>
                    </div>
                  ) : bridgeCaps.brltty && !bridgeCaps.mock ? (
                    <div
                      className="p-3 bg-emerald-950/40 border border-emerald-800/80 rounded-lg text-emerald-200 text-xs"
                      role="status"
                      data-testid="physical-display-notice"
                    >
                      <strong className="block font-semibold">Physical braille display connected</strong>
                      <span>Output: BRLTTY &bull; Cells: {bridgeCaps.cellCount} &bull; Dots: {bridgeCaps.dotCount}</span>
                    </div>
                  ) : null}
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="bg-surface-2 p-2 rounded border border-surface-border">
                      <span className="text-stone-400 block">Output Device</span>
                      <span className="text-white font-semibold truncate block">
                        {bridgeCaps.deviceName}
                      </span>
                    </div>
                    <div className="bg-surface-2 p-2 rounded border border-surface-border">
                      <span className="text-stone-400 block">Cells</span>
                      <span className="text-white font-semibold block">
                        {bridgeCaps.cellCount} cells
                      </span>
                    </div>
                    <div className="bg-surface-2 p-2 rounded border border-surface-border">
                      <span className="text-stone-400 block">Dots</span>
                      <span className="text-white font-semibold block">
                        {bridgeCaps.dotCount} dots
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <Button
                      variant="primary"
                      onClick={handleSendBridgeText}
                      aria-label="Send current text to connected companion display"
                      data-testid="send-to-companion-btn"
                    >
                      Send to Display
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={handleClearBridge}
                      aria-label="Clear all pins on companion display"
                      data-testid="clear-companion-display-btn"
                    >
                      Clear Display
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={handleDisconnectCompanion}
                      aria-label="Disconnect local companion bridge"
                      data-testid="disconnect-companion-btn"
                    >
                      Disconnect
                    </Button>
                  </div>
                </div>
              ) : bridgeState === "pairing" ? (
                <div className="space-y-3 bg-surface-2 p-3 rounded-xl border border-amber-800/60" data-testid="bridge-pairing-panel">
                  <p className="text-xs text-amber-200 m-0">
                    Pairing Required: Enter the pairing token shown in your local companion terminal to authorize this browser session.
                  </p>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <label htmlFor="bridge-token-input" className="sr-only">
                      Companion Pairing Token
                    </label>
                    <input
                      id="bridge-token-input"
                      type="text"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Paste pairing token..."
                      className="flex-1 bg-surface-3 text-white text-xs border border-surface-border rounded-lg px-3 py-2 min-h-touch focus:ring-2 focus:ring-primary-400 focus:outline-none"
                      data-testid="bridge-token-input"
                    />
                    <Button
                      variant="primary"
                      onClick={handleConfirmPairing}
                      disabled={!tokenInput.trim()}
                      data-testid="confirm-pairing-btn"
                    >
                      Confirm Pairing
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={handleDisconnectCompanion}
                    >
                      Cancel
                    </Button>
                  </div>
                  {bridgeError && (
                    <p className="text-xs text-rose-400 m-0" role="alert">
                      {bridgeError}
                    </p>
                  )}
                </div>
              ) : bridgeState === "connecting" || bridgeState === "reconnecting" ? (
                <div className="flex items-center justify-between gap-3 text-xs text-stone-300">
                  <span>
                    {bridgeState === "connecting"
                      ? "Connecting to local companion on ws://127.0.0.1:8765..."
                      : `Connection lost. Retrying (attempt ${reconnectAttempts} of 3)...`}
                  </span>
                  <Button variant="ghost" onClick={handleDisconnectCompanion}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-stone-400 m-0">
                    Stream output directly to BRLTTY or a connected physical braille display via the local companion service (runs on 127.0.0.1:8765).
                  </p>
                  {bridgeError && (
                    <p className="text-xs text-rose-400 m-0" role="alert">
                      {bridgeError}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={handleConnectCompanion}
                      aria-label="Connect to isVision local OS companion daemon"
                      data-testid="connect-companion-btn"
                    >
                      Connect Companion
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Right column: Braille Preview, Dot Cells, Output */}
          <div className="space-y-6 mt-6 lg:mt-0">
            <section aria-labelledby="preview-heading">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <h2 id="preview-heading" className="text-lg font-semibold text-white">
                  Braille Preview
                </h2>
                <div className="flex items-center gap-2">
                  <ZoomControls value={zoom} onChange={setZoom} />
                  <Button variant="secondary" onClick={speakPreview} aria-keyshortcuts="V">
                    Speak (V)
                  </Button>
                </div>
              </div>

              <div
                className="bg-surface-1 border border-surface-border rounded-xl p-4"
                aria-label={`${cells.length} braille cells generated`}
              >
                <ScaledPreview zoom={zoom}>
                  <p className="text-4xl leading-relaxed break-words" lang="zxx">
                    {braillePreview || "No cells"}
                  </p>
                </ScaledPreview>
              </div>

              <div className="grid grid-cols-2 gap-3 mt-3 text-sm">
                <div className="bg-surface-2 border border-surface-border rounded-lg p-3">
                  <span className="text-stone-400 block">Cells</span>
                  <span className="text-white text-xl font-bold">{cells.length}</span>
                </div>
                <div className="bg-surface-2 border border-surface-border rounded-lg p-3">
                  <span className="text-stone-400 block">Frames</span>
                  <span className="text-white text-xl font-bold">{frames.length}</span>
                </div>
              </div>
            </section>

            <section aria-labelledby="cells-heading">
              <h2 id="cells-heading" className="text-lg font-semibold text-white mb-3">
                Dot Cells
              </h2>
              <div className="grid grid-cols-4 gap-2">
                {cells.slice(0, 32).map((cell, index) => (
                  <BrailleDotCell key={`${index}-${cell.source}-${cell.role}`} cell={cell} index={index} />
                ))}
              </div>
              {cells.length > 32 && (
                <p className="text-stone-400 text-sm mt-2">{cells.length - 32} more cells in JSON output.</p>
              )}
            </section>

            <section aria-labelledby="output-heading">
              <div className="flex items-center justify-between mb-3">
                <h2 id="output-heading" className="text-lg font-semibold text-white">
                  Output
                </h2>
                <span className="text-sm text-stone-400">
                  {outputFormat === "json" ? "JSON Lines" : "Firmware text"}
                </span>
              </div>
              <textarea
                readOnly
                value={activeOutput}
                className={`${textareaClass} min-h-48 font-mono text-xs`}
                aria-label="Generated tactile frame output"
              />
              {outputFormat === "compact" && (
                <div className="mt-2">
                  <Button
                    variant="ghost"
                    onClick={() => navigate("/hardware-emulator")}
                    aria-label="Open the hardware emulator to preview this output without a device"
                  >
                    Open hardware emulator
                  </Button>
                </div>
              )}
            </section>

            <section aria-labelledby="history-heading">
              <h2 id="history-heading" className="text-lg font-semibold text-white mb-3">
                Export History
              </h2>
              {exportHistory.length === 0 ? (
                <p className="text-sm text-stone-400" role="status" aria-live="polite">
                  No exports yet this session. Copy, save, or send frames and they will be
                  listed here — Replay loads that text back into the editor.
                </p>
              ) : (
                <ul className="space-y-2" data-testid="export-history">
                  {exportHistory.map((entry, index) => (
                    <li
                      key={`${entry.at}-${index}`}
                      className="bg-surface-2 border border-surface-border rounded-lg p-3 flex items-center justify-between gap-3"
                    >
                      <span className="text-sm min-w-0">
                        <span className="font-semibold text-white capitalize">{entry.action}</span>{" "}
                        <span className="text-stone-400">
                          · {entry.format} · {entry.cellCount} cells · {formatExportTime(entry.at)}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        onClick={() => replayExport(entry)}
                        aria-label={`Replay ${entry.action} from ${formatExportTime(entry.at)}: load its ${entry.cellCount}-cell text back into the editor`}
                      >
                        Replay
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>

      <div className="fixed bottom-above-nav left-0 right-0 bg-surface-0/95 backdrop-blur border-t border-surface-border px-4 py-3">
        <div className="max-w-3xl mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Button variant="secondary" onClick={copyFrames} aria-keyshortcuts="C">
            Copy (C)
          </Button>
          <Button variant="secondary" onClick={saveFrames} aria-keyshortcuts="S">
            <IconUpload className="w-5 h-5 inline mr-1" /> Save (S)
          </Button>
          <Button
            variant="secondary"
            onClick={exportBrf}
            data-testid="tactile-export-brf"
            aria-label="Export standard BRF braille file"
          >
            Export .brf
          </Button>
          <Button
            onClick={sendSerial}
            disabled={!serialCap.available}
            aria-keyshortcuts="N"
            aria-describedby="serial-hint"
          >
            <IconBraille className="w-5 h-5 inline mr-1" /> Send (N)
          </Button>
        </div>
        <p
          id="serial-hint"
          className="max-w-3xl mx-auto text-center text-xs text-stone-400 mt-2 pr-20 sm:pr-24 lg:pr-0"
        >
          {serialCap.available
            ? "Keyboard: C copy, S save, N send, V speak preview. F6 anywhere for voice."
            : `${serialCap.reason} ${serialCap.suggestion}`}
        </p>
      </div>
    </PageShell>
  );
}

function BrailleDotCell({
  cell,
  index,
}: {
  cell: TactileFrame["cells"][number];
  index: number;
}) {
  return (
    <div
      className="bg-surface-2 border border-surface-border rounded-lg p-2"
      aria-label={`Cell ${index + 1}, source ${cell.source || "blank"}, dots ${
        cell.dots.length ? cell.dots.join(", ") : "none"
      }`}
    >
      <div className="grid grid-cols-2 gap-1 w-10 mx-auto">
        {[1, 4, 2, 5, 3, 6, 7, 8].map((dot) => (
          <span
            key={dot}
            className={`w-4 h-4 rounded-full border ${
              cell.dots.includes(dot)
                ? "bg-primary-300 border-primary-200"
                : "bg-surface-3 border-surface-border"
            }`}
            aria-hidden="true"
          />
        ))}
      </div>
      <p className="text-center text-xs text-stone-400 mt-2 truncate">
        {cell.source === " " ? "space" : cell.source}
      </p>
    </div>
  );
}
