/**
 * AccessibleBlockRenderer — Unified semantic block renderer for Reader.
 *
 * Implements Phase 5 Section 25 of isVision Production Engineering:
 * Specialised accessible block renderers for headings, paragraphs, code blocks
 * (with line numbers and indentation guides), terminal output, tables (with
 * active cell/row highlights), math expressions (with spoken previews and
 * braille hints), warnings, and spatial regions.
 */

import React, { useCallback } from "react";
import type {
  AccessibleBlock,
  AccessibleTableCell,
  AccessibleCodeLine,
  ReaderVerbosity,
  CodeSpeechMode,
} from "@/core/document/AccessibleDocument";
import {
  formatSpokenCodeLine,
  formatSpokenTableCell,
  formatSpokenMath,
} from "@/core/document/AccessibleDocument";

interface BlockRendererProps {
  block: AccessibleBlock;
  blockIndex: number;
  isActive: boolean;
  activeLineIndex?: number;
  activeRowIndex?: number;
  activeColIndex?: number;
  activeMathBreadcrumb?: string;
  activeMathSubLatex?: string;
  activeMathSubSpeech?: string;
  isMathZoomed?: boolean;
  verbosity?: ReaderVerbosity;
  codeSpeechMode?: CodeSpeechMode;
  onSelectBlock?: (index: number) => void;
}

export const AccessibleBlockRenderer = React.memo(function AccessibleBlockRenderer({
  block,
  blockIndex,
  isActive,
  activeLineIndex,
  activeRowIndex,
  activeColIndex,
  activeMathBreadcrumb,
  activeMathSubLatex,
  activeMathSubSpeech,
  isMathZoomed = false,
  verbosity = "standard",
  codeSpeechMode = "natural",
  onSelectBlock,
}: BlockRendererProps) {
  const handleSelect = useCallback(() => {
    onSelectBlock?.(blockIndex);
  }, [onSelectBlock, blockIndex]);

  const activeClass = isActive
    ? "reader-block reader-block-active border-l-4 border-l-amber-400 ring-2 ring-amber-400/90 bg-amber-500/10 rounded-xl transition-colors"
    : "reader-block";
  const blockDataAttrs = {
    "data-reader-block": "true",
    "data-reader-active": isActive ? "true" : "false",
  } as const;

  switch (block.type) {
    case "heading": {
      const level = Math.min(6, Math.max(1, block.structure?.level ?? 1));
      const HeadingTag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      const sizeClasses: Record<number, string> = {
        1: "text-[1.6em] font-bold mt-6 mb-3 text-stone-50 tracking-tight leading-snug",
        2: "text-[1.35em] font-bold mt-5 mb-2.5 text-stone-50 tracking-tight leading-snug",
        3: "text-[1.15em] font-semibold mt-4 mb-2 text-stone-100 leading-snug",
        4: "text-[1.05em] font-semibold mt-3 mb-1.5 text-stone-100 leading-snug",
        5: "text-[1em] font-semibold mt-2 mb-1 text-stone-200 leading-snug",
        6: "text-[0.95em] font-semibold mt-2 mb-1 text-stone-300 leading-snug",
      };

      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`group py-1 px-2 my-1 cursor-pointer ${activeClass}`}
          onClick={handleSelect}
          data-testid={`heading-block-${level}`}
        >
          <HeadingTag className={`${sizeClasses[level]} m-0`}>
            {block.text}
          </HeadingTag>
        </div>
      );
    }

    case "code": {
      const rawCode = block.structure?.rawCode ?? block.text;
      const codeLines: AccessibleCodeLine[] =
        block.structure?.codeLines ??
        rawCode.split("\n").map((line, i) => ({
          line: i + 1,
          indentation: Math.floor((line.match(/^(\s*)/)?.[1]?.length ?? 0) / 4),
          text: line.trim(),
        }));
      const lang = block.language || "code";

      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-4 rounded-xl border border-surface-border bg-surface-0 p-3.5 overflow-hidden cursor-pointer ${activeClass}`}
          onClick={handleSelect}
          data-testid="code-block"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-surface-border text-xs text-stone-300">
            <span className="font-mono font-semibold text-amber-300 uppercase tracking-wider">
              {lang}
            </span>
            <span className="text-[11px] text-stone-400">
              {codeLines.length} lines · Grade 1 Computer Braille
            </span>
          </div>

          <div className="font-mono text-[0.85em] overflow-x-auto leading-relaxed">
            {codeLines.map((lineObj, idx) => {
              const isLineActive = isActive && activeLineIndex === idx;
              return (
                <div
                  key={idx}
                  className={`flex items-start gap-3 px-2 py-0.5 rounded transition-colors ${
                    isLineActive
                      ? "bg-surface-3 border-l-2 border-amber-400 text-white font-medium"
                      : "hover:bg-surface-2/40 text-stone-200"
                  }`}
                  aria-label={formatSpokenCodeLine(lineObj, codeSpeechMode, verbosity)}
                >
                  <span
                    className="w-7 text-right select-none text-stone-500 text-[0.85em] pt-0.5"
                    aria-hidden="true"
                  >
                    {lineObj.line}
                  </span>
                  <div
                    className="flex-1 whitespace-pre"
                    style={{ paddingLeft: `${lineObj.indentation * 16}px` }}
                  >
                    {lineObj.text || " "}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case "terminal_output": {
      const rawCode = block.structure?.rawCode ?? block.text;
      const lines = rawCode.split("\n");

      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-4 rounded-xl border border-surface-border bg-surface-0 p-4 font-mono text-[0.85em] text-emerald-300 overflow-hidden cursor-pointer ${activeClass}`}
          onClick={handleSelect}
          data-testid="terminal-block"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-surface-border text-xs text-stone-300">
            <span>Terminal Output</span>
            <span className="text-[11px] text-stone-400">Raw Text · Exact Punctuation</span>
          </div>
          <pre className="overflow-x-auto leading-relaxed">
            <samp>
              {lines.map((l, i) => (
                <div key={i} className="whitespace-pre">
                  {l}
                </div>
              ))}
            </samp>
          </pre>
        </div>
      );
    }

    case "table": {
      const caption = block.structure?.caption;
      const headers = block.structure?.headers ?? [];
      const rows = block.structure?.rows ?? [];
      const cells: AccessibleTableCell[][] = block.structure?.cells ?? [];
      const totalRows = rows.length;
      const totalCols = headers.length || (rows[0] ? rows[0].length : 0);

      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-4 rounded-xl border border-surface-border bg-surface-1 p-3 overflow-x-auto cursor-pointer ${activeClass}`}
          onClick={handleSelect}
          data-testid="table-block"
        >
          <table className="w-full text-left text-[0.9em] border-collapse">
            {caption && (
              <caption className="text-left font-semibold text-amber-300 pb-2 text-[1em]">
                {caption}
              </caption>
            )}
            {headers.length > 0 && (
              <thead>
                <tr className="border-b border-surface-border bg-surface-2/60">
                  {headers.map((h, colIdx) => (
                    <th
                      key={colIdx}
                      scope="col"
                      className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-stone-200"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className={`border-b border-surface-border/60 transition-colors ${
                    isActive && activeRowIndex === rIdx ? "bg-surface-2" : "hover:bg-surface-2/40"
                  }`}
                >
                  {row.map((cellText, cIdx) => {
                    const isCellActive =
                      isActive && activeRowIndex === rIdx && activeColIndex === cIdx;
                    const cellObj: AccessibleTableCell =
                      cells[rIdx]?.[cIdx] ?? {
                        text: cellText,
                        rowIndex: rIdx,
                        colIndex: cIdx,
                        header: headers[cIdx],
                      };

                    return (
                      <td
                        key={cIdx}
                        className={`px-3 py-2 transition-colors ${
                          isCellActive
                            ? "bg-surface-3 text-amber-200 font-semibold ring-2 ring-primary-400 rounded"
                            : "text-stone-200"
                        }`}
                        role="gridcell"
                        aria-label={formatSpokenTableCell(cellObj, totalRows, totalCols, verbosity)}
                      >
                        {cellText}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    case "math": {
      const latex = block.structure?.latex;
      const spokenMath = block.structure?.spokenMath || formatSpokenMath(latex || block.text);

      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-3 p-4 rounded-xl border border-surface-border bg-surface-2 text-center cursor-pointer ${activeClass}`}
          onClick={handleSelect}
          data-testid="math-block"
        >
          <div className="flex items-center justify-between text-xs text-stone-300 mb-2">
            <span className="font-mono text-amber-300 font-semibold uppercase tracking-wider">
              Math expression
            </span>
            <span className="text-[11px] bg-surface-3 px-2 py-0.5 rounded text-stone-300 border border-surface-border">
              Grade 1 Braille (Experimental)
            </span>
          </div>

          <div
            role="math"
            aria-label={spokenMath}
            className="text-[1.1em] font-mono font-bold text-stone-50 py-2 tracking-wide"
          >
            {block.text}
          </div>

          <div className="text-xs text-stone-300 border-t border-surface-border/60 pt-2 mt-2 text-left italic">
            Spoken: {spokenMath}
          </div>

          {isActive && isMathZoomed && (
            <div
              className="mt-3 rounded-lg border border-amber-400/50 bg-surface-1 p-2.5 text-left"
              data-testid="math-active-subexpression"
            >
              <div className="text-xs font-semibold text-amber-200">
                {activeMathBreadcrumb}
              </div>
              {activeMathSubLatex && (
                <div className="mt-1 font-mono text-sm text-stone-50">
                  {activeMathSubLatex}
                </div>
              )}
              {activeMathSubSpeech && (
                <div className="mt-0.5 text-xs text-stone-200">
                  {activeMathSubSpeech}
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    case "warning": {
      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          role="alert"
          className={`my-3 p-4 rounded-xl border-l-4 border-amber-400 bg-amber-950/35 text-amber-100 cursor-pointer ${activeClass}`}
          onClick={handleSelect}
          data-testid="warning-block"
        >
          <div className="font-semibold mb-1 text-amber-200 text-xs uppercase tracking-wider">
            Important Scene Notice
          </div>
          <p className="text-[0.95em] m-0 leading-relaxed">{block.text}</p>
        </div>
      );
    }

    case "list": {
      const items = block.structure?.items ?? [block.text];
      const isOrdered = Boolean(block.structure?.ordered);
      const ListTag = isOrdered ? "ol" : "ul";

      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-3 py-1 px-2 cursor-pointer ${activeClass}`}
          onClick={handleSelect}
        >
          <ListTag
            className={`space-y-1.5 pl-6 ${
              isOrdered ? "list-decimal" : "list-disc"
            } text-stone-200 text-[1em] leading-relaxed`}
          >
            {items.map((item, idx) => (
              <li key={idx} className="pl-1">
                {item}
              </li>
            ))}
          </ListTag>
        </div>
      );
    }

    case "quote": {
      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-3 py-1 px-2 cursor-pointer ${activeClass}`}
          onClick={handleSelect}
        >
          <blockquote className="border-l-4 border-amber-400/70 bg-surface-2/40 rounded-r-xl p-3 text-stone-200 italic text-[1em] leading-relaxed">
            "{block.text}"
          </blockquote>
        </div>
      );
    }

    case "spatial_region": {
      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-2 p-3 rounded-xl border border-surface-border bg-surface-2 text-stone-200 flex items-center gap-2 cursor-pointer ${activeClass}`}
          onClick={handleSelect}
        >
          <span className="px-2 py-0.5 rounded text-xs font-semibold uppercase bg-surface-3 text-stone-200 border border-surface-border">
            Layout Region
          </span>
          <span className="text-[0.95em] font-medium">{block.text}</span>
        </div>
      );
    }

    case "image_description": {
      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-3 p-3.5 rounded-xl border border-surface-border bg-surface-2 text-stone-200 cursor-pointer ${activeClass}`}
          onClick={handleSelect}
        >
          <span className="inline-block text-xs font-semibold uppercase tracking-wider text-amber-300 mb-1">
            Visual Overview
          </span>
          <p className="text-[1em] text-stone-100 m-0 leading-relaxed">{block.text}</p>
        </div>
      );
    }

    case "paragraph":
    default: {
      return (
        <div
          id={block.id}
          {...blockDataAttrs}
          className={`my-2.5 py-1 px-2 cursor-pointer ${activeClass}`}
          onClick={handleSelect}
          data-testid="paragraph-block"
        >
          <p className="text-[1em] text-stone-100 m-0 leading-relaxed">{block.text}</p>
        </div>
      );
    }
  }
});
