/**
 * OcrDocumentSurface — Interactive spatial layout explorer for captured OCR documents.
 *
 * Maps normalized [0..1] text line bounding boxes onto a touch/pointer and
 * keyboard-accessible canvas:
 * - Touch / pointer drag across regions triggers distinct boundary earcons
 *   (enter/leave), haptic pulses, stereo spatial audio cues, and polite
 *   screen-reader announcements (respecting `screenReaderMode`).
 * - Full keyboard parity via ArrowUp / ArrowDown / ArrowLeft / ArrowRight,
 *   Home / End, and Enter / Space.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type TouchEvent,
} from "react";
import type { OcrLineBox } from "@/core/ai/offlineOcrProvider";
import type { CapturedOcrLayout } from "@/core/document/ocrLayoutSession";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { normalizeForSpeech } from "@/core/a11y/speechTextNormalizer";
import { earcons } from "@/core/audio/Earcons";
import { spatialAudio } from "@/core/audio/SpatialAudio";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { hapticEngine } from "@/core/haptics/HapticEngine";
import { useSettingsStore } from "@/core/store/settingsStore";

interface OcrDocumentSurfaceProps {
  layout: CapturedOcrLayout;
  compact?: boolean;
}

function describeSpatialPosition(line: OcrLineBox): string {
  const cx = (line.x0 + line.x1) / 2;
  const cy = (line.y0 + line.y1) / 2;
  const vertical = cy < 0.33 ? "top" : cy > 0.67 ? "bottom" : "middle";
  const horizontal = cx < 0.35 ? "left" : cx > 0.65 ? "right" : "center";
  return `${vertical}-${horizontal}`;
}

function findRegionAtPoint(
  lines: OcrLineBox[],
  nx: number,
  ny: number
): number | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (nx >= line.x0 && nx <= line.x1 && ny >= line.y0 && ny <= line.y1) {
      return i;
    }
  }
  return null;
}

const DWELL_MS = 180;
const DEAD_ZONE_PADDING = 0.008;

function isWithinRegionWithPadding(
  line: OcrLineBox,
  nx: number,
  ny: number,
  padding: number
): boolean {
  return (
    nx >= line.x0 - padding &&
    nx <= line.x1 + padding &&
    ny >= line.y0 - padding &&
    ny <= line.y1 + padding
  );
}

function findNextHorizontalRegion(
  lines: OcrLineBox[],
  currentIdx: number,
  direction: "left" | "right"
): number {
  if (lines.length === 0) return 0;
  const current = lines[currentIdx];
  if (!current) return 0;

  const curCx = (current.x0 + current.x1) / 2;
  const curCy = (current.y0 + current.y1) / 2;

  let bestSameRowIdx: number | null = null;
  let bestSameRowDist = Number.POSITIVE_INFINITY;

  for (let i = 0; i < lines.length; i++) {
    if (i === currentIdx) continue;
    const candidate = lines[i]!;
    const candCx = (candidate.x0 + candidate.x1) / 2;
    const candCy = (candidate.y0 + candidate.y1) / 2;

    if (Math.abs(candCy - curCy) <= 0.08) {
      const deltaX = direction === "right" ? candCx - curCx : curCx - candCx;
      if (deltaX > 0.01 && deltaX < bestSameRowDist) {
        bestSameRowDist = deltaX;
        bestSameRowIdx = i;
      }
    }
  }

  if (bestSameRowIdx !== null) return bestSameRowIdx;

  return direction === "right"
    ? Math.min(lines.length - 1, currentIdx + 1)
    : Math.max(0, currentIdx - 1);
}

export function OcrDocumentSurface({ layout, compact = false }: OcrDocumentSurfaceProps) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const cachedRectRef = useRef<DOMRect | null>(null);
  const activeIndexRef = useRef<number | null>(null);
  const lastMoveAtRef = useRef(0);
  const dwellTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingTargetRef = useRef<number | "blank" | null>(null);

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [statusText, setStatusText] = useState<string>(
    layout.lines.length > 0
      ? `${layout.title}: ${layout.lines.length} spatial text regions detected. Drag across the document or focus and use arrow keys.`
      : "No spatial text regions detected in this capture."
  );

  const announce = useAnnounce();
  const hapticEnabled = useSettingsStore((s) => s.hapticEnabled);
  const spatialAudioEnabled = useSettingsStore((s) => s.spatialAudioEnabled);

  const updateCachedRect = useCallback(() => {
    cachedRectRef.current = surfaceRef.current?.getBoundingClientRect() ?? null;
  }, []);

  useEffect(() => {
    updateCachedRect();
    const surface = surfaceRef.current;
    const observer =
      typeof ResizeObserver !== "undefined" && surface
        ? new ResizeObserver(() => updateCachedRect())
        : null;
    if (observer && surface) {
      observer.observe(surface);
    }
    window.addEventListener("resize", updateCachedRect, { passive: true });
    window.addEventListener("scroll", updateCachedRect, { passive: true, capture: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateCachedRect);
      window.removeEventListener("scroll", updateCachedRect, true);
    };
  }, [updateCachedRect, layout, compact]);

  useEffect(() => {
    clearTimeout(dwellTimerRef.current);
    pendingTargetRef.current = null;
    activeIndexRef.current = null;
    setActiveIndex(null);
    setStatusText(
      layout.lines.length > 0
        ? `${layout.title}: ${layout.lines.length} spatial text regions detected. Drag across the document or focus and use arrow keys.`
        : "No spatial text regions detected in this capture."
    );
    return () => {
      clearTimeout(dwellTimerRef.current);
    };
  }, [layout]);

  const speakIfAllowed = useCallback((text: string) => {
    if (!useSettingsStore.getState().screenReaderMode) {
      speechEngine.interrupt(text);
    }
  }, []);

  const activateRegion = useCallback(
    (index: number, forceRepeat = false) => {
      const line = layout.lines[index];
      if (!line) return;
      if (!forceRepeat && activeIndexRef.current === index) return;

      activeIndexRef.current = index;
      setActiveIndex(index);

      const cleanLineText = normalizeForSpeech(line.text) || line.text;
      const posLabel = describeSpatialPosition(line);
      const lineAnnouncement = `Line ${index + 1} of ${layout.lines.length} (${posLabel}): ${cleanLineText}`;
      setStatusText(lineAnnouncement);

      earcons.boundaryEnter();
      if (hapticEnabled) {
        hapticEngine.vibrateBoundary();
      }
      if (spatialAudioEnabled) {
        const centerX = (line.x0 + line.x1) / 2;
        const centerY = (line.y0 + line.y1) / 2;
        spatialAudio.playAtPosition(centerX * 1000, centerY * 1000, 1000, 1000, "text");
      }

      announce(lineAnnouncement, "polite");
      speakIfAllowed(cleanLineText);
    },
    [announce, hapticEnabled, layout.lines, spatialAudioEnabled, speakIfAllowed]
  );

  const leaveRegionToBlank = useCallback(() => {
    if (activeIndexRef.current === null) return;
    activeIndexRef.current = null;
    setActiveIndex(null);
    earcons.boundaryLeave();
    if (hapticEnabled) {
      hapticEngine.vibrateMove();
    }
    const msg = "Blank document area";
    setStatusText(msg);
    announce(msg, "polite");
  }, [announce, hapticEnabled]);

  const exploreViewportPoint = useCallback(
    (clientX: number, clientY: number, immediate = false) => {
      const now = Date.now();
      if (!immediate && now - lastMoveAtRef.current < 40) return;
      lastMoveAtRef.current = now;

      const surface = surfaceRef.current;
      if (!surface || layout.lines.length === 0) return;

      let rect = cachedRectRef.current;
      if (!rect) {
        rect = surface.getBoundingClientRect();
        cachedRectRef.current = rect;
      }
      if (rect.width <= 0 || rect.height <= 0) return;

      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;

      let hit = findRegionAtPoint(layout.lines, nx, ny);

      // Spatial dead-zone padding around the active region prevents border jitter
      if (hit === null && activeIndexRef.current !== null) {
        const activeLine = layout.lines[activeIndexRef.current];
        if (
          activeLine &&
          isWithinRegionWithPadding(activeLine, nx, ny, DEAD_ZONE_PADDING)
        ) {
          hit = activeIndexRef.current;
        }
      }

      const target: number | "blank" = hit !== null ? hit : "blank";
      const current: number | "blank" =
        activeIndexRef.current !== null ? activeIndexRef.current : "blank";

      if (target === current) {
        clearTimeout(dwellTimerRef.current);
        pendingTargetRef.current = null;
        return;
      }

      if (immediate) {
        clearTimeout(dwellTimerRef.current);
        pendingTargetRef.current = null;
        if (hit !== null) {
          activateRegion(hit);
        } else {
          leaveRegionToBlank();
        }
        return;
      }

      if (pendingTargetRef.current === target) {
        return;
      }

      clearTimeout(dwellTimerRef.current);
      pendingTargetRef.current = target;
      dwellTimerRef.current = setTimeout(() => {
        pendingTargetRef.current = null;
        if (typeof target === "number") {
          activateRegion(target);
        } else {
          leaveRegionToBlank();
        }
      }, DWELL_MS);
    },
    [activateRegion, layout.lines, leaveRegionToBlank]
  );

  const handlePointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      updateCachedRect();
      exploreViewportPoint(e.clientX, e.clientY, true);
    },
    [exploreViewportPoint, updateCachedRect]
  );

  const handlePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      // Never emit live-region updates or speech on passive pointer hover
      if (e.buttons === 0 && e.pointerType === "mouse") return;
      exploreViewportPoint(e.clientX, e.clientY, false);
    },
    [exploreViewportPoint]
  );

  const handlePointerLeave = useCallback(() => {
    clearTimeout(dwellTimerRef.current);
    pendingTargetRef.current = null;
    if (activeIndexRef.current !== null) {
      earcons.boundaryLeave();
      activeIndexRef.current = null;
      setActiveIndex(null);
    }
  }, []);

  const handleTouchStart = useCallback(
    (e: TouchEvent<HTMLDivElement>) => {
      updateCachedRect();
      const touch = e.touches[0];
      if (touch) {
        exploreViewportPoint(touch.clientX, touch.clientY, true);
      }
    },
    [exploreViewportPoint, updateCachedRect]
  );

  const handleTouchMove = useCallback(
    (e: TouchEvent<HTMLDivElement>) => {
      const touch = e.touches[0];
      if (touch) {
        exploreViewportPoint(touch.clientX, touch.clientY, false);
      }
    },
    [exploreViewportPoint]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (layout.lines.length === 0) return;
      const cur = activeIndexRef.current;

      switch (e.key) {
        case "ArrowDown": {
          e.preventDefault();
          const next = cur === null ? 0 : Math.min(layout.lines.length - 1, cur + 1);
          activateRegion(next, cur === next);
          break;
        }
        case "ArrowUp": {
          e.preventDefault();
          const prev = cur === null ? layout.lines.length - 1 : Math.max(0, cur - 1);
          activateRegion(prev, cur === prev);
          break;
        }
        case "ArrowRight": {
          e.preventDefault();
          const next =
            cur === null ? 0 : findNextHorizontalRegion(layout.lines, cur, "right");
          activateRegion(next, cur === next);
          break;
        }
        case "ArrowLeft": {
          e.preventDefault();
          const prev =
            cur === null
              ? layout.lines.length - 1
              : findNextHorizontalRegion(layout.lines, cur, "left");
          activateRegion(prev, cur === prev);
          break;
        }
        case "Home": {
          e.preventDefault();
          activateRegion(0, true);
          break;
        }
        case "End": {
          e.preventDefault();
          activateRegion(layout.lines.length - 1, true);
          break;
        }
        case "Enter":
        case " ": {
          e.preventDefault();
          const target = cur ?? 0;
          activateRegion(target, true);
          break;
        }
      }
    },
    [activateRegion, layout.lines]
  );

  return (
    <div className="space-y-3" data-testid="ocr-document-explorer">
      <p id="ocr-explorer-instructions" className="text-xs text-stone-300 leading-relaxed">
        Slide a finger or pointer over the captured document, or focus the layout surface and use{" "}
        <span className="font-mono text-primary-300">ArrowUp</span>,{" "}
        <span className="font-mono text-primary-300">ArrowDown</span>,{" "}
        <span className="font-mono text-primary-300">ArrowLeft</span>, and{" "}
        <span className="font-mono text-primary-300">ArrowRight</span> to step through detected lines with spatial audio and haptics.
      </p>

      <div
        role="status"
        aria-live="off"
        data-testid="ocr-explorer-status"
        className="rounded-xl px-3 py-2 bg-primary-950/50 border border-primary-400/40 text-sm text-primary-100 font-medium"
      >
        {statusText}
      </div>

      <div
        ref={surfaceRef}
        role="region"
        tabIndex={0}
        aria-label={`Captured document spatial layout explorer for ${layout.title}. ${layout.lines.length} text regions.`}
        aria-describedby="ocr-explorer-instructions"
        data-testid="ocr-touch-surface"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onKeyDown={handleKeyDown}
        className={`relative w-full ${
          compact ? "min-h-[260px]" : "min-h-[340px]"
        } aspect-[4/3] rounded-2xl bg-surface-0 border-2 border-surface-border touch-none select-none overflow-hidden cursor-crosshair focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400`}
      >
        {layout.lines.map((line, idx) => {
          const isActive = activeIndex === idx;
          const widthPct = Math.max(4, (line.x1 - line.x0) * 100);
          const heightPct = Math.max(4, (line.y1 - line.y0) * 100);
          return (
            <div
              key={line.id}
              data-testid={`ocr-region-${idx}`}
              data-active={isActive ? "true" : "false"}
              style={{
                left: `${line.x0 * 100}%`,
                top: `${line.y0 * 100}%`,
                width: `${widthPct}%`,
                height: `${heightPct}%`,
              }}
              className={`absolute rounded-lg px-2 py-1 flex items-center overflow-hidden border transition-colors ${
                isActive
                  ? "bg-primary-900/80 border-primary-300 text-white ring-2 ring-primary-300 z-10"
                  : "bg-surface-2/90 border-stone-600 text-stone-100 hover:border-primary-400/70"
              }`}
            >
              <span className="text-xs sm:text-sm font-medium truncate">
                {line.text}
              </span>
            </div>
          );
        })}

        {layout.lines.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-stone-400">
            No spatial bounding boxes were returned for this capture.
          </div>
        )}
      </div>
    </div>
  );
}
