/**
 * ReaderPage — Structured Accessible Reader for Web & Technical Documents.
 *
 * Implements Phase 5 of the isVision Production Engineering Master Instructions:
 * - Semantic block-based rendering (AccessibleBlockRenderer) preserving technical
 *   semantics across headings, code blocks, terminal outputs, tables, and math.
 * - Hierarchical navigation (headings, code lines with indentation, table cells/rows).
 * - Verbosity (concise, standard, detailed) and Code Speech (natural, detailed) controls.
 * - Structured handoffs to Tactile Lab (current block, whole document, or selection)
 *   preserving indentation and recommending Grade 1 Computer Braille.
 */

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useReader } from "./useReader";
import {
  estimateReadingMinutes,
} from "./readingHelpers";
import { Button } from "@/components/Button";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { Skeleton } from "@/components/Skeleton";
import { PageShell } from "@/components/PageShell";
import {
  IconBraille,
  IconPlay,
  IconPause,
  IconSettings,
  IconSkipForward,
  IconSkipBack,
} from "@/components/Icons";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { useSettingsStore } from "@/core/store/settingsStore";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { pushTactileHandoff } from "@/modules/tactile-output/inputAdapters";
import {
  changeReaderSpeed,
  MODULE_VOICE_ACTION_EVENT,
  takePendingVoiceAction,
  type VoiceAction,
} from "@/modules/voice-nav/voiceActions";

import type { AccessibleDocument, ReaderVerbosity, CodeSpeechMode } from "@/core/document/AccessibleDocument";
import { createAccessibleDocument } from "@/core/document/AccessibleDocument";
import {
  extractHighStakesFromDocument,
  prependKeyHighlightsToDocument,
  stripKeyHighlightsFromDocument,
} from "@/core/document/structuredExtractors";
import { HighStakesSummaryPanel } from "@/components/HighStakesSummaryPanel";
import { KIOSK_WIPE_EVENT } from "@/core/privacy/kioskSession";
import { mathNodeToSpeech } from "@/core/document/mathAst";
import { AccessibleBlockRenderer } from "./AccessibleBlockRenderer";
import { bridgeClient } from "@/core/bridge/bridgeClient";
import { useBridgeStore } from "@/core/bridge/bridgeStore";
import {
  FILE_INPUT_ACCEPT,
  getFileExtension,
  parseFileBuffer,
  stripFileExtension,
} from "@/core/document/fileImporter";
import {
  CURRENT_PARSER_VERSION,
  addLibraryBookmark,
  computeContentHash,
  createLibraryDocumentId,
  deleteLibraryDocument,
  isTextRawSourceExtension,
  listLibraryDocuments,
  normalizeFileExtension,
  removeLibraryBookmark,
  reparseLibraryDocument,
  saveLibraryDocument,
  updateLibraryPosition,
  upgradeLibraryDocumentIfStale,
  upsertImportedLibraryDocument,
  type SavedLibraryDocument,
} from "./readerLibrary";

interface PreloadState {
  preload?: { title: string; text: string; source: string; document?: AccessibleDocument };
  resume?: { url: string; chunkIndex: number };
}

function isInteractiveShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return Boolean(
    target.closest(
      'input, textarea, select, button, a, summary, [role="button"], [role="link"], [role="radio"], [role="checkbox"], [role="tab"], [role="menuitem"]'
    )
  );
}

export default function ReaderPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [urlInput, setUrlInput] = useState("");
  const articleRef = useRef<HTMLElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedText, setSelectedText] = useState("");
  const [libraryDocs, setLibraryDocs] = useState<SavedLibraryDocument[]>([]);
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [pendingScannedPdf, setPendingScannedPdf] = useState<{
    bytes: Uint8Array;
    title: string;
    fileName: string;
    pageCount: number;
  } | null>(null);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrProgressText, setOcrProgressText] = useState("");
  const [ocrProgress, setOcrProgress] = useState<{ page: number; total: number } | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const transportBarRef = useRef<HTMLDivElement | null>(null);
  const prevDocCreatedAtRef = useRef<number | null>(null);
  const prevBlockIndexRef = useRef<number>(0);
  const prevIsReadingRef = useRef<boolean>(false);
  const announce = useAnnounce();

  const fontSize = useSettingsStore((s) => s.fontSize);
  const speechRate = useSettingsStore((s) => s.speechRate);
  const setSpeechRate = useSettingsStore((s) => s.setSpeechRate);
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const speechRateRef = useRef(speechRate);
  speechRateRef.current = speechRate;
  const [clinicalSummaryOpen, setClinicalSummaryOpen] = useState(false);
  const [highStakesDismissed, setHighStakesDismissed] = useState(false);

  const {
    url,
    title,
    document: doc,
    headings,
    chunks,
    currentChunk: _currentChunk,
    currentBlockIndex,
    currentLineIndex,
    currentRowIndex,
    currentColIndex,
    activeUnit,
    verbosity,
    codeSpeechMode,
    isReading,
    isPaused,
    screenReaderSpeechBlocked,
    isLoading,
    error,
    sentenceMode,
    currentSentenceIndex: _currentSentenceIndex,
    currentSentences: _currentSentences,
    mathPath,
    activeMathNode,
    mathBreadcrumb,
    canMathZoomIn,
    canMathStepOut,
    hasMathPrevSibling,
    hasMathNextSibling,
    loadUrl,
    loadContent,
    loadDocument,
    clearDocument,
    play,
    playWithBuiltInVoice,
    pause,
    togglePlayPause,
    nextBlock,
    prevBlock,
    nextHeading,
    prevHeading,
    nextLine,
    prevLine,
    nextCell,
    prevCell,
    nextRow,
    prevRow,
    mathZoomIn,
    mathStepOut,
    mathNextSibling,
    mathPrevSibling,
    repeatCurrent,
    selectBlock,
    restart: _restart,
    jumpToHeading,
    nextSentence,
    prevSentence,
    toggleSentenceMode,
    setVerbosity,
    setCodeSpeechMode,
  } = useReader();

  const setLastSession = useSettingsStore((s) => s.setLastSession);

  const [headingFilter, setHeadingFilter] = useState("");
  const filteredHeadings = useMemo(() => {
    const needle = headingFilter.trim().toLowerCase();
    if (!needle) return headings.map((h, index) => ({ ...h, index }));
    return headings
      .map((h, index) => ({ ...h, index }))
      .filter((h) => h.text.toLowerCase().includes(needle));
  }, [headings, headingFilter]);

  const readingMinutes = useMemo(
    () => estimateReadingMinutes(chunks.join(" "), speechRate),
    [chunks, speechRate]
  );
  const readingTimeLabel =
    readingMinutes > 0 && readingMinutes < 1
      ? "less than 1 min"
      : `${Math.max(1, Math.round(readingMinutes))} min`;

  // Mirror the loaded URL + position into the persisted resume slot (suppressed in Kiosk Mode)
  useEffect(() => {
    if (!url || kioskMode) return;
    setLastSession({
      route: "/reader",
      payload: { url, title, chunkIndex: currentBlockIndex, total: doc?.blocks.length ?? chunks.length },
      updatedAt: Date.now(),
    });
  }, [url, title, currentBlockIndex, doc?.blocks.length, chunks.length, setLastSession, kioskMode]);

  // Wipe in-memory Reader state immediately on Clinic Kiosk session end
  useEffect(() => {
    function handleKioskWipe() {
      clearDocument();
      setLibraryDocs([]);
      setActiveLibraryId(null);
      setUrlInput("");
      setSelectedText("");
      setPendingScannedPdf(null);
      setImportError(null);
      setOcrProgressText("");
      setOcrProgress(null);
      setClinicalSummaryOpen(false);
      setHighStakesDismissed(false);
    }
    window.addEventListener(KIOSK_WIPE_EVENT, handleKioskWipe);
    return () => window.removeEventListener(KIOSK_WIPE_EVENT, handleKioskWipe);
  }, [clearDocument]);

  // Pick up text handed off from another module (AI Vision, HomePage resume, etc.)
  useEffect(() => {
    const state = location.state as PreloadState | null;
    if (state?.preload) {
      const p = state.preload;
      if (p.document) {
        loadDocument(p.document, "");
      } else if (p.text) {
        loadContent(p.title || `From ${p.source}`, p.text);
      }
      announce(`Loaded text from ${p.source}`);
      speechEngine.interrupt(`Loaded text from ${p.source}. Tap play to read it aloud.`);
      navigate(location.pathname, { replace: true });
    } else if (state?.resume?.url) {
      const { url: resumeUrl, chunkIndex } = state.resume;
      try {
        sessionStorage.setItem(
          "isvisible.reader.pos:" + resumeUrl,
          JSON.stringify({ blockIndex: chunkIndex })
        );
      } catch {
        // ignore
      }
      setUrlInput(resumeUrl);
      loadUrl(resumeUrl);
      navigate(location.pathname, { replace: true });
    }
  }, []);

  // Keyboard navigation shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Alt+ArrowLeft/Right = sentence navigation
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.code === "ArrowRight") {
          e.preventDefault();
          nextSentence();
        } else if (e.code === "ArrowLeft") {
          e.preventDefault();
          prevSentence();
        }
        return;
      }

      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (isInteractiveShortcutTarget(e.target)) return;

      switch (e.code) {
        case "Space":
          e.preventDefault();
          togglePlayPause();
          break;
        case "ArrowRight":
        case "BracketRight":
          e.preventDefault();
          if (activeUnit === "math" && mathPath.length > 0 && e.code === "ArrowRight") {
            mathNextSibling();
          } else {
            nextBlock();
          }
          break;
        case "ArrowLeft":
        case "BracketLeft":
          e.preventDefault();
          if (activeUnit === "math" && mathPath.length > 0 && e.code === "ArrowLeft") {
            mathPrevSibling();
          } else {
            prevBlock();
          }
          break;
        case "Enter":
          if (activeUnit === "math" && canMathZoomIn) {
            e.preventDefault();
            mathZoomIn();
          }
          break;
        case "Backspace":
          if (activeUnit === "math" && mathPath.length > 0) {
            e.preventDefault();
            mathStepOut();
          }
          break;
        case "KeyH":
          e.preventDefault();
          if (e.shiftKey) {
            prevHeading();
          } else {
            nextHeading();
          }
          break;
        case "KeyL":
          if (activeUnit === "code-line") {
            e.preventDefault();
            if (e.shiftKey) {
              prevLine();
            } else {
              nextLine();
            }
          }
          break;
        case "KeyC":
          if (activeUnit === "table-cell" || activeUnit === "table-row") {
            e.preventDefault();
            if (e.shiftKey) {
              prevCell();
            } else {
              nextCell();
            }
          }
          break;
        case "KeyR":
          e.preventDefault();
          repeatCurrent();
          break;
        case "ArrowUp": {
          e.preventDefault();
          const newUp = Math.min(3, speechRateRef.current + 0.2);
          setSpeechRate(newUp);
          speechEngine.setRate(newUp);
          announce(`Speed ${newUp.toFixed(1)}x`);
          break;
        }
        case "ArrowDown": {
          e.preventDefault();
          const newDown = Math.max(0.5, speechRateRef.current - 0.2);
          setSpeechRate(newDown);
          speechEngine.setRate(newDown);
          announce(`Speed ${newDown.toFixed(1)}x`);
          break;
        }
        case "KeyT": {
          e.preventDefault();
          const faster = Math.min(3, speechRateRef.current + 0.2);
          setSpeechRate(faster);
          speechEngine.setRate(faster);
          announce(`Speed ${faster.toFixed(1)}x`);
          break;
        }
        case "KeyS": {
          e.preventDefault();
          const slower = Math.max(0.5, speechRateRef.current - 0.2);
          setSpeechRate(slower);
          speechEngine.setRate(slower);
          announce(`Speed ${slower.toFixed(1)}x`);
          break;
        }
        case "Escape":
          e.preventDefault();
          if (activeUnit === "math" && mathPath.length > 0) {
            mathStepOut();
          } else {
            announce("Going home");
            navigate("/");
          }
          break;
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    announce,
    togglePlayPause,
    nextBlock,
    prevBlock,
    nextHeading,
    prevHeading,
    nextLine,
    prevLine,
    nextCell,
    prevCell,
    mathZoomIn,
    mathStepOut,
    mathNextSibling,
    mathPrevSibling,
    canMathZoomIn,
    mathPath.length,
    repeatCurrent,
    activeUnit,
    setSpeechRate,
    nextSentence,
    prevSentence,
    navigate,
  ]);

  // Voice actions
  useEffect(() => {
    function runReaderVoiceAction(action: VoiceAction | undefined) {
      switch (action) {
        case "reader_play":
          play();
          break;
        case "reader_pause":
          pause();
          break;
        case "reader_next":
          nextBlock();
          break;
        case "reader_previous":
          prevBlock();
          break;
        case "speed_up": {
          const next = changeReaderSpeed(0.2);
          announce(`Speed ${next.toFixed(1)}x`);
          speechEngine.interrupt(`Speed ${next.toFixed(1)}x`);
          break;
        }
        case "slow_down": {
          const next = changeReaderSpeed(-0.2);
          announce(`Speed ${next.toFixed(1)}x`);
          speechEngine.interrupt(`Speed ${next.toFixed(1)}x`);
          break;
        }
      }
    }

    function handleVoiceAction(event: Event) {
      runReaderVoiceAction((event as CustomEvent<{ action: VoiceAction }>).detail?.action);
    }

    window.addEventListener(MODULE_VOICE_ACTION_EVENT, handleVoiceAction);
    const pending = takePendingVoiceAction(location.pathname);
    if (pending) runReaderVoiceAction(pending);
    return () => window.removeEventListener(MODULE_VOICE_ACTION_EVENT, handleVoiceAction);
  }, [announce, location.pathname, nextBlock, pause, play, prevBlock]);

  // Track selection
  useEffect(() => {
    function readSelection() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelectedText("");
        return;
      }
      const text = sel.toString().trim();
      if (!text) {
        setSelectedText("");
        return;
      }
      const article = articleRef.current;
      if (!article) {
        setSelectedText("");
        return;
      }
      for (let i = 0; i < sel.rangeCount; i++) {
        if (sel.getRangeAt(i).intersectsNode(article)) {
          setSelectedText(text);
          return;
        }
      }
      setSelectedText("");
    }
    document.addEventListener("selectionchange", readSelection);
    return () => document.removeEventListener("selectionchange", readSelection);
  }, [doc]);

  const sendSelectionToTactile = useCallback(() => {
    if (!selectedText) {
      announce("No text selected. Select a passage in the article first.");
      speechEngine.interrupt("No text selected. Select a passage in the article first.");
      return;
    }
    pushTactileHandoff(selectedText, "Reader selection");
    speechEngine.interrupt("Sending selected text to Tactile Lab.");
    navigate("/tactile-output");
  }, [announce, navigate, selectedText]);

  const sendCurrentBlockToTactile = useCallback(() => {
    const currentBlock = doc?.blocks[currentBlockIndex];
    if (currentBlock) {
      const blockDoc = createAccessibleDocument(
        { title: `${title} (Section)`, sourceType: "reader" },
        [currentBlock]
      );
      pushTactileHandoff(blockDoc, "Reader (block)");
      if (useBridgeStore.getState().state === "ready") {
        const recMode =
          currentBlock.type === "code" ||
          currentBlock.type === "terminal_output" ||
          currentBlock.type === "math"
            ? "g1"
            : "g2";
        bridgeClient.sendBlock({
          id: currentBlock.id,
          type: currentBlock.type,
          text: currentBlock.text,
          sourceType: "reader",
          recommendedBrailleMode: recMode,
          tactileText: currentBlock.text,
        });
        speechEngine.interrupt("Streaming section to connected braille display and navigating to Tactile Lab.");
      } else {
        speechEngine.interrupt("Sending current section to Tactile Lab.");
      }
      navigate("/tactile-output");
    } else if (doc) {
      pushTactileHandoff(doc, "Reader");
      speechEngine.interrupt("Sending document to Tactile Lab.");
      navigate("/tactile-output");
    }
  }, [doc, currentBlockIndex, title, navigate]);

  const sendDocumentToTactile = useCallback(() => {
    if (doc) {
      pushTactileHandoff(doc, "Reader");
      speechEngine.interrupt("Sending entire document to Tactile Lab.");
      navigate("/tactile-output");
    }
  }, [doc, navigate]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (urlInput.trim()) {
      let u = urlInput.trim();
      if (!u.startsWith("http")) u = `https://${u}`;
      setActiveLibraryId(null);
      setImportError(null);
      loadUrl(u);
    }
  };

  const refreshLibrary = useCallback(async () => {
    try {
      const items = await listLibraryDocuments();
      setLibraryDocs(items);
    } catch {
      // Ignore storage read failure
    }
  }, []);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  // Persist reading position into IndexedDB whenever the active library document advances
  useEffect(() => {
    if (!activeLibraryId || !doc) return;
    let cancelled = false;
    void updateLibraryPosition(activeLibraryId, {
      blockIndex: currentBlockIndex,
      sentenceIndex: _currentSentenceIndex,
      lineIndex: currentLineIndex,
      rowIndex: currentRowIndex,
      colIndex: currentColIndex,
    }).then((updated) => {
      if (!cancelled && updated) {
        setLibraryDocs((prev) =>
          prev
            .map((item) => (item.id === updated.id ? updated : item))
            .sort((a, b) => b.updatedAt - a.updatedAt)
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeLibraryId,
    doc,
    currentBlockIndex,
    _currentSentenceIndex,
    currentLineIndex,
    currentRowIndex,
    currentColIndex,
  ]);

  const handleImportFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      setIsImporting(true);
      setImportError(null);
      setPendingScannedPdf(null);
      setOcrProgressText("");
      setOcrProgress(null);
      try {
        const ext = getFileExtension(file.name);
        const resolvedExt = normalizeFileExtension(file.name, ext) ?? ext;
        const buf = await file.arrayBuffer();
        const pdfBytes: Uint8Array | null = ext === "pdf" ? new Uint8Array(buf) : null;
        const contentHash = computeContentHash(new Uint8Array(buf));
        const rawSourceText =
          isTextRawSourceExtension(resolvedExt) && buf.byteLength <= 250_000
            ? new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(buf))
            : undefined;
        let importedDoc: AccessibleDocument = await parseFileBuffer(file.name, buf);

        const extraction = extractHighStakesFromDocument(importedDoc);
        if (extraction.kind !== "none") {
          importedDoc = prependKeyHighlightsToDocument(importedDoc, extraction);
        }

        const now = Date.now();
        const docTitle = importedDoc.metadata.title || stripFileExtension(file.name) || file.name;
        const { entry, deduplicated } = await upsertImportedLibraryDocument({
          title: docTitle,
          fileName: file.name,
          fileExtension: resolvedExt,
          contentHash,
          rawSourceText,
          document: importedDoc,
          now,
        });
        setActiveLibraryId(entry.id);
        loadDocument(entry.document, "", entry.position);
        await refreshLibrary();

        if (importedDoc.metadata.pdfStructure === "scanned" && pdfBytes) {
          setPendingScannedPdf({
            bytes: pdfBytes,
            title: docTitle,
            fileName: file.name,
            pageCount: importedDoc.metadata.pageCount ?? 1,
          });
          announce(
            `Scanned PDF detected for ${entry.title}. Run Offline OCR on-device to extract text.`,
            "polite"
          );
        } else if (importedDoc.metadata.pdfStructure === "untagged") {
          announce(
            `Imported untagged PDF ${entry.title} with ${importedDoc.blocks.length} sections. Layout and headings may be approximate.`,
            "polite"
          );
        } else if (deduplicated) {
          announce(
            `Updated existing library entry for ${entry.title} with ${importedDoc.blocks.length} structured sections.`,
            "polite"
          );
        } else {
          const pluginPart = importedDoc.metadata.parserPluginName
            ? ` Structured with ${importedDoc.metadata.parserPluginName}.`
            : "";
          announce(
            `Imported ${entry.title} with ${importedDoc.blocks.length} structured sections.${pluginPart}`,
            "polite"
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Could not import this file. Please try a supported document format.";
        setImportError(msg);
        announce(msg, "assertive");
      } finally {
        setIsImporting(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    },
    [announce, loadDocument, refreshLibrary]
  );

  const handleRunPdfOcr = useCallback(async () => {
    if (!pendingScannedPdf || ocrRunning) return;
    const abort = new AbortController();
    ocrAbortRef.current = abort;
    setOcrRunning(true);
    setImportError(null);
    setOcrProgress({ page: 0, total: pendingScannedPdf.pageCount });
    setOcrProgressText("Starting on-device Offline OCR...");
    announce("Starting on-device Offline OCR.", "polite");

    try {
      const { runOfflineOcrOnPdf } = await import("@/core/document/pdfImporter");
      let ocrDoc = await runOfflineOcrOnPdf(pendingScannedPdf.bytes, {
        title: pendingScannedPdf.title,
        signal: abort.signal,
        onProgress: (page, total) => {
          setOcrProgress({ page, total });
          const msg = `Running Offline OCR: page ${page} of ${total}...`;
          setOcrProgressText(msg);
          announce(msg, "polite");
        },
      });

      const extraction = extractHighStakesFromDocument(ocrDoc);
      if (extraction.kind !== "none") {
        ocrDoc = prependKeyHighlightsToDocument(ocrDoc, extraction);
      }

      const now = Date.now();
      const entry: SavedLibraryDocument = {
        id: activeLibraryId ?? createLibraryDocumentId("pdf-ocr"),
        title: ocrDoc.metadata.title || pendingScannedPdf.title,
        sourceType: "file",
        fileName: pendingScannedPdf.fileName,
        fileExtension: "pdf",
        contentHash: computeContentHash(pendingScannedPdf.bytes),
        parserVersion: CURRENT_PARSER_VERSION,
        document: ocrDoc,
        position: { blockIndex: 0, sentenceIndex: 0, updatedAt: now },
        bookmarks: [],
        createdAt: now,
        lastOpenedAt: now,
        updatedAt: now,
      };
      await saveLibraryDocument(entry);
      setActiveLibraryId(entry.id);
      loadDocument(ocrDoc, "");
      await refreshLibrary();
      setPendingScannedPdf(null);
      setOcrProgressText("");
      announce(
        `Offline OCR complete for ${entry.title}. ${ocrDoc.blocks.length} sections ready.`,
        "polite"
      );
    } catch (err) {
      if (abort.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
        setOcrProgressText("Offline OCR cancelled.");
        announce("Offline OCR cancelled.", "polite");
      } else {
        const msg =
          err instanceof Error ? err.message : "Offline OCR failed on this PDF.";
        setImportError(msg);
        announce(msg, "assertive");
      }
    } finally {
      setOcrRunning(false);
      setOcrProgress(null);
      if (ocrAbortRef.current === abort) {
        ocrAbortRef.current = null;
      }
    }
  }, [activeLibraryId, announce, loadDocument, ocrRunning, pendingScannedPdf, refreshLibrary]);

  const handleCancelPdfOcr = useCallback(() => {
    ocrAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    return () => {
      ocrAbortRef.current?.abort();
    };
  }, []);

  const handleOpenLibraryDocument = useCallback(
    async (entry: SavedLibraryDocument) => {
      setImportError(null);
      const { entry: activeEntry, upgraded } = await upgradeLibraryDocumentIfStale(entry);
      setActiveLibraryId(activeEntry.id);
      loadDocument(activeEntry.document, activeEntry.sourceUrl ?? "", activeEntry.position);
      await refreshLibrary();
      const posMsg =
        activeEntry.position.blockIndex > 0
          ? ` Resumed at section ${activeEntry.position.blockIndex + 1} of ${activeEntry.document.blocks.length}.`
          : "";
      const upgradeMsg = upgraded ? " Re-parsed with latest rules." : "";
      announce(`Opened ${activeEntry.title} from library.${upgradeMsg}${posMsg}`, "polite");
    },
    [announce, loadDocument, refreshLibrary]
  );

  const handleReparseLibraryDocument = useCallback(
    async (entry: SavedLibraryDocument) => {
      setImportError(null);
      const reparsed = reparseLibraryDocument(entry);
      const saved = await saveLibraryDocument(reparsed);
      await refreshLibrary();
      if (activeLibraryId === saved.id) {
        loadDocument(saved.document, saved.sourceUrl ?? "", saved.position);
      }
      announce(`Re-parsed ${saved.title}.`, "polite");
    },
    [activeLibraryId, announce, loadDocument, refreshLibrary]
  );

  const handleDeleteLibraryDocument = useCallback(
    async (entry: SavedLibraryDocument) => {
      await deleteLibraryDocument(entry.id);
      if (activeLibraryId === entry.id) {
        setActiveLibraryId(null);
      }
      await refreshLibrary();
      announce(`Deleted ${entry.title} from library.`, "polite");
    },
    [activeLibraryId, announce, refreshLibrary]
  );

  const handleAddBookmark = useCallback(async () => {
    if (!doc) return;
    let targetId = activeLibraryId;
    if (!targetId) {
      const now = Date.now();
      const created: SavedLibraryDocument = {
        id: createLibraryDocumentId("doc"),
        title: title || doc.metadata.title || "Saved Document",
        sourceType: doc.metadata.sourceType,
        sourceUrl: url || undefined,
        document: doc,
        position: {
          blockIndex: currentBlockIndex,
          sentenceIndex: _currentSentenceIndex,
          lineIndex: currentLineIndex,
          rowIndex: currentRowIndex,
          colIndex: currentColIndex,
          updatedAt: now,
        },
        bookmarks: [],
        createdAt: now,
        updatedAt: now,
      };
      await saveLibraryDocument(created);
      targetId = created.id;
      setActiveLibraryId(targetId);
    }

    const activeBlock = doc.blocks[currentBlockIndex];
    const snippet = (activeBlock?.text ?? `Section ${currentBlockIndex + 1}`).slice(0, 48);
    await addLibraryBookmark(targetId, {
      blockIndex: currentBlockIndex,
      sentenceIndex: _currentSentenceIndex,
      label: `Section ${currentBlockIndex + 1}: ${snippet}`,
    });
    await refreshLibrary();
    announce(`Bookmarked section ${currentBlockIndex + 1}.`, "polite");
  }, [
    activeLibraryId,
    announce,
    currentBlockIndex,
    currentColIndex,
    currentLineIndex,
    currentRowIndex,
    _currentSentenceIndex,
    doc,
    refreshLibrary,
    title,
    url,
  ]);

  const handleRemoveBookmark = useCallback(
    async (bookmarkId: string) => {
      if (!activeLibraryId) return;
      await removeLibraryBookmark(activeLibraryId, bookmarkId);
      await refreshLibrary();
      announce("Bookmark removed.", "polite");
    },
    [activeLibraryId, announce, refreshLibrary]
  );

  const activeLibraryDoc = useMemo(
    () => libraryDocs.find((d) => d.id === activeLibraryId) ?? null,
    [libraryDocs, activeLibraryId]
  );

  const highStakesExtraction = useMemo(
    () => (doc ? extractHighStakesFromDocument(doc) : null),
    [doc]
  );
  const highlightsPinned = Boolean(
    doc?.blocks.some((b) => b.metadata?.highStakesHighlights === true)
  );

  useEffect(() => {
    setHighStakesDismissed(false);
    setClinicalSummaryOpen(
      Boolean(highStakesExtraction && highStakesExtraction.kind !== "none")
    );
  }, [doc?.metadata.createdAt, highStakesExtraction?.kind]);

  // Keep active block centered & unobscured above the stacked bottom chrome when playback starts or advances
  useEffect(() => {
    const docId = doc?.metadata.createdAt ?? null;
    const isSameDoc = docId !== null && docId === prevDocCreatedAtRef.current;
    const startedReading = isReading && !prevIsReadingRef.current;
    const blockAdvanced = isSameDoc && currentBlockIndex !== prevBlockIndexRef.current;

    prevDocCreatedAtRef.current = docId;
    prevBlockIndexRef.current = currentBlockIndex;
    prevIsReadingRef.current = isReading;

    if (!doc || (!startedReading && !blockAdvanced)) return;
    const activeBlock = doc.blocks[currentBlockIndex];
    if (!activeBlock?.id) return;

    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(activeBlock.id);
      if (!el) return;
      const reducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({
        block: "center",
        behavior: reducedMotion ? "auto" : "smooth",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [doc, currentBlockIndex, isReading]);

  // Measure Reader transport bar height & keep VoiceFab lifted cleanly above it
  const hasTransportBar = chunks.length > 0;
  useEffect(() => {
    if (!hasTransportBar) {
      document.documentElement.classList.remove("reader-transport-active");
      return;
    }

    document.documentElement.classList.add("reader-transport-active");
    const el = transportBarRef.current;
    if (!el) {
      return () => {
        document.documentElement.classList.remove("reader-transport-active");
      };
    }

    const updateHeight = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0) {
        document.documentElement.style.setProperty(
          "--reader-transport-height",
          `${height}px`
        );
      }
    };
    updateHeight();

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateHeight())
        : null;
    observer?.observe(el);

    return () => {
      observer?.disconnect();
      document.documentElement.classList.remove("reader-transport-active");
    };
  }, [hasTransportBar]);

  const handleTogglePinHighlights = useCallback(() => {
    if (!doc || !highStakesExtraction || highStakesExtraction.kind === "none") return;
    if (highlightsPinned) {
      const stripped = stripKeyHighlightsFromDocument(doc);
      loadDocument(stripped, url);
      announce("Removed Key Highlights from top of document.", "polite");
    } else {
      const pinned = prependKeyHighlightsToDocument(doc, highStakesExtraction);
      loadDocument(pinned, url);
      announce("Pinned Key Highlights to top of document.", "polite");
    }
  }, [announce, doc, highStakesExtraction, highlightsPinned, loadDocument, url]);

  const retryLastLoad = useCallback(() => {
    const raw = url || urlInput.trim();
    if (!raw) {
      announce("Enter a URL first, then try again.");
      return;
    }
    const target = raw.startsWith("http") ? raw : `https://${raw}`;
    announce("Trying again");
    loadUrl(target);
  }, [announce, loadUrl, url, urlInput]);

  const currentFocusedBlock = doc?.blocks[currentBlockIndex];
  const isCodeActive = currentFocusedBlock?.type === "code" || currentFocusedBlock?.type === "terminal_output";
  const isTableActive = currentFocusedBlock?.type === "table";
  const isMathActive = currentFocusedBlock?.type === "math";
  const activeMathSubSpeech = useMemo(
    () => (activeMathNode ? mathNodeToSpeech(activeMathNode) : ""),
    [activeMathNode]
  );

  return (
    <PageShell title="Reader" accent="amber">
      {/* Compact Source Bar (URL + Local File Drag & Drop / Import) */}
      <section
        aria-label="Document source"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          const dropped = e.dataTransfer?.files?.[0];
          void handleImportFile(dropped);
        }}
        className={`px-4 sm:px-6 py-3 border-b border-surface-border transition-colors ${
          isDragOver ? "bg-surface-2 border-amber-400/60" : "bg-surface-1"
        }`}
      >
        <div className="max-w-3xl mx-auto space-y-1.5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <form onSubmit={handleSubmit} className="flex flex-1 gap-2 min-w-0">
              <label htmlFor="url-input" className="sr-only">
                Enter a URL to read
              </label>
              <input
                id="url-input"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste a URL here..."
                className="flex-1 min-w-0 bg-surface-2 text-stone-50 border border-surface-border rounded-xl px-4 py-3 min-h-touch placeholder:text-stone-400 focus:border-primary-400 focus:ring-2 focus:ring-primary-400 focus:outline-none"
                aria-label="URL to read"
                aria-describedby="url-hint"
              />
              <span id="url-hint" className="sr-only">
                Paste a webpage URL to read it accessibly
              </span>
              <Button type="submit" disabled={isLoading || !urlInput.trim()}>
                {isLoading ? "Loading..." : "Load"}
              </Button>
            </form>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                id="reader-file-input"
                type="file"
                accept={FILE_INPUT_ACCEPT}
                aria-describedby="reader-file-hint"
                onChange={(e) => void handleImportFile(e.target.files?.[0])}
                className="sr-only"
              />
              <label htmlFor="reader-file-input" className="sr-only">
                Choose a local document to import
              </label>
              <Button
                type="button"
                variant="secondary"
                disabled={isImporting}
                onClick={() => fileInputRef.current?.click()}
                data-testid="reader-import-button"
                className="w-full sm:w-auto"
              >
                {isImporting ? "Importing..." : "Import File"}
              </Button>
            </div>
          </div>

          <p id="reader-file-hint" className="text-xs text-stone-300">
            Paste a URL, drop a file, or import .md, .txt, .html, .docx, .epub, .pdf, or code — parsed 100% offline.
          </p>

          {isImporting && (
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between text-xs text-amber-200" role="status" aria-live="polite">
                <span>Importing and structuring local document...</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-surface-3 overflow-hidden">
                <div
                  role="progressbar"
                  aria-label="Importing local file"
                  data-testid="reader-import-progress"
                  className="h-full w-2/3 rounded-full bg-[var(--accent-primary)] motion-safe:animate-pulse"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Untagged PDF notice */}
      {doc?.metadata?.pdfStructure === "untagged" && (
        <div
          className="px-4 sm:px-6 py-2.5 bg-surface-2 border-b border-surface-border"
          role="status"
          data-testid="reader-pdf-untagged-notice"
        >
          <p className="max-w-3xl mx-auto text-xs text-stone-200">
            Untagged PDF imported in visual reading order. Headings and layout may be approximate.
          </p>
        </div>
      )}

      {/* Scanned PDF On-Device Offline OCR Handoff */}
      {pendingScannedPdf && (
        <section
          aria-labelledby="reader-scanned-pdf-heading"
          className="px-4 sm:px-6 py-3 bg-amber-950/30 border-b border-amber-500/40"
          data-testid="reader-scanned-pdf-panel"
        >
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 id="reader-scanned-pdf-heading" className="text-sm font-semibold text-amber-200">
                  Scanned PDF Detected ({pendingScannedPdf.pageCount}{" "}
                  {pendingScannedPdf.pageCount === 1 ? "page" : "pages"})
                </h2>
                <p className="text-xs text-stone-200 mt-0.5">
                  {ocrProgressText ||
                    "No embedded text layer found. Run Offline OCR on-device (up to 10 pages per run, zero network calls)."}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={ocrRunning}
                  onClick={() => void handleRunPdfOcr()}
                  data-testid="reader-pdf-run-ocr"
                >
                  {ocrRunning ? "Running OCR..." : "Run Offline OCR (On-Device)"}
                </Button>
                {ocrRunning && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={handleCancelPdfOcr}
                    data-testid="reader-pdf-cancel-ocr"
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </div>

            {ocrRunning && (
              <div className="w-full h-1.5 rounded-full bg-surface-3 overflow-hidden">
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={ocrProgress?.total ?? pendingScannedPdf.pageCount}
                  aria-valuenow={ocrProgress?.page ?? 0}
                  aria-label={ocrProgressText || "Running Offline OCR"}
                  className="h-full rounded-full bg-[var(--accent-primary)] transition-opacity duration-150"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        8,
                        Math.round(
                          ((ocrProgress?.page ?? 0) /
                            Math.max(1, ocrProgress?.total ?? pendingScannedPdf.pageCount)) *
                            100
                        )
                      )
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
          {ocrProgressText && (
            <div
              role="status"
              aria-live="polite"
              data-testid="reader-pdf-ocr-progress"
              className="sr-only"
            >
              {ocrProgressText}
            </div>
          )}
        </section>
      )}

      {/* Import Error (aria-live assertive) */}
      {importError && (
        <div
          className="px-4 sm:px-6 py-3 bg-rose-950/50 border-b border-rose-500/40"
          role="alert"
          aria-live="assertive"
          data-testid="reader-import-error"
        >
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <p className="text-rose-200 text-sm">{importError}</p>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setImportError(null)}
              aria-label="Dismiss import error"
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="px-4 sm:px-6 py-3 bg-rose-950/40 border-b border-rose-500/40" role="alert">
          <div className="max-w-3xl mx-auto flex flex-col sm:flex-row sm:items-center gap-3">
            <p className="text-rose-200 flex-1 text-sm">{error}</p>
            <Button
              variant="secondary"
              onClick={retryLastLoad}
              aria-label="Try loading the article again"
              data-testid="reader-retry-load"
              className="sm:w-auto"
            >
              Try again
            </Button>
          </div>
        </div>
      )}

      {/* Main Content Area (Natural Page Scroll) */}
      <div
        className="flex-1 px-4 sm:px-6 py-6"
        style={
          chunks.length > 0
            ? {
                paddingBottom:
                  "calc(var(--reader-transport-height, 92px) + var(--bottom-nav-height, 108px) + 2rem)",
              }
            : undefined
        }
      >
        <div className="max-w-3xl mx-auto">
          {title && (
            <div className="mb-4 pb-3 border-b border-surface-border">
              <h2 className="text-2xl font-bold text-stone-50 mb-1.5">{title}</h2>
              {doc?.metadata?.parserPluginName && (
                <p
                  aria-hidden="true"
                  data-testid="reader-parser-plugin-badge"
                  className="inline-flex items-center px-2.5 py-0.5 mb-1.5 rounded-full text-xs font-medium bg-surface-2 text-amber-200 border border-surface-border"
                >
                  Structured with {doc.metadata.parserPluginName}
                </p>
              )}
              {chunks.length > 0 && (
                <p className="text-xs text-stone-300" aria-hidden="true">
                  ≈ {readingTimeLabel} read • {doc?.blocks.length ?? chunks.length} structured blocks
                </p>
              )}
            </div>
          )}

          {/* Action Row: Tactile Handoffs & Preferences */}
          {(doc?.blocks.length ?? 0) > 0 && (
            <div className="mb-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onClick={sendCurrentBlockToTactile}
                  aria-label="Send current section to the Tactile Lab"
                  data-testid="send-block-to-tactile"
                >
                  <IconBraille className="w-5 h-5 inline mr-1" /> Send Current Section to Tactile
                </Button>
                <Button
                  variant="ghost"
                  onClick={sendDocumentToTactile}
                  aria-label="Send entire document to the Tactile Lab"
                  data-testid="send-doc-to-tactile"
                >
                  <IconBraille className="w-5 h-5 inline mr-1" /> Send Whole Document
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => void handleAddBookmark()}
                  aria-label={`Bookmark section ${currentBlockIndex + 1}`}
                  data-testid="reader-add-bookmark"
                >
                  Bookmark Section
                </Button>
                {selectedText && (
                  <Button
                    variant="secondary"
                    onClick={sendSelectionToTactile}
                    aria-label={`Send the ${selectedText.length} selected characters to the Tactile Lab`}
                    data-testid="send-selection-to-tactile"
                  >
                    <IconBraille className="w-5 h-5 inline mr-1" /> Send Selection ({selectedText.length} chars)
                  </Button>
                )}
              </div>

              {/* STEM & Reading Preferences Accordion */}
              <details className="bg-surface-1 rounded-xl p-3 border border-surface-border text-xs">
                <summary className="text-stone-200 font-medium cursor-pointer min-h-touch flex items-center gap-2 list-none [&::-webkit-details-marker]:hidden rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
                  <IconSettings className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>Reading &amp; STEM Speech Preferences</span>
                </summary>
                <div className="mt-3 pt-3 border-t border-surface-border space-y-3">
                  {/* Verbosity */}
                  <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Speech verbosity level">
                    <span className="text-stone-300 min-w-[70px]">Verbosity:</span>
                    {(["concise", "standard", "detailed"] as ReaderVerbosity[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setVerbosity(lvl)}
                        aria-pressed={verbosity === lvl}
                        className={`min-h-touch px-3 py-1.5 rounded-lg capitalize border transition-colors ${
                          verbosity === lvl
                            ? "bg-surface-3 border-amber-400/60 text-amber-200 font-bold"
                            : "bg-surface-2 text-stone-200 border-surface-border hover:bg-surface-3"
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>

                  {/* Code Speech Mode */}
                  <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Code speech mode">
                    <span className="text-stone-300 min-w-[70px]">Code Speech:</span>
                    {(["natural", "detailed"] as CodeSpeechMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setCodeSpeechMode(mode)}
                        aria-pressed={codeSpeechMode === mode}
                        className={`min-h-touch px-3 py-1.5 rounded-lg capitalize border transition-colors ${
                          codeSpeechMode === mode
                            ? "bg-surface-3 border-amber-400/60 text-amber-200 font-bold"
                            : "bg-surface-2 text-stone-200 border-surface-border hover:bg-surface-3"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  {/* Sentence Mode & Speed */}
                  <div className="flex items-center gap-3 flex-wrap pt-1">
                    <button
                      type="button"
                      onClick={toggleSentenceMode}
                      aria-pressed={sentenceMode}
                      className={`min-h-touch px-3 py-1.5 rounded-lg font-medium border transition-colors ${
                        sentenceMode
                          ? "bg-surface-3 border-amber-400/60 text-amber-200"
                          : "bg-surface-2 text-stone-200 border-surface-border hover:bg-surface-3"
                      }`}
                    >
                      {sentenceMode ? "Sentence Mode (Active)" : "Sentence Mode (Off)"}
                    </button>

                    <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                      <label htmlFor="reader-speed-slider" className="text-stone-300">
                        Speed:
                      </label>
                      <input
                        id="reader-speed-slider"
                        type="range"
                        min="0.5"
                        max="2.5"
                        step="0.1"
                        value={speechRate}
                        onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                        aria-label="Reading speed"
                        className="flex-1 min-h-touch cursor-pointer"
                      />
                      <span className="font-mono text-stone-200 w-10 text-right">
                        {speechRate.toFixed(1)}x
                      </span>
                    </div>
                  </div>
                </div>
              </details>

              {doc &&
                highStakesExtraction &&
                highStakesExtraction.kind !== "none" &&
                !highStakesDismissed && (
                  <HighStakesSummaryPanel
                    extraction={highStakesExtraction}
                    title={title || doc.metadata.title}
                    isOpen={clinicalSummaryOpen}
                    onToggle={() => setClinicalSummaryOpen((open) => !open)}
                    showHighlightsPinnedToggle
                    highlightsPinned={highlightsPinned}
                    onTogglePinHighlights={handleTogglePinHighlights}
                    onDismiss={() => {
                      setHighStakesDismissed(true);
                      setClinicalSummaryOpen(false);
                      if (highlightsPinned) {
                        const stripped = stripKeyHighlightsFromDocument(doc);
                        loadDocument(stripped, url);
                      }
                      announce("High-stakes summary dismissed.", "polite");
                    }}
                  />
                )}
            </div>
          )}

          {/* Table of Contents */}
          {headings.length > 0 && (
            <details className="mb-6 bg-surface-1 rounded-xl p-4 border border-surface-border">
              <summary className="text-amber-300 font-semibold cursor-pointer min-h-touch flex items-center list-none [&::-webkit-details-marker]:hidden rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
                Table of Contents ({headings.length} headings)
              </summary>
              <nav aria-label="Table of contents" className="mt-3">
                <label htmlFor="toc-filter" className="sr-only">
                  Filter headings
                </label>
                <input
                  id="toc-filter"
                  type="search"
                  value={headingFilter}
                  onChange={(e) => setHeadingFilter(e.target.value)}
                  placeholder="Filter headings"
                  className="w-full min-h-touch bg-surface-2 text-stone-100 border border-surface-border rounded-xl px-3 py-2 mb-2 text-sm placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-primary-400"
                  aria-describedby="toc-filter-results"
                />
                <span id="toc-filter-results" className="sr-only" role="status">
                  {filteredHeadings.length} of {headings.length} headings shown
                </span>
                <ul className="space-y-1">
                  {filteredHeadings.map((h) => (
                    <li key={h.id} style={{ paddingLeft: `${(h.level - 1) * 16}px` }}>
                      <button
                        type="button"
                        onClick={() => jumpToHeading(h.index)}
                        className="text-left text-stone-200 hover:text-amber-200 py-1 px-2 min-h-touch flex items-center w-full rounded-lg focus-visible:ring-2 focus-visible:ring-primary-400"
                      >
                        {h.text}
                      </button>
                    </li>
                  ))}
                </ul>
                {filteredHeadings.length === 0 && (
                  <p className="text-stone-300 text-sm py-2">
                    No headings match “{headingFilter.trim()}”
                  </p>
                )}
              </nav>
            </details>
          )}

          {/* Loading Indicator */}
          {isLoading && (
            <div className="py-10 space-y-8" aria-busy="true">
              <div className="flex justify-center">
                <LoadingSpinner label="Loading article..." size="lg" />
              </div>
              <Skeleton decorative lines={5} />
            </div>
          )}

          {/* Semantic Document Body */}
          {doc && doc.blocks.length > 0 ? (
            <article
              ref={articleRef}
              className="space-y-3 focus:outline-none"
              style={{ fontSize: `${fontSize}px` }}
              aria-label={title || "Structured document content"}
            >
              {doc.blocks.map((block, idx) => {
                const isActive = currentBlockIndex === idx;
                return (
                  <AccessibleBlockRenderer
                    key={block.id || idx}
                    block={block}
                    blockIndex={idx}
                    isActive={isActive}
                    activeLineIndex={isActive ? currentLineIndex : undefined}
                    activeRowIndex={isActive ? currentRowIndex : undefined}
                    activeColIndex={isActive ? currentColIndex : undefined}
                    activeMathBreadcrumb={isActive ? mathBreadcrumb : undefined}
                    activeMathSubLatex={isActive ? activeMathNode?.latex : undefined}
                    activeMathSubSpeech={isActive ? activeMathSubSpeech : undefined}
                    isMathZoomed={isActive && mathPath.length > 0}
                    verbosity={verbosity}
                    codeSpeechMode={codeSpeechMode}
                    onSelectBlock={selectBlock}
                  />
                );
              })}
            </article>
          ) : (
            !isLoading && !error && (
              <div className="text-center text-stone-300 py-16" role="status" aria-live="polite">
                <p className="text-xl text-stone-100 mb-2">Enter a URL or import a file to start reading</p>
                <p className="text-sm text-stone-300">
                  Paste any webpage address above, import a document, or preload content from AI Vision.
                </p>
                <p className="text-sm mt-3 text-stone-300">
                  Shortcuts: Space = play/pause, ←→ = sections, H = next heading, Shift+H = prev heading, Esc = home
                </p>
              </div>
            )
          )}

          {/* Bookmarks for Active Document */}
          {activeLibraryDoc && activeLibraryDoc.bookmarks.length > 0 && (
            <section
              aria-labelledby="reader-bookmarks-heading"
              className="mt-8 rounded-2xl bg-surface-1 border border-surface-border p-4"
              data-testid="reader-bookmarks"
            >
              <h2 id="reader-bookmarks-heading" className="text-base font-semibold text-stone-100 mb-3">
                Bookmarks ({activeLibraryDoc.bookmarks.length})
              </h2>
              <ul className="space-y-2">
                {activeLibraryDoc.bookmarks.map((bm) => (
                  <li
                    key={bm.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 border border-surface-border px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => selectBlock(bm.blockIndex)}
                      className="flex-1 text-left text-sm text-amber-200 hover:text-amber-100 min-h-touch focus-visible:ring-2 focus-visible:ring-primary-400 rounded px-1"
                    >
                      {bm.label}
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => void handleRemoveBookmark(bm.id)}
                      aria-label={`Remove bookmark ${bm.label}`}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Persistent Local Library (IndexedDB) */}
          <section
            aria-labelledby="reader-library-heading"
            className="mt-8 rounded-2xl bg-surface-1 border border-surface-border p-4"
            data-testid="reader-library"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 id="reader-library-heading" className="text-base font-semibold text-stone-100">
                Recent Documents / Library ({libraryDocs.length})
              </h2>
              {kioskMode && (
                <span
                  data-testid="reader-kiosk-ephemeral-badge"
                  className="text-xs font-medium px-2.5 py-1 rounded-full bg-amber-950/60 text-amber-200 border border-amber-500/40"
                >
                  Clinic Kiosk: Memory Only (No IndexedDB)
                </span>
              )}
            </div>
            {libraryDocs.length === 0 ? (
              <p className="text-sm text-stone-300">
                No saved documents yet. Import a local file or bookmark a section to save it offline in your library.
              </p>
            ) : (
              <ul className="space-y-2" aria-label="Saved library documents">
                {libraryDocs.map((entry) => {
                  const isCurrent = entry.id === activeLibraryId;
                  const totalBlocks = entry.document.blocks.length;
                  const savedSection = Math.min(entry.position.blockIndex + 1, Math.max(1, totalBlocks));
                  const displayExt = normalizeFileExtension(entry.fileName, entry.fileExtension);
                  return (
                    <li
                      key={entry.id}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border px-3 py-3 ${
                        isCurrent
                          ? "bg-surface-2 border-amber-400/50"
                          : "bg-surface-2 border-surface-border"
                      }`}
                      data-testid="reader-library-item"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-stone-50 truncate">
                          {entry.title}
                        </p>
                        <p className="text-xs text-stone-300 mt-0.5">
                          Section {savedSection} of {totalBlocks}
                          {displayExt && (
                            <span aria-hidden="true">{` • .${displayExt}`}</span>
                          )}
                          {entry.bookmarks.length > 0 ? ` • ${entry.bookmarks.length} bookmarks` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => void handleOpenLibraryDocument(entry)}
                          aria-label={`Open ${entry.title} at section ${savedSection} of ${totalBlocks}`}
                        >
                          Open
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          data-testid="reader-library-reparse"
                          onClick={() => void handleReparseLibraryDocument(entry)}
                          aria-label={`Re-parse ${entry.title}`}
                        >
                          Re-parse
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void handleDeleteLibraryDocument(entry)}
                          aria-label={`Delete ${entry.title} from library`}
                        >
                          Delete
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Fixed Flush Reading Transport Bar - Zero Gap Above Bottom Nav */}
      {chunks.length > 0 && (
        <div
          ref={transportBarRef}
          data-testid="reader-transport-bar"
          className="fixed left-0 right-0 z-30 bg-surface-0 border-t border-surface-border px-4 sm:px-6 py-2.5 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.75)]"
          style={{
            bottom: "var(--bottom-nav-height, 78px)",
          }}
        >
          <div className="max-w-3xl mx-auto space-y-2">
            {screenReaderSpeechBlocked && (
              <div
                role="status"
                aria-live="polite"
                data-testid="reader-sr-muted-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-950/50 px-3 py-2 text-xs text-amber-100"
              >
                <span>
                  Screen Reader Mode is muting built-in voice so your screen reader does not overlap.
                </span>
                <button
                  type="button"
                  onClick={playWithBuiltInVoice}
                  data-testid="reader-override-sr-play"
                  className="min-h-touch px-3 py-1.5 rounded-lg font-semibold bg-primary-800 hover:bg-primary-700 text-white border border-primary-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
                >
                  Play with Built-in Voice
                </button>
              </div>
            )}
            {/* Contextual Technical Controls: Code Lines (only when code block is active) */}
            {isCodeActive && (
              <div
                className="flex items-center justify-center gap-2 p-1 rounded-lg bg-surface-1 border border-surface-border text-xs text-stone-200"
                role="group"
                aria-label="Code line navigation"
                data-testid="code-nav-controls"
              >
                <span className="font-mono text-amber-300 mr-2">
                  Line {currentLineIndex + 1}
                </span>
                <button
                  type="button"
                  onClick={prevLine}
                  disabled={currentLineIndex === 0}
                  className="px-3 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border disabled:opacity-40"
                  aria-label="Previous line in code block"
                >
                  ‹ Prev Line
                </button>
                <button
                  type="button"
                  onClick={nextLine}
                  className="px-3 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border"
                  aria-label="Next line in code block"
                >
                  Next Line ›
                </button>
              </div>
            )}

            {/* Contextual Technical Controls: Table Cells (only when table block is active) */}
            {isTableActive && (
              <div
                className="flex items-center justify-center gap-2 p-1 rounded-lg bg-surface-1 border border-surface-border text-xs text-stone-200"
                role="group"
                aria-label="Table grid navigation"
                data-testid="table-nav-controls"
              >
                <span className="font-mono text-amber-300 mr-1">
                  Row {currentRowIndex + 1}, Col {currentColIndex + 1}
                </span>
                <button
                  type="button"
                  onClick={prevCell}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border"
                  aria-label="Previous cell"
                >
                  ‹ Cell
                </button>
                <button
                  type="button"
                  onClick={nextCell}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border"
                  aria-label="Next cell"
                >
                  Cell ›
                </button>
                <button
                  type="button"
                  onClick={prevRow}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border"
                  aria-label="Previous row"
                >
                  ▲ Row
                </button>
                <button
                  type="button"
                  onClick={nextRow}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border"
                  aria-label="Next row"
                >
                  ▼ Row
                </button>
              </div>
            )}

            {/* Contextual Technical Controls: Structural Math Sub-Expression Navigation */}
            {isMathActive && (
              <div
                className="flex flex-wrap items-center justify-center gap-2 p-1.5 rounded-lg bg-surface-1 border border-surface-border text-xs text-stone-200"
                role="group"
                aria-label="Math sub-expression navigation"
                data-testid="math-nav-controls"
              >
                <span
                  className="font-mono text-amber-300 mr-1"
                  data-testid="math-breadcrumb"
                >
                  {mathBreadcrumb || "Full expression, level 0"}
                </span>
                <button
                  type="button"
                  onClick={mathZoomIn}
                  disabled={!canMathZoomIn}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border disabled:opacity-40"
                  aria-label="Zoom into sub-expression"
                  data-testid="math-zoom-in"
                >
                  Zoom In
                </button>
                <button
                  type="button"
                  onClick={mathStepOut}
                  disabled={!canMathStepOut}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border disabled:opacity-40"
                  aria-label="Step out to parent expression"
                  data-testid="math-step-out"
                >
                  Step Out
                </button>
                <button
                  type="button"
                  onClick={mathPrevSibling}
                  disabled={!hasMathPrevSibling}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border disabled:opacity-40"
                  aria-label="Previous math sub-expression"
                  data-testid="math-prev-part"
                >
                  ‹ Prev Part
                </button>
                <button
                  type="button"
                  onClick={mathNextSibling}
                  disabled={!hasMathNextSibling}
                  className="px-2.5 py-1.5 min-h-touch rounded bg-surface-2 hover:bg-surface-3 border border-surface-border disabled:opacity-40"
                  aria-label="Next math sub-expression"
                  data-testid="math-next-part"
                >
                  Next Part ›
                </button>
              </div>
            )}

            {/* Primary Transport Bar */}
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                onClick={prevBlock}
                disabled={currentBlockIndex === 0}
                aria-label="Previous section"
                data-testid="reader-prev-block"
              >
                <IconSkipBack className="w-5 h-5" />
              </Button>

              <button
                type="button"
                onClick={prevHeading}
                className="min-h-touch px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-2 hover:bg-surface-3 text-stone-200 border border-surface-border"
                aria-label="Previous heading"
                data-testid="reader-prev-heading"
              >
                ‹ Heading
              </button>

              <Button
                onClick={togglePlayPause}
                size="md"
                aria-label={isReading ? "Pause reading" : isPaused ? "Resume reading" : "Start reading"}
                data-testid="reader-play-pause"
              >
                {isReading ? (
                  <>
                    <IconPause className="w-4 h-4 inline mr-1" /> Pause
                  </>
                ) : (
                  <>
                    <IconPlay className="w-4 h-4 inline mr-1" /> Play
                  </>
                )}
              </Button>

              <button
                type="button"
                onClick={nextHeading}
                className="min-h-touch px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-2 hover:bg-surface-3 text-stone-200 border border-surface-border"
                aria-label="Next heading"
                data-testid="reader-next-heading"
              >
                Heading ›
              </button>

              <Button
                variant="ghost"
                onClick={nextBlock}
                disabled={currentBlockIndex >= (doc?.blocks.length ?? chunks.length) - 1}
                aria-label="Next section"
                data-testid="reader-next-block"
              >
                <IconSkipForward className="w-5 h-5" />
              </Button>
            </div>

            {/* Reading Progress Bar */}
            <div className="pt-0.5">
              <div className="flex justify-between text-[11px] text-stone-300">
                <span>
                  Section {currentBlockIndex + 1} of {doc?.blocks.length ?? chunks.length} ({activeUnit})
                </span>
                <span>{speechRate.toFixed(1)}x speed</span>
              </div>
              <div className="w-full bg-surface-3 rounded-full h-1.5 mt-0.5">
                <div
                  className="bg-[var(--accent-primary)] h-1.5 rounded-full transition-opacity duration-150"
                  style={{
                    width: `${((currentBlockIndex + 1) / ((doc?.blocks.length ?? chunks.length) || 1)) * 100}%`,
                  }}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={(doc?.blocks.length ?? chunks.length) || 1}
                  aria-valuenow={currentBlockIndex + 1}
                  aria-label={`Reading progress: section ${currentBlockIndex + 1} of ${doc?.blocks.length ?? chunks.length}`}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}