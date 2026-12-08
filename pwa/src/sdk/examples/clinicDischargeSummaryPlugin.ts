/**
 * Example Open-Source DocumentParserPlugin: Clinic Discharge Summary Parser.
 *
 * Demonstrates how hospitals, clinics, or community contributors can parse
 * semi-structured plain-text discharge summaries into a priority-ordered
 * `AccessibleDocument` with explicit non-diagnostic safety warnings, medication
 * lists, warning signs, and follow-up appointments — 100% locally and zero-PHI.
 */

import {
  createAccessibleDocument,
  generateBlockId,
  type AccessibleBlock,
  type AccessibleDocument,
} from "../../core/document/AccessibleDocument";
import { ISVISION_SDK_VERSION, type DocumentParserInput, type DocumentParserPlugin } from "../types";

export interface ParsedDischargeSummary {
  patientLabel?: string;
  warningSigns: string[];
  medications: string[];
  followUps: string[];
  careInstructions: string[];
}

const SECTION_HEADINGS = {
  warnings: /^(?:warning\s*signs|red\s*flags|seek\s*care\s*immediately|urgent\s*signs)\s*[:\-]?\s*$/i,
  medications: /^(?:medications?(?:\s*at\s*discharge)?|prescriptions?)\s*[:\-]?\s*$/i,
  followUp: /^(?:follow[\s-]*up(?:\s*appointments?)?|next\s*appointments?)\s*[:\-]?\s*$/i,
  care: /^(?:home\s*care|care\s*instructions|activity|diet)\s*[:\-]?\s*$/i,
};

function stripBullet(line: string): string {
  return line.replace(/^[\-*•\d.)]+\s+/, "").trim();
}

export function extractDischargeSummarySections(text: string): ParsedDischargeSummary {
  const result: ParsedDischargeSummary = {
    warningSigns: [],
    medications: [],
    followUps: [],
    careInstructions: [],
  };

  let currentSection: "warnings" | "medications" | "followUp" | "care" | null = null;
  const rawLines = text.split(/\r?\n/);

  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) continue;

    if (/^DISCHARGE\s+SUMMARY/i.test(line)) {
      currentSection = null;
      continue;
    }

    const patientMatch = line.match(/^(?:Case|Visit|Summary)\s*ID\s*[:\-]\s*(.+)$/i);
    if (patientMatch?.[1]) {
      result.patientLabel = patientMatch[1].trim();
      continue;
    }

    if (SECTION_HEADINGS.warnings.test(line)) {
      currentSection = "warnings";
      continue;
    }
    if (SECTION_HEADINGS.medications.test(line)) {
      currentSection = "medications";
      continue;
    }
    if (SECTION_HEADINGS.followUp.test(line)) {
      currentSection = "followUp";
      continue;
    }
    if (SECTION_HEADINGS.care.test(line)) {
      currentSection = "care";
      continue;
    }

    // Single-line prefixed format (e.g. "Follow-up: Cardiology on 2026-12-20")
    const inlineFollowUp = line.match(/^follow[\s-]*up\s*[:\-]\s*(.+)$/i);
    if (inlineFollowUp?.[1]) {
      result.followUps.push(inlineFollowUp[1].trim());
      continue;
    }

    const clean = stripBullet(line);
    if (!clean) continue;

    if (currentSection === "warnings") {
      result.warningSigns.push(clean);
    } else if (currentSection === "medications") {
      result.medications.push(clean);
    } else if (currentSection === "followUp") {
      result.followUps.push(clean);
    } else {
      result.careInstructions.push(clean);
    }
  }

  return result;
}

export const clinicDischargeSummaryPlugin: DocumentParserPlugin = {
  id: "example.clinic-discharge-summary",
  name: "Clinic Discharge Summary Parser (Example SDK Plugin)",
  version: "1.0.0",
  sdkVersion: ISVISION_SDK_VERSION,
  kind: "document_parser",
  description:
    "Parses structured hospital or clinic discharge summaries into priority AccessibleDocument warning, medication, and follow-up blocks.",
  author: "isVision Contributors",
  builtin: true,
  supportedExtensions: [".txt", ".md"],
  canParse(input: DocumentParserInput): boolean {
    const lower = (input.text ?? "").toLowerCase();
    return (
      lower.includes("discharge summary") &&
      (lower.includes("follow-up") ||
        lower.includes("follow up") ||
        lower.includes("medications") ||
        lower.includes("warning signs"))
    );
  },
  parse(input: DocumentParserInput): AccessibleDocument {
    const sections = extractDischargeSummarySections(input.text ?? "");
    const title =
      input.title?.trim() ||
      (sections.patientLabel
        ? `Discharge Summary (${sections.patientLabel})`
        : "Clinic Discharge Summary");

    const blocks: AccessibleBlock[] = [
      {
        id: generateBlockId("heading"),
        type: "heading",
        text: title,
        structure: { level: 1 },
      },
      {
        id: generateBlockId("warning"),
        type: "warning",
        text: "Assistive summary only — not a medical diagnosis. Confirm medication changes, urgent warning signs, and follow-up dates with your care team.",
        structure: { urgency: "high" },
        metadata: { highStakesHighlights: true },
      },
    ];

    if (sections.warningSigns.length > 0) {
      blocks.push({
        id: generateBlockId("warning"),
        type: "warning",
        text: `Urgent Warning Signs: ${sections.warningSigns.join("; ")}`,
        structure: { urgency: "critical" },
      });
    }

    if (sections.medications.length > 0) {
      blocks.push({
        id: generateBlockId("heading"),
        type: "heading",
        text: "Medications at Discharge",
        structure: { level: 2 },
      });
      blocks.push({
        id: generateBlockId("list"),
        type: "list",
        text: sections.medications.join(". "),
        structure: { ordered: false, items: sections.medications },
      });
    }

    if (sections.followUps.length > 0) {
      blocks.push({
        id: generateBlockId("heading"),
        type: "heading",
        text: "Follow-Up Appointments",
        structure: { level: 2 },
      });
      blocks.push({
        id: generateBlockId("list"),
        type: "list",
        text: sections.followUps.join(". "),
        structure: { ordered: false, items: sections.followUps },
      });
    }

    if (sections.careInstructions.length > 0) {
      blocks.push({
        id: generateBlockId("heading"),
        type: "heading",
        text: "Home Care Instructions",
        structure: { level: 2 },
      });
      for (const note of sections.careInstructions) {
        blocks.push({
          id: generateBlockId("paragraph"),
          type: "paragraph",
          text: note,
        });
      }
    }

    return createAccessibleDocument(
      {
        title,
        sourceType: input.fileName ? "file" : "manual",
      },
      blocks
    );
  },
};
