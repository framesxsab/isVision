/**
 * HighStakesSummaryPanel — Accessible Clinical / Medication / Receipt Summary UI.
 *
 * Renders an expandable "Clinical / High-Stakes Summary" view with explicit
 * pharmacist/clinician verification banners, priority Key Highlights, and
 * one-click export to `.brf` (NABCC Braille Ready Format) or clean plain text.
 */

import { useEffect, useState } from "react";
import {
  downloadStructuredSummaryText,
  exportStructuredSummaryToBrf,
  formatStructuredSummaryPlainText,
  type HighStakesDocumentKind,
  type StructuredExtractionResult,
} from "@/core/document/structuredExtractors";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { formatFilenameForSpeech } from "@/core/a11y/speechTextNormalizer";
import { speechEngine } from "@/core/audio/SpeechEngine";
import { useSettingsStore } from "@/core/store/settingsStore";

interface HighStakesSummaryPanelProps {
  extraction: StructuredExtractionResult;
  title?: string;
  isOpen: boolean;
  onToggle: () => void;
  showHighlightsPinnedToggle?: boolean;
  highlightsPinned?: boolean;
  onTogglePinHighlights?: () => void;
  onDismiss?: () => void;
}

const KIND_BADGE_LABELS: Record<HighStakesDocumentKind, string> = {
  medication: "Prescription / Medication",
  clinical_lab: "Clinical / Lab",
  receipt: "Receipt / Invoice",
  none: "Standard Text",
};

export function HighStakesSummaryPanel({
  extraction,
  title,
  isOpen,
  onToggle,
  showHighlightsPinnedToggle = false,
  highlightsPinned = false,
  onTogglePinHighlights,
  onDismiss,
}: HighStakesSummaryPanelProps) {
  const announce = useAnnounce();
  const [exportStatus, setExportStatus] = useState("");
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  const [localDismissed, setLocalDismissed] = useState(false);

  useEffect(() => {
    setShowAllWarnings(false);
    setLocalDismissed(false);
  }, [extraction.kind, extraction.highlights.length, extraction.title]);

  if (localDismissed) {
    return null;
  }

  const hasHighlights = extraction.kind !== "none" && extraction.highlights.length > 0;
  const badgeLabel = KIND_BADGE_LABELS[extraction.kind];
  const warningHighlights = extraction.highlights.filter((h) => h.flag === "warning");
  const otherHighlights = extraction.highlights.filter((h) => h.flag !== "warning");
  const hiddenWarningCount = Math.max(0, warningHighlights.length - 3);
  const visibleWarnings = showAllWarnings
    ? warningHighlights
    : warningHighlights.slice(0, 3);
  const visibleHighlights = [...visibleWarnings, ...otherHighlights];

  const handleDismiss = () => {
    setLocalDismissed(true);
    announce("High-stakes summary dismissed.", "polite");
    onDismiss?.();
  };

  const handleExportBrf = () => {
    const result = exportStructuredSummaryToBrf(extraction, {
      title: title || extraction.title,
    });
    const spokenName = formatFilenameForSpeech(result.filename);
    const msg = `Exported Braille summary ${spokenName}, ${result.lineCount} lines.`;
    setExportStatus(msg);
    announce(msg, "polite");
    if (!useSettingsStore.getState().screenReaderMode) {
      speechEngine.interrupt(msg);
    }
  };

  const handleExportTxt = () => {
    const result = downloadStructuredSummaryText(
      extraction,
      title || extraction.title
    );
    const spokenName = formatFilenameForSpeech(result.filename);
    const msg = `Exported plain-text summary ${spokenName}.`;
    setExportStatus(msg);
    announce(msg, "polite");
    if (!useSettingsStore.getState().screenReaderMode) {
      speechEngine.interrupt(msg);
    }
  };

  const handleCopyTxt = async () => {
    const text = formatStructuredSummaryPlainText(extraction);
    try {
      await navigator.clipboard.writeText(text);
      const msg = "Copied high-stakes summary to clipboard.";
      setExportStatus(msg);
      announce(msg, "polite");
      if (!useSettingsStore.getState().screenReaderMode) {
        speechEngine.interrupt(msg);
      }
    } catch {
      const msg = "Could not copy summary. Clipboard access is blocked.";
      setExportStatus(msg);
      announce(msg, "polite");
    }
  };

  return (
    <section
      aria-label="Clinical and high-stakes summary"
      className="rounded-xl border border-surface-border bg-surface-1 p-3 my-3"
      data-testid="high-stakes-summary-section"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isOpen}
          aria-label={`Clinical and high-stakes summary, ${badgeLabel}`}
          data-testid="clinical-summary-toggle"
          className="min-h-touch flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
        >
          <span>Clinical / High-Stakes Summary</span>
          <span
            aria-hidden="true"
            className="text-xs font-medium px-2 py-0.5 rounded-full bg-primary-900/70 text-primary-200 border border-primary-400/40"
          >
            {badgeLabel}
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {showHighlightsPinnedToggle && hasHighlights && onTogglePinHighlights && (
            <button
              type="button"
              onClick={onTogglePinHighlights}
              aria-pressed={highlightsPinned}
              data-testid="pin-highlights-toggle"
              className={`min-h-touch px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 ${
                highlightsPinned
                  ? "bg-primary-800 border-primary-400 text-white"
                  : "bg-surface-2 border-surface-border text-stone-200 hover:bg-surface-3"
              }`}
            >
              {highlightsPinned ? "Highlights Pinned at Top" : "Pin Key Highlights to Top"}
            </button>
          )}

          {hasHighlights && (
            <button
              type="button"
              onClick={handleDismiss}
              data-testid="high-stakes-dismiss"
              aria-label={
                extraction.kind === "medication" || extraction.kind === "clinical_lab"
                  ? "Dismiss summary — not a medical document"
                  : "Dismiss summary"
              }
              className="min-h-touch px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-2 hover:bg-surface-3 text-stone-200 border border-surface-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
            >
              {extraction.kind === "medication" || extraction.kind === "clinical_lab"
                ? "Not a medical document"
                : "Dismiss summary"}
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <div className="mt-3 pt-3 border-t border-surface-border space-y-3">
          {(extraction.safetyBanner || extraction.lowConfidenceWarning) && (
            <div
              role="note"
              aria-label="Safety verification notice"
              data-testid="high-stakes-safety-banner"
              className="p-3 rounded-lg border-l-4 border-amber-400 bg-amber-950/60 text-amber-100 text-xs sm:text-sm leading-relaxed space-y-1"
            >
              {extraction.lowConfidenceWarning && (
                <p>
                  <strong>Low OCR Confidence:</strong> {extraction.lowConfidenceWarning}
                </p>
              )}
              {extraction.safetyBanner && <p>{extraction.safetyBanner}</p>}
            </div>
          )}

          {hasHighlights ? (
            <>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-300 mb-2">
                  Key Highlights — {extraction.title}
                </h3>
                <ul
                  className="space-y-1.5"
                  data-testid="high-stakes-highlights"
                  aria-label="Extracted high-stakes fields"
                >
                  {visibleHighlights.map((field, idx) => (
                    <li
                      key={`${field.label}-${idx}`}
                      className={`rounded-lg px-3 py-2 text-sm border ${
                        field.flag === "warning" || field.flag === "out_of_range"
                          ? "bg-amber-950/40 border-amber-500/50 text-amber-100"
                          : "bg-surface-2 border-surface-border text-stone-100"
                      }`}
                    >
                      <span className="font-semibold text-primary-200">
                        {field.label}:
                      </span>{" "}
                      <span>{field.value}</span>
                    </li>
                  ))}
                </ul>
                {hiddenWarningCount > 0 || (showAllWarnings && warningHighlights.length > 3) ? (
                  <button
                    type="button"
                    onClick={() => setShowAllWarnings((prev) => !prev)}
                    aria-expanded={showAllWarnings}
                    data-testid="high-stakes-toggle-warnings"
                    className="mt-2 min-h-touch px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-2 hover:bg-surface-3 text-amber-200 border border-amber-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
                  >
                    {showAllWarnings
                      ? "Show fewer warnings"
                      : `Show all ${warningHighlights.length} warnings`}
                  </button>
                ) : null}
              </div>

              <div
                className="flex flex-wrap gap-2 pt-1"
                role="group"
                aria-label="Export clinical or high-stakes summary"
              >
                <button
                  type="button"
                  onClick={handleExportBrf}
                  data-testid="export-summary-brf"
                  className="min-h-touch px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-primary-800 hover:bg-primary-700 text-white border border-primary-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
                >
                  Export .brf Summary
                </button>
                <button
                  type="button"
                  onClick={handleExportTxt}
                  data-testid="export-summary-txt"
                  className="min-h-touch px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
                >
                  Export Plain Text (.txt)
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyTxt()}
                  data-testid="copy-summary-txt"
                  className="min-h-touch px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 transition-colors"
                >
                  Copy Summary
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs sm:text-sm text-stone-300" data-testid="high-stakes-empty">
              No medication label, lab summary table, or receipt patterns detected in this text.
            </p>
          )}

          {exportStatus && (
            <p
              role="status"
              aria-live="polite"
              data-testid="high-stakes-export-status"
              className="text-xs text-emerald-300"
            >
              {exportStatus}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
