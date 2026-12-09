/**
 * useReader — Manages the reading and semantic navigation lifecycle for the Accessible Reader.
 *
 * Implements Phase 5 of the isVision Production Engineering Master Instructions:
 * - Operates on canonical AccessibleDocument without flattening technical semantics.
 * - Supports two-level hierarchical semantic navigation:
 *     document -> section/heading -> block -> code line / table cell
 * - Contextual controls for code blocks (indentation, syntax modes) and tables (row/column coordinates).
 * - Verbosity controls (concise, standard, detailed) and Code Speech modes (natural, detailed).
 * - Session-scoped position persistence with line and cell coordinates.
 * - Privacy-safe telemetry without logging text content or code.
 */

import { useState, useCallback, useRef, useEffect, useMemo } from "react";
import { cleanContent } from "./contentCleaner";
import { splitIntoSentences } from "./readingHelpers";
import { speechEngine } from "@/core/audio/SpeechEngine";
import {
  speakReaderUtterance,
  type ReaderSpeechEngineLike,
  type ReaderSpeechOutcome,
} from "./readerSpeech";
export { speakReaderUtterance, type ReaderSpeechEngineLike, type ReaderSpeechOutcome };
import { useAnnounce } from "@/core/a11y/AriaLive";
import { detectSpeechSynthesis } from "@/core/utils/capabilities";
import {
  type AccessibleDocument,
  type AccessibleBlock,
  type ReaderVerbosity,
  type CodeSpeechMode,
  blockToSpokenText,
  formatSpokenCodeLine,
  formatSpokenTableCell,
  createDocumentFromText,
  createDocumentFromHtml,
} from "@/core/document/AccessibleDocument";
import { recordReaderTelemetry } from "./readerTelemetry";
import { bridgeClient } from "@/core/bridge/bridgeClient";
import { useBridgeStore } from "@/core/bridge/bridgeStore";
import { useSettingsStore } from "@/core/store/settingsStore";
import { applyBrailleInputEvent } from "./brailleInputController";
import {
  canZoomIn as canMathAstZoomIn,
  formatMathBreadcrumb,
  getNodeAtPath as getMathNodeAtPath,
  mathNextSibling as stepMathNextSibling,
  mathNodeToSpeech,
  mathPrevSibling as stepMathPrevSibling,
  mathStepOut as stepMathOut,
  mathZoomIn as stepMathZoomIn,
  parseMathExpression,
  type MathNode,
} from "@/core/document/mathAst";

const POSITION_KEY_PREFIX = "isvisible.reader.pos:";
const API_READER_FETCH = "/api/reader/fetch";

export type ReaderNavigationUnit =
  | "section"
  | "heading"
  | "paragraph"
  | "list-item"
  | "table-row"
  | "table-cell"
  | "code-line"
  | "math"
  | "block";

export interface SavedReaderPosition {
  blockIndex: number;
  lineIndex?: number;
  rowIndex?: number;
  colIndex?: number;
  updatedAt?: number;
}

function readSavedPosition(url: string): SavedReaderPosition | null {
  try {
    const raw = sessionStorage.getItem(POSITION_KEY_PREFIX + url);
    if (!raw) return null;
    if (/^\d+$/.test(raw)) {
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) && n >= 0 ? { blockIndex: n } : null;
    }
    const parsed = JSON.parse(raw) as SavedReaderPosition;
    if (typeof parsed?.blockIndex === "number" && parsed.blockIndex >= 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeSavedPosition(url: string, pos: SavedReaderPosition) {
  if (useSettingsStore.getState().kioskMode) return;
  try {
    sessionStorage.setItem(POSITION_KEY_PREFIX + url, JSON.stringify(pos));
  } catch {
    // Silently skip if storage quota exceeded or unavailable
  }
}

export interface ReaderHeading {
  level: number;
  text: string;
  id: string;
  blockIndex: number;
}

export interface ReaderState {
  url: string;
  title: string;
  htmlContent: string;
  document: AccessibleDocument | null;
  headings: ReaderHeading[];
  chunks: string[];
  currentChunk: number; // Mirrors currentBlockIndex for backward compatibility
  currentBlockIndex: number;
  currentLineIndex: number;
  currentRowIndex: number;
  currentColIndex: number;
  activeUnit: ReaderNavigationUnit;
  verbosity: ReaderVerbosity;
  codeSpeechMode: CodeSpeechMode;
  isReading: boolean;
  isPaused: boolean;
  screenReaderSpeechBlocked: boolean;
  isLoading: boolean;
  error: string | null;
  sentenceMode: boolean;
  currentSentenceIndex: number;
  mathPath: number[];
}

const initialState: ReaderState = {
  url: "",
  title: "",
  htmlContent: "",
  document: null,
  headings: [],
  chunks: [],
  currentChunk: 0,
  currentBlockIndex: 0,
  currentLineIndex: 0,
  currentRowIndex: 0,
  currentColIndex: 0,
  activeUnit: "block",
  verbosity: "standard",
  codeSpeechMode: "natural",
  isReading: false,
  isPaused: false,
  screenReaderSpeechBlocked: false,
  isLoading: false,
  error: null,
  sentenceMode: false,
  currentSentenceIndex: 0,
  mathPath: [],
};

function getUnitForBlock(block?: AccessibleBlock): ReaderNavigationUnit {
  if (!block) return "block";
  switch (block.type) {
    case "heading":
      return "heading";
    case "paragraph":
      return "paragraph";
    case "code":
    case "terminal_output":
      return "code-line";
    case "table":
      return "table-cell";
    case "math":
      return "math";
    case "list":
      return "list-item";
    default:
      return "block";
  }
}

export function useReader() {
  const [state, setState] = useState<ReaderState>(initialState);
  const announce = useAnnounce();

  const readingRef = useRef(false);
  const blockIndexRef = useRef(0);
  const lineIndexRef = useRef(0);
  const rowIndexRef = useRef(0);
  const colIndexRef = useRef(0);
  const mathPathRef = useRef<number[]>([]);
  const docRef = useRef<AccessibleDocument | null>(null);

  const sentenceModeRef = useRef(false);
  const sentenceIndexRef = useRef(0);
  const currentUrlRef = useRef<string>("");
  const brailleWindowOffsetRef = useRef(0);
  const brailleCursorOffsetRef = useRef(0);
  const overrideScreenReaderRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);

  const verbosityRef = useRef<ReaderVerbosity>("standard");
  verbosityRef.current = state.verbosity;

  const codeSpeechModeRef = useRef<CodeSpeechMode>("natural");
  codeSpeechModeRef.current = state.codeSpeechMode;

  const persistPosition = useCallback((blockIdx: number, lineIdx = 0, rowIdx = 0, colIdx = 0) => {
    const url = currentUrlRef.current;
    if (url) {
      writeSavedPosition(url, {
        blockIndex: blockIdx,
        lineIndex: lineIdx,
        rowIndex: rowIdx,
        colIndex: colIdx,
        updatedAt: Date.now(),
      });
    }
  }, []);

  const syncChunksFromDoc = useCallback(
    (doc: AccessibleDocument, verbosity: ReaderVerbosity, codeMode: CodeSpeechMode): string[] => {
      if (doc.blocks.length === 0) return [];
      return doc.blocks.map((b) =>
        blockToSpokenText(b, { verbosity, codeSpeechMode: codeMode })
      );
    },
    []
  );

  // Read the current block or sentence and advance
  const readCurrentChunk = useCallback(() => {
    const doc = docRef.current;
    if (!doc || doc.blocks.length === 0) {
      readingRef.current = false;
      overrideScreenReaderRef.current = false;
      setState((s) => ({
        ...s,
        isReading: false,
        isPaused: false,
        screenReaderSpeechBlocked: false,
      }));
      speechEngine.interrupt("End of article.");
      return;
    }

    const index = blockIndexRef.current;
    if (index >= doc.blocks.length) {
      readingRef.current = false;
      overrideScreenReaderRef.current = false;
      setState((s) => ({
        ...s,
        isReading: false,
        isPaused: false,
        screenReaderSpeechBlocked: false,
      }));
      speechEngine.interrupt("End of article.");
      return;
    }

    const block = doc.blocks[index]!;
    const spokenText = blockToSpokenText(block, {
      verbosity: verbosityRef.current,
      codeSpeechMode: codeSpeechModeRef.current,
    });

    setState((s) => ({
      ...s,
      currentBlockIndex: index,
      currentChunk: index,
      activeUnit: getUnitForBlock(block),
    }));
    persistPosition(index, lineIndexRef.current, rowIndexRef.current, colIndexRef.current);

    const handleSpeechOutcome = (outcome: ReaderSpeechOutcome, onEmpty: () => void) => {
      if (outcome === "spoken") return;
      if (outcome === "empty") {
        onEmpty();
        return;
      }
      readingRef.current = false;
      overrideScreenReaderRef.current = false;
      if (outcome === "screen_reader_blocked") {
        setState((s) => ({
          ...s,
          isReading: false,
          isPaused: false,
          screenReaderSpeechBlocked: true,
        }));
        announce(
          "Built-in voice is muted while Screen Reader Mode is active. Select Play with Built-in Voice to read aloud.",
          "polite"
        );
        return;
      }
      setState((s) => ({
        ...s,
        isReading: false,
        isPaused: true,
        screenReaderSpeechBlocked: false,
      }));
      announce("Reading stopped because speech failed.");
    };

    // Sentence mode: only applicable for paragraph blocks
    if (sentenceModeRef.current && block.type === "paragraph") {
      const sentences = splitIntoSentences(block.text);
      if (sentences.length === 0) {
        blockIndexRef.current = index + 1;
        sentenceIndexRef.current = 0;
        readCurrentChunk();
        return;
      }

      const speakSentenceAt = (sentenceIdx: number) => {
        if (sentenceIdx >= sentences.length) {
          blockIndexRef.current = index + 1;
          sentenceIndexRef.current = 0;
          setState((s) => ({ ...s, currentSentenceIndex: 0 }));
          readCurrentChunk();
          return;
        }
        sentenceIndexRef.current = sentenceIdx;
        setState((s) => ({ ...s, currentSentenceIndex: sentenceIdx }));
        const outcome = speakReaderUtterance(
          speechEngine,
          sentences[sentenceIdx]!,
          {
            onStart: () => {
              consecutiveErrorsRef.current = 0;
            },
            onEnd: () => {
              if (!readingRef.current) return;
              consecutiveErrorsRef.current = 0;
              speakSentenceAt(sentenceIdx + 1);
            },
            onError: () => {
              if (!readingRef.current) return;
              consecutiveErrorsRef.current += 1;
              if (consecutiveErrorsRef.current >= 2) {
                readingRef.current = false;
                overrideScreenReaderRef.current = false;
                speechEngine.stop();
                setState((s) => ({
                  ...s,
                  isReading: false,
                  isPaused: true,
                  screenReaderSpeechBlocked: false,
                }));
                announce("Reading stopped because speech failed.");
              }
            },
          },
          { allowInScreenReaderMode: overrideScreenReaderRef.current }
        );
        handleSpeechOutcome(outcome, () => speakSentenceAt(sentenceIdx + 1));
      };

      speakSentenceAt(Math.min(sentenceIndexRef.current, sentences.length - 1));
      return;
    }

    const advanceBlock = () => {
      blockIndexRef.current++;
      lineIndexRef.current = 0;
      rowIndexRef.current = 0;
      colIndexRef.current = 0;
      mathPathRef.current = [];
      readCurrentChunk();
    };

    const outcome = speakReaderUtterance(
      speechEngine,
      spokenText,
      {
        onStart: () => {
          consecutiveErrorsRef.current = 0;
        },
        onEnd: () => {
          if (!readingRef.current) return;
          consecutiveErrorsRef.current = 0;
          advanceBlock();
        },
        onError: () => {
          if (!readingRef.current) return;
          consecutiveErrorsRef.current += 1;
          if (consecutiveErrorsRef.current >= 2) {
            readingRef.current = false;
            overrideScreenReaderRef.current = false;
            speechEngine.stop();
            setState((s) => ({
              ...s,
              isReading: false,
              isPaused: true,
              screenReaderSpeechBlocked: false,
            }));
            announce("Reading stopped because speech failed.");
          }
        },
      },
      { allowInScreenReaderMode: overrideScreenReaderRef.current }
    );
    handleSpeechOutcome(outcome, advanceBlock);
  }, [announce, persistPosition]);

  // Start / resume reading
  const play = useCallback(
    (options?: { allowInScreenReaderMode?: boolean }) => {
      const doc = docRef.current;
      if (!doc || doc.blocks.length === 0) {
        speechEngine.interrupt("No article loaded. Enter a URL first.");
        return;
      }

      if (!detectSpeechSynthesis().available) {
        readingRef.current = false;
        overrideScreenReaderRef.current = false;
        setState((s) => ({
          ...s,
          isReading: false,
          isPaused: true,
          screenReaderSpeechBlocked: false,
        }));
        announce("Speech is not available in this browser. Use navigation buttons to move through the article.");
        return;
      }

      const settings = useSettingsStore.getState();
      speechEngine.setRate(settings.speechRate);
      speechEngine.setPitch(settings.speechPitch);
      speechEngine.setVolume(settings.speechVolume);
      speechEngine.setVoice(settings.voiceURI);

      const allowInSr = Boolean(options?.allowInScreenReaderMode);
      if (speechEngine.isScreenReaderMode() && !allowInSr) {
        readingRef.current = false;
        overrideScreenReaderRef.current = false;
        setState((s) => ({
          ...s,
          isReading: false,
          isPaused: false,
          screenReaderSpeechBlocked: true,
        }));
        announce(
          "Built-in voice is paused because Screen Reader Mode is active. Select Play with Built-in Voice to read aloud anyway.",
          "polite"
        );
        return;
      }

      overrideScreenReaderRef.current = allowInSr;
      consecutiveErrorsRef.current = 0;
      readingRef.current = true;
      setState((s) => ({
        ...s,
        isReading: true,
        isPaused: false,
        screenReaderSpeechBlocked: false,
      }));
      readCurrentChunk();
    },
    [announce, readCurrentChunk]
  );

  const playWithBuiltInVoice = useCallback(() => {
    play({ allowInScreenReaderMode: true });
  }, [play]);

  // Pause reading
  const pause = useCallback(() => {
    readingRef.current = false;
    overrideScreenReaderRef.current = false;
    speechEngine.stop();
    setState((s) => ({
      ...s,
      isReading: false,
      isPaused: true,
      screenReaderSpeechBlocked: false,
    }));
    announce("Paused");
  }, [announce]);

  const togglePlayPause = useCallback(() => {
    if (readingRef.current) {
      pause();
    } else {
      play();
    }
  }, [play, pause]);

  // Load a canonical AccessibleDocument directly
  const loadDocument = useCallback(
    (
      doc: AccessibleDocument,
      sourceUrl = "",
      initialPosition?: {
        blockIndex?: number;
        sentenceIndex?: number;
        lineIndex?: number;
        rowIndex?: number;
        colIndex?: number;
      }
    ) => {
      const startTime = performance.now();
      const chunks = syncChunksFromDoc(doc, verbosityRef.current, codeSpeechModeRef.current);

      const headings: ReaderHeading[] = [];
      doc.blocks.forEach((b, idx) => {
        if (b.type === "heading") {
          headings.push({
            level: b.structure?.level ?? 1,
            text: b.text,
            id: b.id,
            blockIndex: idx,
          });
        }
      });

      const saved = initialPosition ?? (sourceUrl ? readSavedPosition(sourceUrl) : null);
      const rawBlockIndex = saved?.blockIndex ?? 0;
      const resumeIndex =
        rawBlockIndex >= 0 && rawBlockIndex < doc.blocks.length ? rawBlockIndex : 0;
      const resumeLine = saved?.lineIndex ?? 0;
      const resumeRow = saved?.rowIndex ?? 0;
      const resumeCol = saved?.colIndex ?? 0;
      const resumeSentence =
        typeof initialPosition?.sentenceIndex === "number" && initialPosition.sentenceIndex >= 0
          ? initialPosition.sentenceIndex
          : 0;

      docRef.current = doc;
      blockIndexRef.current = resumeIndex;
      lineIndexRef.current = resumeLine;
      rowIndexRef.current = resumeRow;
      colIndexRef.current = resumeCol;
      mathPathRef.current = [];
      sentenceModeRef.current = resumeSentence > 0;
      sentenceIndexRef.current = resumeSentence;
      currentUrlRef.current = sourceUrl;

      const activeUnit = getUnitForBlock(doc.blocks[resumeIndex]);

      readingRef.current = false;
      overrideScreenReaderRef.current = false;
      consecutiveErrorsRef.current = 0;
      setState((s) => ({
        ...s,
        url: sourceUrl,
        title: doc.metadata.title || "Untitled Document",
        htmlContent: "",
        document: doc,
        headings,
        chunks,
        currentChunk: resumeIndex,
        currentBlockIndex: resumeIndex,
        currentLineIndex: resumeLine,
        currentRowIndex: resumeRow,
        currentColIndex: resumeCol,
        mathPath: [],
        activeUnit,
        isReading: false,
        isPaused: false,
        screenReaderSpeechBlocked: false,
        isLoading: false,
        error: null,
        sentenceMode: resumeSentence > 0,
        currentSentenceIndex: resumeSentence,
      }));

      // Telemetry
      const typeCounts: Record<string, number> = {};
      doc.blocks.forEach((b) => {
        typeCounts[b.type] = (typeCounts[b.type] ?? 0) + 1;
      });
      recordReaderTelemetry({
        event_type: "parse",
        source_type: doc.metadata.sourceType === "vision" ? "vision" : sourceUrl ? "url" : "preload",
        total_blocks: doc.blocks.length,
        block_type_counts: typeCounts,
        duration_ms: performance.now() - startTime,
      });

      const titleLabel = doc.metadata.title || "Document";
      announce(`Loaded: ${titleLabel}. ${doc.blocks.length} accessible blocks.`);
      if (resumeIndex > 0) {
        speechEngine.interrupt(`Loaded ${titleLabel}. Resuming at section ${resumeIndex + 1} of ${doc.blocks.length}.`);
      } else {
        speechEngine.interrupt(`Loaded ${titleLabel}. ${doc.blocks.length} sections. Tap play or space to read.`);
      }
    },
    [announce, syncChunksFromDoc]
  );

  // Load URL
  const loadUrl = useCallback(
    async (url: string) => {
      setState((s) => ({ ...s, isLoading: true, error: null, url }));
      announce("Loading article");
      speechEngine.interrupt("Loading article. Please wait.");

      try {
        const html = await fetchArticleHtml(url);
        const { title, content, headings: rawHeadings, document: doc } = cleanContent(html, url);

        const chunks = syncChunksFromDoc(doc, verbosityRef.current, codeSpeechModeRef.current);
        const headings: ReaderHeading[] = [];
        doc.blocks.forEach((b, idx) => {
          if (b.type === "heading") {
            headings.push({
              level: b.structure?.level ?? 1,
              text: b.text,
              id: b.id,
              blockIndex: idx,
            });
          }
        });

        const saved = readSavedPosition(url);
        const resumeIndex = saved != null && saved.blockIndex < doc.blocks.length ? saved.blockIndex : 0;
        const resumeLine = saved?.lineIndex ?? 0;
        const resumeRow = saved?.rowIndex ?? 0;
        const resumeCol = saved?.colIndex ?? 0;

        docRef.current = doc;
        blockIndexRef.current = resumeIndex;
        lineIndexRef.current = resumeLine;
        rowIndexRef.current = resumeRow;
        colIndexRef.current = resumeCol;
        mathPathRef.current = [];
        sentenceModeRef.current = false;
        sentenceIndexRef.current = 0;
        currentUrlRef.current = url;

        const activeUnit = getUnitForBlock(doc.blocks[resumeIndex]);

        readingRef.current = false;
        overrideScreenReaderRef.current = false;
        consecutiveErrorsRef.current = 0;
        setState((s) => ({
          ...s,
          title,
          htmlContent: content,
          document: doc,
          headings: headings.length > 0 ? headings : rawHeadings.map((h, i) => ({ ...h, blockIndex: i })),
          chunks,
          currentChunk: resumeIndex,
          currentBlockIndex: resumeIndex,
          currentLineIndex: resumeLine,
          currentRowIndex: resumeRow,
          currentColIndex: resumeCol,
          mathPath: [],
          activeUnit,
          isReading: false,
          isPaused: false,
          screenReaderSpeechBlocked: false,
          isLoading: false,
          error: null,
          sentenceMode: false,
          currentSentenceIndex: 0,
        }));

        announce(`Loaded: ${title}`);
        if (resumeIndex > 0) {
          announce(`Resuming at section ${resumeIndex + 1} of ${doc.blocks.length}.`);
          speechEngine.interrupt(`Article loaded. ${title}. Resuming at section ${resumeIndex + 1} of ${doc.blocks.length}. Tap play to continue.`);
        } else {
          speechEngine.interrupt(`Article loaded. ${title}. ${doc.blocks.length} sections. Say read or tap play to start.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not load the article. Check the URL and try again.";
        setState((s) => ({ ...s, isLoading: false, error: msg }));
        speechEngine.interrupt(msg);
      }
    },
    [announce, syncChunksFromDoc]
  );

  // Load raw content / HTML or markdown
  const loadContent = useCallback(
    (title: string, htmlContent: string, explicitDoc?: AccessibleDocument) => {
      const doc =
        explicitDoc ??
        (htmlContent.includes("<") && htmlContent.includes(">")
          ? createDocumentFromHtml(htmlContent, { title, sourceType: "reader" })
          : createDocumentFromText(htmlContent, { title, sourceType: "clipboard" }));

      const { content, headings: rawHeadings } = cleanContent(htmlContent);
      const chunks = syncChunksFromDoc(doc, verbosityRef.current, codeSpeechModeRef.current);

      const headings: ReaderHeading[] = [];
      doc.blocks.forEach((b, idx) => {
        if (b.type === "heading") {
          headings.push({
            level: b.structure?.level ?? 1,
            text: b.text,
            id: b.id,
            blockIndex: idx,
          });
        }
      });

      docRef.current = doc;
      blockIndexRef.current = 0;
      lineIndexRef.current = 0;
      rowIndexRef.current = 0;
      colIndexRef.current = 0;
      mathPathRef.current = [];
      sentenceModeRef.current = false;
      sentenceIndexRef.current = 0;
      currentUrlRef.current = "";

      readingRef.current = false;
      overrideScreenReaderRef.current = false;
      consecutiveErrorsRef.current = 0;
      setState((s) => ({
        ...s,
        url: "",
        title,
        htmlContent: content || htmlContent,
        document: doc,
        headings: headings.length > 0 ? headings : rawHeadings.map((h, i) => ({ ...h, blockIndex: i })),
        chunks,
        currentChunk: 0,
        currentBlockIndex: 0,
        currentLineIndex: 0,
        currentRowIndex: 0,
        currentColIndex: 0,
        mathPath: [],
        activeUnit: getUnitForBlock(doc.blocks[0]),
        isReading: false,
        isPaused: false,
        screenReaderSpeechBlocked: false,
        isLoading: false,
        error: null,
        sentenceMode: false,
        currentSentenceIndex: 0,
      }));
    },
    [syncChunksFromDoc]
  );

  // Skip to next block
  const nextBlock = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    if (blockIndexRef.current < doc.blocks.length - 1) {
      blockIndexRef.current++;
      lineIndexRef.current = 0;
      rowIndexRef.current = 0;
      colIndexRef.current = 0;
      mathPathRef.current = [];
      sentenceIndexRef.current = 0;

      speechEngine.stop();
      readingRef.current = false;

      const idx = blockIndexRef.current;
      const block = doc.blocks[idx]!;
      const unit = getUnitForBlock(block);

      setState((s) => ({
        ...s,
        currentBlockIndex: idx,
        currentChunk: idx,
        currentLineIndex: 0,
        currentRowIndex: 0,
        currentColIndex: 0,
        currentSentenceIndex: 0,
        mathPath: [],
        activeUnit: unit,
        isReading: false,
        isPaused: true,
      }));
      persistPosition(idx, 0, 0, 0);

      const spoken = blockToSpokenText(block, {
        verbosity: verbosityRef.current,
        codeSpeechMode: codeSpeechModeRef.current,
      });
      speechEngine.interrupt(spoken);
    }
  }, [persistPosition]);

  // Skip to previous block
  const prevBlock = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    if (blockIndexRef.current > 0) {
      blockIndexRef.current--;
      lineIndexRef.current = 0;
      rowIndexRef.current = 0;
      colIndexRef.current = 0;
      mathPathRef.current = [];
      sentenceIndexRef.current = 0;

      speechEngine.stop();
      readingRef.current = false;

      const idx = blockIndexRef.current;
      const block = doc.blocks[idx]!;
      const unit = getUnitForBlock(block);

      setState((s) => ({
        ...s,
        currentBlockIndex: idx,
        currentChunk: idx,
        currentLineIndex: 0,
        currentRowIndex: 0,
        currentColIndex: 0,
        currentSentenceIndex: 0,
        mathPath: [],
        activeUnit: unit,
        isReading: false,
        isPaused: true,
      }));
      persistPosition(idx, 0, 0, 0);

      const spoken = blockToSpokenText(block, {
        verbosity: verbosityRef.current,
        codeSpeechMode: codeSpeechModeRef.current,
      });
      speechEngine.interrupt(spoken);
    }
  }, [persistPosition]);

  // Heading navigation
  const nextHeading = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const current = blockIndexRef.current;
    const nextIdx = doc.blocks.findIndex((b, idx) => idx > current && b.type === "heading");
    if (nextIdx !== -1) {
      blockIndexRef.current = nextIdx;
      lineIndexRef.current = 0;
      mathPathRef.current = [];
      sentenceIndexRef.current = 0;
      speechEngine.stop();
      readingRef.current = false;
      const block = doc.blocks[nextIdx]!;
      setState((s) => ({
        ...s,
        currentBlockIndex: nextIdx,
        currentChunk: nextIdx,
        mathPath: [],
        activeUnit: "heading",
        isReading: false,
        isPaused: true,
      }));
      persistPosition(nextIdx);
      const spoken = blockToSpokenText(block, { verbosity: verbosityRef.current });
      announce(spoken);
      speechEngine.interrupt(spoken);
    } else {
      announce("No next heading.");
      speechEngine.interrupt("No next heading.");
    }
  }, [announce, persistPosition]);

  const prevHeading = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const current = blockIndexRef.current;
    let prevIdx = -1;
    for (let i = current - 1; i >= 0; i--) {
      if (doc.blocks[i]?.type === "heading") {
        prevIdx = i;
        break;
      }
    }
    if (prevIdx !== -1) {
      blockIndexRef.current = prevIdx;
      lineIndexRef.current = 0;
      mathPathRef.current = [];
      sentenceIndexRef.current = 0;
      speechEngine.stop();
      readingRef.current = false;
      const block = doc.blocks[prevIdx]!;
      setState((s) => ({
        ...s,
        currentBlockIndex: prevIdx,
        currentChunk: prevIdx,
        mathPath: [],
        activeUnit: "heading",
        isReading: false,
        isPaused: true,
      }));
      persistPosition(prevIdx);
      const spoken = blockToSpokenText(block, { verbosity: verbosityRef.current });
      announce(spoken);
      speechEngine.interrupt(spoken);
    } else {
      announce("No previous heading.");
      speechEngine.interrupt("No previous heading.");
    }
  }, [announce, persistPosition]);

  const jumpToHeading = useCallback(
    (headingIndex: number) => {
      const heading = state.headings[headingIndex];
      if (!heading) return;
      blockIndexRef.current = heading.blockIndex;
      lineIndexRef.current = 0;
      mathPathRef.current = [];
      sentenceIndexRef.current = 0;
      speechEngine.stop();
      readingRef.current = false;
      setState((s) => ({
        ...s,
        currentBlockIndex: heading.blockIndex,
        currentChunk: heading.blockIndex,
        mathPath: [],
        activeUnit: "heading",
        isReading: false,
        isPaused: true,
      }));
      persistPosition(heading.blockIndex);
      speechEngine.interrupt(heading.text);
    },
    [state.headings, persistPosition]
  );

  const selectBlock = useCallback(
    (blockIndex: number) => {
      const doc = docRef.current;
      if (!doc || blockIndex < 0 || blockIndex >= doc.blocks.length) return;
      blockIndexRef.current = blockIndex;
      lineIndexRef.current = 0;
      rowIndexRef.current = 0;
      colIndexRef.current = 0;
      mathPathRef.current = [];
      sentenceIndexRef.current = 0;
      speechEngine.stop();
      readingRef.current = false;
      const block = doc.blocks[blockIndex]!;
      const unit = getUnitForBlock(block);
      setState((s) => ({
        ...s,
        currentBlockIndex: blockIndex,
        currentChunk: blockIndex,
        currentLineIndex: 0,
        currentRowIndex: 0,
        currentColIndex: 0,
        mathPath: [],
        activeUnit: unit,
        isReading: false,
        isPaused: true,
      }));
      persistPosition(blockIndex, 0, 0, 0);
      const spoken = blockToSpokenText(block, {
        verbosity: verbosityRef.current,
        codeSpeechMode: codeSpeechModeRef.current,
      });
      announce(spoken);
      speechEngine.interrupt(spoken);
    },
    [announce, persistPosition]
  );

  // Code line navigation
  const nextLine = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const block = doc.blocks[blockIndexRef.current];
    if (block && (block.type === "code" || block.type === "terminal_output")) {
      const lines = block.structure?.codeLines ?? [];
      if (lineIndexRef.current < lines.length - 1) {
        lineIndexRef.current++;
        speechEngine.stop();
        readingRef.current = false;
        const line = lines[lineIndexRef.current]!;
        setState((s) => ({
          ...s,
          currentLineIndex: lineIndexRef.current,
          activeUnit: "code-line",
          isReading: false,
          isPaused: true,
        }));
        persistPosition(blockIndexRef.current, lineIndexRef.current);
        const spoken = formatSpokenCodeLine(line, codeSpeechModeRef.current, verbosityRef.current);
        announce(spoken);
        speechEngine.interrupt(spoken);
      } else {
        announce("End of code block.");
      }
    }
  }, [announce, persistPosition]);

  const prevLine = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const block = doc.blocks[blockIndexRef.current];
    if (block && (block.type === "code" || block.type === "terminal_output")) {
      const lines = block.structure?.codeLines ?? [];
      if (lineIndexRef.current > 0) {
        lineIndexRef.current--;
        speechEngine.stop();
        readingRef.current = false;
        const line = lines[lineIndexRef.current]!;
        setState((s) => ({
          ...s,
          currentLineIndex: lineIndexRef.current,
          activeUnit: "code-line",
          isReading: false,
          isPaused: true,
        }));
        persistPosition(blockIndexRef.current, lineIndexRef.current);
        const spoken = formatSpokenCodeLine(line, codeSpeechModeRef.current, verbosityRef.current);
        announce(spoken);
        speechEngine.interrupt(spoken);
      } else {
        announce("Top of code block.");
      }
    }
  }, [announce, persistPosition]);

  // Table navigation
  const nextCell = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const block = doc.blocks[blockIndexRef.current];
    if (block && block.type === "table") {
      const cells = block.structure?.cells ?? [];
      const totalRows = cells.length;
      const totalCols = cells[0]?.length ?? 0;
      if (totalRows === 0 || totalCols === 0) return;

      let r = rowIndexRef.current;
      let c = colIndexRef.current + 1;
      if (c >= totalCols) {
        if (r < totalRows - 1) {
          r++;
          c = 0;
        } else {
          announce("End of table.");
          return;
        }
      }

      rowIndexRef.current = r;
      colIndexRef.current = c;
      speechEngine.stop();
      readingRef.current = false;
      const cell = cells[r]![c]!;

      setState((s) => ({
        ...s,
        currentRowIndex: r,
        currentColIndex: c,
        activeUnit: "table-cell",
        isReading: false,
        isPaused: true,
      }));
      persistPosition(blockIndexRef.current, 0, r, c);
      const spoken = formatSpokenTableCell(cell, totalRows, totalCols, verbosityRef.current);
      announce(spoken);
      speechEngine.interrupt(spoken);
    }
  }, [announce, persistPosition]);

  const prevCell = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const block = doc.blocks[blockIndexRef.current];
    if (block && block.type === "table") {
      const cells = block.structure?.cells ?? [];
      const totalRows = cells.length;
      const totalCols = cells[0]?.length ?? 0;
      if (totalRows === 0 || totalCols === 0) return;

      let r = rowIndexRef.current;
      let c = colIndexRef.current - 1;
      if (c < 0) {
        if (r > 0) {
          r--;
          c = totalCols - 1;
        } else {
          announce("Top of table.");
          return;
        }
      }

      rowIndexRef.current = r;
      colIndexRef.current = c;
      speechEngine.stop();
      readingRef.current = false;
      const cell = cells[r]![c]!;

      setState((s) => ({
        ...s,
        currentRowIndex: r,
        currentColIndex: c,
        activeUnit: "table-cell",
        isReading: false,
        isPaused: true,
      }));
      persistPosition(blockIndexRef.current, 0, r, c);
      const spoken = formatSpokenTableCell(cell, totalRows, totalCols, verbosityRef.current);
      announce(spoken);
      speechEngine.interrupt(spoken);
    }
  }, [announce, persistPosition]);

  const nextRow = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const block = doc.blocks[blockIndexRef.current];
    if (block && block.type === "table") {
      const cells = block.structure?.cells ?? [];
      const totalRows = cells.length;
      const totalCols = cells[0]?.length ?? 0;
      if (rowIndexRef.current < totalRows - 1) {
        rowIndexRef.current++;
        speechEngine.stop();
        readingRef.current = false;
        const cell = cells[rowIndexRef.current]![colIndexRef.current]!;
        setState((s) => ({
          ...s,
          currentRowIndex: rowIndexRef.current,
          activeUnit: "table-row",
          isReading: false,
          isPaused: true,
        }));
        persistPosition(blockIndexRef.current, 0, rowIndexRef.current, colIndexRef.current);
        const spoken = formatSpokenTableCell(cell, totalRows, totalCols, verbosityRef.current);
        announce(spoken);
        speechEngine.interrupt(spoken);
      } else {
        announce("Last row of table.");
      }
    }
  }, [announce, persistPosition]);

  const prevRow = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const block = doc.blocks[blockIndexRef.current];
    if (block && block.type === "table") {
      const cells = block.structure?.cells ?? [];
      const totalRows = cells.length;
      const totalCols = cells[0]?.length ?? 0;
      if (rowIndexRef.current > 0) {
        rowIndexRef.current--;
        speechEngine.stop();
        readingRef.current = false;
        const cell = cells[rowIndexRef.current]![colIndexRef.current]!;
        setState((s) => ({
          ...s,
          currentRowIndex: rowIndexRef.current,
          activeUnit: "table-row",
          isReading: false,
          isPaused: true,
        }));
        persistPosition(blockIndexRef.current, 0, rowIndexRef.current, colIndexRef.current);
        const spoken = formatSpokenTableCell(cell, totalRows, totalCols, verbosityRef.current);
        announce(spoken);
        speechEngine.interrupt(spoken);
      } else {
        announce("First row of table.");
      }
    }
  }, [announce, persistPosition]);

  // Repeat currently focused item
  const repeatCurrent = useCallback(() => {
    const doc = docRef.current;
    if (!doc) return;
    const block = doc.blocks[blockIndexRef.current];
    if (!block) return;

    speechEngine.stop();
    readingRef.current = false;
    setState((s) => ({ ...s, isReading: false, isPaused: true }));

    if (state.activeUnit === "code-line" && (block.type === "code" || block.type === "terminal_output")) {
      const lines = block.structure?.codeLines ?? [];
      const line = lines[lineIndexRef.current];
      if (line) {
        speechEngine.interrupt(formatSpokenCodeLine(line, codeSpeechModeRef.current, verbosityRef.current));
        return;
      }
    }

    if (state.activeUnit === "table-cell" && block.type === "table") {
      const cells = block.structure?.cells ?? [];
      const cell = cells[rowIndexRef.current]?.[colIndexRef.current];
      if (cell) {
        speechEngine.interrupt(formatSpokenTableCell(cell, cells.length, cells[0]?.length ?? 0, verbosityRef.current));
        return;
      }
    }

    speechEngine.interrupt(blockToSpokenText(block, {
      verbosity: verbosityRef.current,
      codeSpeechMode: codeSpeechModeRef.current,
    }));
  }, [state.activeUnit]);

  // Restart article
  const restart = useCallback(() => {
    const url = currentUrlRef.current;
    if (url) {
      try {
        sessionStorage.removeItem(POSITION_KEY_PREFIX + url);
      } catch {
        // ignore
      }
    }
    blockIndexRef.current = 0;
    lineIndexRef.current = 0;
    rowIndexRef.current = 0;
    colIndexRef.current = 0;
    mathPathRef.current = [];
    sentenceIndexRef.current = 0;

    speechEngine.stop();
    readingRef.current = false;
    setState((s) => ({
      ...s,
      currentChunk: 0,
      currentBlockIndex: 0,
      currentLineIndex: 0,
      currentRowIndex: 0,
      currentColIndex: 0,
      mathPath: [],
      currentSentenceIndex: 0,
      isReading: false,
      isPaused: true,
    }));
    speechEngine.interrupt("Restarted from the top.");
  }, []);

  // Settings: verbosity and code speech mode
  const setVerbosity = useCallback(
    (level: ReaderVerbosity) => {
      verbosityRef.current = level;
      setState((s) => ({
        ...s,
        verbosity: level,
        chunks: s.document ? syncChunksFromDoc(s.document, level, s.codeSpeechMode) : s.chunks,
      }));
      announce(`Verbosity set to ${level}`);
    },
    [announce, syncChunksFromDoc]
  );

  const setCodeSpeechMode = useCallback(
    (mode: CodeSpeechMode) => {
      codeSpeechModeRef.current = mode;
      setState((s) => ({
        ...s,
        codeSpeechMode: mode,
        chunks: s.document ? syncChunksFromDoc(s.document, s.verbosity, mode) : s.chunks,
      }));
      announce(`Code speech set to ${mode}`);
    },
    [announce, syncChunksFromDoc]
  );

  // Sentence navigation
  const nextSentence = useCallback(() => {
    const doc = docRef.current;
    if (!doc || doc.blocks.length === 0) return;

    sentenceModeRef.current = true;
    let blockIdx = blockIndexRef.current;
    let sentIdx = sentenceIndexRef.current + 1;
    const block = doc.blocks[blockIdx]!;
    const currentSentences = splitIntoSentences(block.text);

    if (sentIdx >= currentSentences.length) {
      if (blockIdx >= doc.blocks.length - 1) {
        setState((s) => ({ ...s, sentenceMode: true }));
        speechEngine.interrupt("End of article.");
        return;
      }
      blockIdx++;
      sentIdx = 0;
    }

    blockIndexRef.current = blockIdx;
    sentenceIndexRef.current = sentIdx;
    speechEngine.stop();
    readingRef.current = false;
    setState((s) => ({
      ...s,
      currentBlockIndex: blockIdx,
      currentChunk: blockIdx,
      currentSentenceIndex: sentIdx,
      sentenceMode: true,
      isReading: false,
      isPaused: true,
    }));
    persistPosition(blockIdx);
    const sentences = splitIntoSentences(doc.blocks[blockIdx]?.text ?? "");
    speechEngine.interrupt(sentences[sentIdx] ?? doc.blocks[blockIdx]?.text ?? "");
  }, [persistPosition]);

  const prevSentence = useCallback(() => {
    const doc = docRef.current;
    if (!doc || doc.blocks.length === 0) return;

    sentenceModeRef.current = true;
    let blockIdx = blockIndexRef.current;
    let sentIdx = sentenceIndexRef.current - 1;

    if (sentIdx < 0) {
      if (blockIdx <= 0) {
        sentenceIndexRef.current = 0;
        setState((s) => ({ ...s, sentenceMode: true, currentSentenceIndex: 0 }));
        speechEngine.interrupt("Start of article.");
        return;
      }
      blockIdx--;
      sentIdx = Math.max(0, splitIntoSentences(doc.blocks[blockIdx]?.text ?? "").length - 1);
    }

    blockIndexRef.current = blockIdx;
    sentenceIndexRef.current = sentIdx;
    speechEngine.stop();
    readingRef.current = false;
    setState((s) => ({
      ...s,
      currentBlockIndex: blockIdx,
      currentChunk: blockIdx,
      currentSentenceIndex: sentIdx,
      sentenceMode: true,
      isReading: false,
      isPaused: true,
    }));
    persistPosition(blockIdx);
    const sentences = splitIntoSentences(doc.blocks[blockIdx]?.text ?? "");
    speechEngine.interrupt(sentences[sentIdx] ?? doc.blocks[blockIdx]?.text ?? "");
  }, [persistPosition]);

  const toggleSentenceMode = useCallback(() => {
    const next = !sentenceModeRef.current;
    sentenceModeRef.current = next;
    sentenceIndexRef.current = 0;
    setState((s) => ({ ...s, sentenceMode: next, currentSentenceIndex: 0 }));
    announce(
      next ? "Sentence navigation on. Reading moves sentence by sentence." : "Section navigation restored."
    );
  }, [announce]);

  // Bidirectional Braille Input: handle pan_left/pan_right/prev_block/next_block/route_cursor
  useEffect(() => {
    return bridgeClient.onInput((ev) => {
      const doc = docRef.current;
      if (!doc || doc.blocks.length === 0) return;

      const bridgeStore = useBridgeStore.getState();
      const cellWidth = bridgeStore.capabilities?.cellCount || 40;
      const { nextState, activeTextWindow, blockChanged } = applyBrailleInputEvent({
        event: ev,
        blocks: doc.blocks,
        state: {
          blockIndex: blockIndexRef.current,
          windowOffset: brailleWindowOffsetRef.current,
          cellWidth,
          cursorOffset: brailleCursorOffsetRef.current,
        },
      });

      brailleWindowOffsetRef.current = nextState.windowOffset;
      brailleCursorOffsetRef.current = nextState.cursorOffset;

      if (blockChanged) {
        blockIndexRef.current = nextState.blockIndex;
        lineIndexRef.current = 0;
        rowIndexRef.current = 0;
        colIndexRef.current = 0;
        mathPathRef.current = [];
        sentenceIndexRef.current = 0;
        speechEngine.stop();
        readingRef.current = false;

        const block = doc.blocks[nextState.blockIndex];
        const unit = getUnitForBlock(block);
        setState((s) => ({
          ...s,
          currentBlockIndex: nextState.blockIndex,
          currentChunk: nextState.blockIndex,
          currentLineIndex: 0,
          currentRowIndex: 0,
          currentColIndex: 0,
          mathPath: [],
          activeUnit: unit,
          isReading: false,
          isPaused: true,
          currentSentenceIndex: 0,
        }));
        persistPosition(nextState.blockIndex);

        if (block) {
          const spoken = blockToSpokenText(block, {
            verbosity: verbosityRef.current,
            codeSpeechMode: codeSpeechModeRef.current,
          });
          announce(spoken, "polite");
          speechEngine.interrupt(spoken);

          if (bridgeStore.state === "ready") {
            const recMode =
              block.type === "code" ||
              block.type === "terminal_output" ||
              block.type === "math"
                ? "g1"
                : "g2";
            bridgeClient.sendBlock({
              id: block.id,
              type: block.type,
              text: activeTextWindow || block.text,
              sourceType: "reader",
              recommendedBrailleMode: recMode,
              tactileText: activeTextWindow || block.text,
            });
          }
        }
        return;
      }

      if (ev.type === "pan_left" || ev.type === "pan_right") {
        if (bridgeStore.state === "ready" && activeTextWindow) {
          bridgeClient.sendText(activeTextWindow);
        }
        if (activeTextWindow) {
          announce(`Braille window: ${activeTextWindow}`, "polite");
        }
      } else if (ev.type === "route_cursor") {
        const blockText = doc.blocks[nextState.blockIndex]?.text ?? "";
        const ch = blockText[nextState.cursorOffset] ?? "";
        announce(
          `Cursor routed to offset ${nextState.cursorOffset + 1}${ch ? `: ${ch}` : ""}`,
          "polite"
        );
      }
    });
  }, [announce, persistPosition]);

  // Cleanup
  useEffect(() => {
    return () => {
      readingRef.current = false;
      speechEngine.stop();
    };
  }, []);

  const currentSentences = useMemo(
    () => splitIntoSentences(docRef.current?.blocks[state.currentBlockIndex]?.text ?? state.chunks[state.currentChunk] ?? ""),
    [state.currentBlockIndex, state.currentChunk, state.chunks]
  );

  const activeMathBlock = state.document?.blocks[state.currentBlockIndex];
  const activeMathAst: MathNode | null = useMemo(() => {
    if (!activeMathBlock || activeMathBlock.type !== "math") return null;
    const raw = activeMathBlock.structure?.latex || activeMathBlock.text;
    return parseMathExpression(raw);
  }, [activeMathBlock]);

  const activeMathNode: MathNode | null = useMemo(() => {
    if (!activeMathAst) return null;
    return getMathNodeAtPath(activeMathAst, state.mathPath);
  }, [activeMathAst, state.mathPath]);

  const mathBreadcrumb = useMemo(() => {
    if (!activeMathAst) return "";
    return formatMathBreadcrumb(activeMathAst, state.mathPath);
  }, [activeMathAst, state.mathPath]);

  const canMathZoomIn = Boolean(activeMathAst && canMathAstZoomIn(activeMathAst, state.mathPath));
  const canMathStepOut = Boolean(activeMathAst && state.mathPath.length > 0);
  const hasMathPrevSibling = useMemo(() => {
    if (!activeMathAst || state.mathPath.length === 0) return false;
    return stepMathPrevSibling(activeMathAst, state.mathPath).moved;
  }, [activeMathAst, state.mathPath]);
  const hasMathNextSibling = useMemo(() => {
    if (!activeMathAst || state.mathPath.length === 0) return false;
    return stepMathNextSibling(activeMathAst, state.mathPath).moved;
  }, [activeMathAst, state.mathPath]);

  const announceMathStep = useCallback(
    (ast: MathNode, nextPath: number[], node: MathNode) => {
      const breadcrumb = formatMathBreadcrumb(ast, nextPath);
      const speech = mathNodeToSpeech(node);
      const msg = speech ? `${breadcrumb}: ${speech}` : breadcrumb;
      announce(msg, "polite");
      speechEngine.interrupt(msg);
      const bridgeStore = useBridgeStore.getState();
      if (bridgeStore.state === "ready") {
        bridgeClient.sendText(node.latex || speech || msg);
      }
    },
    [announce]
  );

  const getLiveMathAst = useCallback((): MathNode | null => {
    const doc = docRef.current;
    const block = doc?.blocks[blockIndexRef.current];
    if (!block || block.type !== "math") return null;
    return parseMathExpression(block.structure?.latex || block.text);
  }, []);

  const mathZoomIn = useCallback(() => {
    const ast = getLiveMathAst();
    if (!ast) return;
    const res = stepMathZoomIn(ast, mathPathRef.current);
    if (!res.moved) {
      announce("Leaf sub-expression reached. Step out to explore parent.", "polite");
      return;
    }
    mathPathRef.current = res.path;
    setState((s) => ({ ...s, mathPath: res.path }));
    announceMathStep(ast, res.path, res.node);
  }, [announce, announceMathStep, getLiveMathAst]);

  const mathStepOut = useCallback(() => {
    const ast = getLiveMathAst();
    if (!ast) return;
    const res = stepMathOut(ast, mathPathRef.current);
    if (!res.moved) {
      announce("Already at full math expression.", "polite");
      return;
    }
    mathPathRef.current = res.path;
    setState((s) => ({ ...s, mathPath: res.path }));
    announceMathStep(ast, res.path, res.node);
  }, [announce, announceMathStep, getLiveMathAst]);

  const mathNextSibling = useCallback(() => {
    const ast = getLiveMathAst();
    if (!ast) return;
    const res = stepMathNextSibling(ast, mathPathRef.current);
    if (!res.moved) {
      announce("End of sub-expression parts.", "polite");
      return;
    }
    mathPathRef.current = res.path;
    setState((s) => ({ ...s, mathPath: res.path }));
    announceMathStep(ast, res.path, res.node);
  }, [announce, announceMathStep, getLiveMathAst]);

  const mathPrevSibling = useCallback(() => {
    const ast = getLiveMathAst();
    if (!ast) return;
    const res = stepMathPrevSibling(ast, mathPathRef.current);
    if (!res.moved) {
      announce("Start of sub-expression parts.", "polite");
      return;
    }
    mathPathRef.current = res.path;
    setState((s) => ({ ...s, mathPath: res.path }));
    announceMathStep(ast, res.path, res.node);
  }, [announce, announceMathStep, getLiveMathAst]);

  const clearDocument = useCallback(() => {
    readingRef.current = false;
    overrideScreenReaderRef.current = false;
    consecutiveErrorsRef.current = 0;
    speechEngine.stop();
    docRef.current = null;
    blockIndexRef.current = 0;
    lineIndexRef.current = 0;
    rowIndexRef.current = 0;
    colIndexRef.current = 0;
    mathPathRef.current = [];
    sentenceModeRef.current = false;
    sentenceIndexRef.current = 0;
    currentUrlRef.current = "";
    setState(initialState);
  }, []);

  return {
    ...state,
    currentSentences,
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
    // Aliases for backward compatibility
    nextChunk: nextBlock,
    prevChunk: prevBlock,
    repeatChunk: repeatCurrent,
    restart,
    jumpToHeading,
    nextSentence,
    prevSentence,
    toggleSentenceMode,
    setVerbosity,
    setCodeSpeechMode,
  };
}

async function fetchArticleHtml(url: string): Promise<string> {
  const response = await fetch(API_READER_FETCH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `Could not load the page. Status: ${response.status}`);
  }

  const data = (await response.json()) as { html?: string };
  return data.html ?? "";
}
