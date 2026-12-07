/**
 * AccessibleBlockRenderer — Unified semantic block renderer for Reader.
 *
 * Implements Phase 5 Section 25 of isVision Production Engineering:
 * Specialised accessible block renderers for headings, paragraphs, code blocks
 * (with line numbers and indentation guides), terminal output, tables (with
 * active cell/row highlights), math expressions (with spoken previews and
 * braille hints), warnings, and spatial regions.
 */

import React from "react";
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
  onSelectBlock?: () => void;
}

export const AccessibleBlockRenderer: React.FC<BlockRendererProps> = ({
  block,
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
}) => {
  const activeClass = isActive
    ? "ring-2 ring-primary-400 bg-surface-2/40 rounded-xl transition-all"
    : "";

  switch (block.type) {
    case "heading": {
      const level = Math.min(6, Math.max(1, block.structure?.level ?? 1));
      const HeadingTag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      const sizeClasses: Record<number, string> = {
        1: "text-2xl font-black mt-6 mb-3 text-white",
        2: "text-xl font-bold mt-5 mb-2.5 text-white",
        3: "text-lg font-bold mt-4 mb-2 text-stone-100",
        4: "text-base font-semibold mt-3 mb-1.5 text-stone-200",
        5: "text-sm font-semibold mt-2 mb-1 text-stone-300",
        6: "text-xs font-semibold mt-2 mb-1 text-stone-400",
      };

      return (
        <div
          id={block.id}
          className={`group py-1 px-2 my-1 cursor-pointer ${activeClass}`}
          onClick={onSelectBlock}
          data-testid={`heading-block-${level}`}
        >
          <div className="flex items-center gap-2">
            <span
              className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-primary-950/80 text-primary-300 border border-primary-800/60 select-none"
              aria-hidden="true"
            >
              H{level}
            </span>
            <HeadingTag className={`${sizeClasses[level]} m-0 flex-1`}>
              {block.text}
            </HeadingTag>
          </div>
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
          className={`my-4 rounded-xl border border-surface-border bg-gray-950 p-3 overflow-hidden cursor-pointer ${activeClass}`}
          onClick={onSelectBlock}
          data-testid="code-block"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-800 text-xs text-stone-400">
            <span className="font-mono font-semibold text-primary-400 uppercase tracking-wider">
              {lang}
            </span>
            <span className="text-[11px]">
              {codeLines.length} lines • Grade 1 Computer Braille
            </span>
          </div>

          <div className="font-mono text-xs sm:text-sm overflow-x-auto leading-relaxed">
            {codeLines.map((lineObj, idx) => {
              const isLineActive = isActive && activeLineIndex === idx;
              return (
                <div
                  key={idx}
                  className={`flex items-start gap-3 px-2 py-0.5 rounded transition-colors ${
                    isLineActive
                      ? "bg-primary-950/80 border-l-2 border-primary-400 text-white font-medium"
                      : "hover:bg-surface-2/30 text-stone-300"
                  }`}
                  aria-label={formatSpokenCodeLine(lineObj, codeSpeechMode, verbosity)}
                >
                  <span
                    className="w-7 text-right select-none text-stone-600 text-[11px] pt-0.5"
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
          className={`my-4 rounded-xl border border-emerald-900/60 bg-black p-4 font-mono text-xs sm:text-sm text-emerald-400 shadow-inner overflow-hidden ${activeClass}`}
          onClick={onSelectBlock}
          data-testid="terminal-block"
        >
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-emerald-900/40 text-xs text-emerald-600">
            <span>Terminal Output</span>
            <span className="text-[11px]">Raw Text • Exact Punctuation</span>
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
          className={`my-4 rounded-xl border border-surface-border bg-surface-1 p-3 overflow-x-auto cursor-pointer ${activeClass}`}
          onClick={onSelectBlock}
          data-testid="table-block"
        >
          <table className="w-full text-left text-sm border-collapse">
            {caption && (
              <caption className="text-left font-semibold text-primary-300 pb-2 text-base">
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
                    isActive && activeRowIndex === rIdx ? "bg-primary-950/30" : "hover:bg-surface-2/30"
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
                        className={`px-3 py-2 transition-all ${
                          isCellActive
                            ? "bg-primary-500/30 text-white font-semibold ring-2 ring-primary-400 rounded"
                            : "text-stone-300"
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
          className={`my-3 p-4 rounded-xl border border-surface-border bg-surface-2 text-center ${activeClass}`}
          onClick={onSelectBlock}
          data-testid="math-block"
        >
          <div className="flex items-center justify-between text-xs text-stone-400 mb-2">
            <span className="font-mono text-primary-400 font-bold">MATH EXPRESSION</span>
            <span className="text-[11px] bg-surface-3 px-2 py-0.5 rounded text-stone-300">
              Grade 1 Braille (Experimental)
            </span>
          </div>

          <div
            role="math"
            aria-label={spokenMath}
            className="text-lg font-mono font-bold text-white py-2 tracking-wide"
          >
            {block.text}
          </div>

          <div className="text-xs text-stone-400 border-t border-surface-border/60 pt-2 mt-2 text-left italic">
            Spoken: {spokenMath}
          </div>

          {isActive && isMathZoomed && (
            <div
              className="mt-3 rounded-lg border border-primary-500/60 bg-primary-950/40 p-2.5 text-left"
              data-testid="math-active-subexpression"
            >
              <div className="text-xs font-semibold text-primary-300">
                {activeMathBreadcrumb}
              </div>
              {activeMathSubLatex && (
                <div className="mt-1 font-mono text-sm text-white">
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
          role="alert"
          className={`my-3 p-4 rounded-xl border-l-4 border-amber-500 bg-amber-950/40 text-amber-200 ${activeClass}`}
          onClick={onSelectBlock}
          data-testid="warning-block"
        >
          <div className="flex items-center gap-2 font-bold mb-1 text-amber-300">
            <span aria-hidden="true">⚠️</span>
            <span>Important Scene Notice</span>
          </div>
          <p className="text-sm m-0 leading-relaxed">{block.text}</p>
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
          className={`my-3 py-1 px-2 cursor-pointer ${activeClass}`}
          onClick={onSelectBlock}
        >
          <ListTag
            className={`space-y-1.5 pl-6 ${
              isOrdered ? "list-decimal" : "list-disc"
            } text-stone-200 text-base leading-relaxed`}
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
          className={`my-3 py-1 px-2 cursor-pointer ${activeClass}`}
          onClick={onSelectBlock}
        >
          <blockquote className="border-l-4 border-primary-500/80 bg-surface-2/30 rounded-r-xl p-3 text-stone-300 italic text-base">
            "{block.text}"
          </blockquote>
        </div>
      );
    }

    case "spatial_region": {
      return (
        <div
          id={block.id}
          className={`my-2 p-3 rounded-xl border border-surface-border bg-surface-2 text-stone-200 flex items-center gap-2 ${activeClass}`}
          onClick={onSelectBlock}
        >
          <span className="px-2 py-0.5 rounded text-xs font-bold uppercase bg-primary-900 text-primary-200 border border-primary-700">
            Layout Region
          </span>
          <span className="text-sm font-medium">{block.text}</span>
        </div>
      );
    }

    case "image_description": {
      return (
        <div
          id={block.id}
          className={`my-3 p-3.5 rounded-xl border border-surface-border bg-surface-2 text-stone-200 ${activeClass}`}
          onClick={onSelectBlock}
        >
          <span className="inline-block text-xs font-bold uppercase tracking-wider text-primary-400 mb-1">
            Visual Overview
          </span>
          <p className="text-base text-stone-100 m-0 leading-relaxed">{block.text}</p>
        </div>
      );
    }

    case "paragraph":
    default: {
      return (
        <div
          id={block.id}
          className={`my-2.5 py-1 px-2 cursor-pointer ${activeClass}`}
          onClick={onSelectBlock}
          data-testid="paragraph-block"
        >
          <p className="text-base text-stone-100 m-0 leading-relaxed">{block.text}</p>
        </div>
      );
    }
  }
};
