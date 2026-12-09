/**
 * High-Stakes Label, Prescription, Clinical & Receipt Structured Extractors
 *
 * 100% deterministic, zero-network module that detects and structures
 * high-stakes everyday & clinical text from OCR captures or imported documents:
 * - Medication / Prescription Labels (name, strength, dosage, expiry, Rx#, refills, warnings)
 * - Lab / Clinical Summaries (numeric rows, out-of-range flags, follow-up dates)
 * - Receipts / Invoices (merchant, date, line items, subtotal, tax, total)
 *
 * Prepends priority "Key Highlights" and safety verification banners onto
 * AccessibleDocument, and supports one-click plain-text and NABCC `.brf` export.
 */

import {
  createAccessibleDocument,
  generateBlockId,
  parseTableStructure,
  type AccessibleBlock,
  type AccessibleDocument,
} from "./AccessibleDocument";
import { translateGrade1Debug } from "../../modules/tactile-output/brailleFrames";
import {
  downloadBrfFile,
  type BrfExportResult,
} from "../../modules/tactile-output/brfExporter";
import { normalizeForSpeech } from "../a11y/speechTextNormalizer";

export type HighStakesDocumentKind =
  | "medication"
  | "clinical_lab"
  | "receipt"
  | "none";

export interface ExtractedField {
  label: string;
  value: string;
  flag?: "warning" | "out_of_range" | "low_confidence" | "info";
}

export interface MedicationExtraction {
  medicationName?: string;
  strength?: string;
  dosageInstructions: string[];
  expiryDate?: string;
  rxNumber?: string;
  refills?: string;
  warnings: string[];
}

export interface ClinicalLabRow {
  testName: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  flag?: string;
  outOfRange: boolean;
}

export interface ClinicalLabExtraction {
  rows: ClinicalLabRow[];
  outOfRangeRows: ClinicalLabRow[];
  followUpDates: string[];
}

export interface ReceiptLineItem {
  description: string;
  amount: string;
}

export interface ReceiptExtraction {
  merchant?: string;
  date?: string;
  lineItems: ReceiptLineItem[];
  subtotal?: string;
  tax?: string;
  total?: string;
}

export interface StructuredExtractionResult {
  kind: HighStakesDocumentKind;
  title: string;
  highlights: ExtractedField[];
  summaryLines: string[];
  safetyBanner?: string;
  lowConfidenceWarning?: string;
  medication?: MedicationExtraction;
  clinicalLab?: ClinicalLabExtraction;
  receipt?: ReceiptExtraction;
}

const LOW_OCR_CONFIDENCE_THRESHOLD = 80;

const STRENGTH_RE =
  /\b(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|mL|ml|IU)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:mg|mcg|mL|ml))?)\b/i;
const DOSAGE_FORM_RE =
  /\b(?:tablets?|capsules?|caplets?|softgels?|inhalers?|suspensions?|chewables?|syrups?|drops|puffs?|lozenges?|ointments?|creams?|patches?)\b/i;
const RX_RE = /\b(?:Rx|Prescription)\s*(?:No\.?|Number|#|:)?\s*#?\s*([A-Z0-9-]{4,})\b/i;
const EXPIRY_RE =
  /\b(?:Exp(?:iry|ires|iration)?|Discard(?:\s+after|\s+by)?|Use\s+by|Best\s+before)\s*[:#-]?\s*([A-Za-z0-9/\-., ]{4,24})/i;
const REFILL_RE =
  /\bRefills?\s*[:#-]?\s*((?:\d+\s*(?:remaining|left|authorized)?)|no\s+refills?|none|0)\b/i;
const DOSAGE_VERB_RE =
  /\b(?:(?:take|chew|swallow|dissolve|inhale|instill|inject|apply)\s+(?:\d+(?:\.\d+)?|one|two|half)\s+(?:tablet|capsule|caplet|pill|drop|puff|spray|mL|ml|mg|tsp|tbsp|teaspoon|tablespoon|scoop|patch|dose)s?|by\s+mouth|orally|once\s+daily|twice\s+daily|three\s+times\s+daily|every\s+\d+\s+hours?|at\s+bedtime|with\s+(?:food|meals)|as\s+directed)\b/i;
const WARNING_LINE_RE =
  /^(?:warning|caution|important|alert|side effects?)\s*[:!-]|(?:\b(?:do not|may cause|avoid|keep out of reach|seek medical|discontinue)\b)/i;
const PHARMACY_CONTEXT_RE =
  /\b(?:pharmacy|pharmacist|prescriber|dispensed|refills?|prescription|\brx\b)\b/i;
const TECHNICAL_DOC_SIGNAL_RE =
  /\b(?:json|sqlite|sql|schemas?|transactions?|apis?|endpoints?|commits?|git|github|branches?|markdown|typescript|javascript|python|rust|docker|kubernetes|backend|frontend|databases?|migrations?|refactors?|repositor(?:y|ies)|cli|sdk|npm|cargo|https?|webhooks?|payloads?|middleware|protobuf|regex|ast|compilers?|vite|playwright|vitest|benchmarks?|handoff|architecture|deploy(?:ment)?|pipelines?)\b/gi;

const FOLLOW_UP_RE =
  /\b(?:follow[- ]?up|appointment|next\s+visit|return\s+visit|scheduled(?:\s+for)?)\b[^\n]*?((?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4})|(?:\d{4}-\d{2}-\d{2})|(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}))/i;

const DATE_TOKEN_RE =
  /\b((?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4})|(?:\d{4}-\d{2}-\d{2})|(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}))\b/i;

const LAB_FLAG_RE =
  /\b(HIGH|LOW|CRITICAL|CRIT|ABNORMAL|OUT OF RANGE|NORMAL)\b|\((H|L)\)|(\*)\s*$/i;

const NON_CLINICAL_UNIT_RE =
  /^(?:ms|us|ns|kb|mb|gb|tb|pb|hz|khz|mhz|ghz|fps|px|bps|bytes?)$/i;

const CLINICAL_LAB_UNIT_RE =
  /^(?:%|mg\/dl|mmol\/l|g\/dl|g\/l|u\/l|iu\/l|miu\/l|uiu\/ml|meq\/l|ng\/ml|pg\/ml|ug\/dl|mcg\/dl|k\/ul|m\/ul|mmhg|bpm|fl|pg)$/i;

function isOutOfRangeByNumericBounds(
  numericVal: number,
  rangeStr?: string
): boolean {
  if (!rangeStr || !Number.isFinite(numericVal)) return false;
  const bandMatch = rangeStr.match(/(-?\d+(?:\.\d+)?)\s*[-–to]+\s*(-?\d+(?:\.\d+)?)/i);
  if (bandMatch) {
    const min = Number.parseFloat(bandMatch[1]!);
    const max = Number.parseFloat(bandMatch[2]!);
    if (Number.isFinite(min) && Number.isFinite(max)) {
      return numericVal < min || numericVal > max;
    }
  }
  const ltMatch = rangeStr.match(/^(?:<|less than)\s*(-?\d+(?:\.\d+)?)/i);
  if (ltMatch) {
    const max = Number.parseFloat(ltMatch[1]!);
    if (Number.isFinite(max)) return numericVal >= max;
  }
  const gtMatch = rangeStr.match(/^(?:>|greater than)\s*(-?\d+(?:\.\d+)?)/i);
  if (gtMatch) {
    const min = Number.parseFloat(gtMatch[1]!);
    if (Number.isFinite(min)) return numericVal <= min;
  }
  return false;
}

function parseLabRowFromLine(rawLine: string): ClinicalLabRow | null {
  const line = rawLine.trim();
  if (!line || /^\|?[\s:-]+\|/.test(line)) return null;

  // 1. Pipe-delimited table row: | Test | Value | Unit | Ref | Flag |
  if (line.includes("|")) {
    const parts = line
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length >= 2) {
      const testName = parts[0]!;
      if (/^(test|analyte|component|lab\s*test|name)$/i.test(testName)) return null;
      const valueCell = parts[1]!;
      const numMatch = valueCell.match(/^(-?\d+(?:\.\d+)?)\s*(.*)$/);
      if (numMatch) {
        const num = Number.parseFloat(numMatch[1]!);
        const unit = parts[2] && !/\d\s*-\s*\d/.test(parts[2]) ? parts[2] : numMatch[2]?.trim() || undefined;
        if (unit && NON_CLINICAL_UNIT_RE.test(unit)) return null;
        const refCandidate = parts.find((p, idx) => idx >= 2 && /\d\s*[-–]\s*\d|^[<>]\s*\d/.test(p));
        const flagMatch = parts.slice(2).join(" ").match(LAB_FLAG_RE);
        const flag = flagMatch ? (flagMatch[1] ?? flagMatch[2] ?? flagMatch[3])?.toUpperCase() : undefined;
        const hasClinicalSignal =
          Boolean(refCandidate) ||
          Boolean(flag) ||
          Boolean(unit && CLINICAL_LAB_UNIT_RE.test(unit));
        if (!hasClinicalSignal) return null;
        const explicitOut = Boolean(flag && flag !== "NORMAL");
        const numericOut = isOutOfRangeByNumericBounds(num, refCandidate);
        return {
          testName,
          value: unit && !valueCell.includes(unit) ? `${numMatch[1]} ${unit}` : valueCell,
          unit,
          referenceRange: refCandidate,
          flag,
          outOfRange: explicitOut || numericOut,
        };
      }
    }
  }

  // 2. Colon / multi-space lab line: "Hemoglobin A1c: 7.8 % (Ref: 4.0-5.6) HIGH"
  const inlineMatch = line.match(
    /^([A-Za-z][A-Za-z0-9\s/().,-]{1,42}?)(?::|\s{2,}|\t)\s*(-?\d+(?:\.\d+)?)\s*([a-zA-Z%/^0-9]+)?(?:\s*(?:\(?\s*(?:Ref(?:erence)?\s*[:.]?\s*)?([<>]?\s*-?\d+(?:\.\d+)?(?:\s*[-–]\s*-?\d+(?:\.\d+)?)?)\s*\)?))?(?:\s+(HIGH|LOW|CRITICAL|CRIT|ABNORMAL|NORMAL|\(H\)|\(L\)|\*))?\s*$/i
  );
  if (inlineMatch) {
    const testName = inlineMatch[1]!.trim();
    if (/^(date|time|total|subtotal|tax|rx|refills?|age|page|phone|tel|qty)$/i.test(testName)) {
      return null;
    }
    const rawNum = inlineMatch[2]!;
    const unit = inlineMatch[3]?.trim() || undefined;
    const refRange = inlineMatch[4]?.trim() || undefined;
    const rawFlag = inlineMatch[5]?.replace(/[()]/g, "").toUpperCase();
    // Require either a lab unit, reference range, or explicit lab flag so arbitrary counts aren't misread
    if (!unit && !refRange && !rawFlag) return null;
    if (unit && NON_CLINICAL_UNIT_RE.test(unit) && !refRange && !rawFlag) {
      return null;
    }
    if (unit && /^(mg|mcg|g|ml|iu|capsules?|tablets?|days?|hours?)$/i.test(unit) && !refRange && !rawFlag) {
      return null;
    }

    const num = Number.parseFloat(rawNum);
    const explicitOut = Boolean(rawFlag && rawFlag !== "NORMAL");
    const numericOut = isOutOfRangeByNumericBounds(num, refRange);
    return {
      testName,
      value: unit ? `${rawNum} ${unit}` : rawNum,
      unit,
      referenceRange: refRange,
      flag: rawFlag,
      outOfRange: explicitOut || numericOut,
    };
  }

  return null;
}

function extractMedication(lines: string[]): {
  data: MedicationExtraction;
  score: number;
} {
  let medicationName: string | undefined;
  let strength: string | undefined;
  let expiryDate: string | undefined;
  let rxNumber: string | undefined;
  let refills: string | undefined;
  let hasPharmacyContext = false;
  let hasDosageForm = false;
  let hasCodeFence = false;
  const uniqueTechTerms = new Set<string>();
  const dosageInstructions: string[] = [];
  const warnings: string[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith("```")) {
      hasCodeFence = true;
    }

    if (PHARMACY_CONTEXT_RE.test(line)) {
      hasPharmacyContext = true;
    }

    if (DOSAGE_FORM_RE.test(line)) {
      hasDosageForm = true;
    }

    const techMatches = line.match(TECHNICAL_DOC_SIGNAL_RE);
    if (techMatches) {
      for (const term of techMatches) {
        uniqueTechTerms.add(term.toLowerCase());
      }
    }

    if (!rxNumber) {
      const rxMatch = line.match(RX_RE);
      if (rxMatch) {
        rxNumber = rxMatch[1]!.trim();
      }
    }

    if (!expiryDate) {
      const expMatch = line.match(EXPIRY_RE);
      if (expMatch) {
        expiryDate = expMatch[1]!.trim().replace(/[.,;]+$/, "");
      }
    }

    if (!refills) {
      const refillMatch = line.match(REFILL_RE);
      if (refillMatch) {
        refills = refillMatch[1]!.trim();
      }
    }

    if (WARNING_LINE_RE.test(line)) {
      warnings.push(line);
      continue;
    }

    if (DOSAGE_VERB_RE.test(line)) {
      dosageInstructions.push(line);
    }

    const strengthMatch = line.match(STRENGTH_RE);
    if (strengthMatch && !DOSAGE_VERB_RE.test(line)) {
      if (!strength) {
        strength = strengthMatch[1]!.trim();
      }
      if (!medicationName) {
        const cleanedName = line
          .replace(/^(?:medication|drug|product)\s*[:#-]\s*/i, "")
          .trim();
        medicationName = cleanedName;
      }
    } else if (!medicationName && /^(?:medication|drug)\s*[:#-]\s*(.+)$/i.test(line)) {
      const medMatch = line.match(/^(?:medication|drug)\s*[:#-]\s*(.+)$/i);
      if (medMatch) {
        medicationName = medMatch[1]!.trim();
      }
    }
  }

  const isTechnicalDocument =
    (uniqueTechTerms.size >= 3 || hasCodeFence) && !rxNumber && !hasPharmacyContext;

  const hasCoOccurringClinicalEvidence =
    (Boolean(rxNumber) &&
      (Boolean(strength) ||
        dosageInstructions.length > 0 ||
        hasPharmacyContext ||
        Boolean(refills))) ||
    (Boolean(strength) &&
      (dosageInstructions.length > 0 || hasDosageForm || hasPharmacyContext)) ||
    (hasPharmacyContext &&
      (dosageInstructions.length > 0 || Boolean(expiryDate) || Boolean(refills)));

  let score = 0;
  if (!isTechnicalDocument && hasCoOccurringClinicalEvidence) {
    if (rxNumber) score += 2;
    if (strength) score += 2;
    if (dosageInstructions.length > 0) score += 2;
    if (expiryDate) score += 1;
    if (refills) score += 1;
    if (warnings.length > 0) score += 1;
  }

  return {
    data: {
      medicationName,
      strength,
      dosageInstructions,
      expiryDate,
      rxNumber,
      refills,
      warnings,
    },
    score,
  };
}

function extractClinicalLab(lines: string[]): {
  data: ClinicalLabExtraction;
  score: number;
} {
  const rows: ClinicalLabRow[] = [];
  const followUpDates: string[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const followUp = line.match(FOLLOW_UP_RE);
    if (followUp) {
      followUpDates.push(line);
    }

    const parsedRow = parseLabRowFromLine(line);
    if (parsedRow) {
      rows.push(parsedRow);
    }
  }

  const outOfRangeRows = rows.filter((r) => r.outOfRange);
  let score = 0;
  if (rows.length >= 2) score += 3;
  else if (rows.length === 1 && (rows[0]!.referenceRange || rows[0]!.flag)) score += 2;
  if (outOfRangeRows.length > 0) score += 2;
  if (followUpDates.length > 0) score += 1;

  return {
    data: {
      rows,
      outOfRangeRows,
      followUpDates,
    },
    score,
  };
}

function extractReceipt(lines: string[]): {
  data: ReceiptExtraction;
  score: number;
} {
  let merchant: string | undefined;
  let date: string | undefined;
  let subtotal: string | undefined;
  let tax: string | undefined;
  let total: string | undefined;
  const lineItems: ReceiptLineItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;

    if (!date) {
      const dateMatch = line.match(DATE_TOKEN_RE);
      if (dateMatch && !EXPIRY_RE.test(line)) {
        date = dateMatch[1]!.trim();
      }
    }

    const subtotalMatch = line.match(
      /\bsubtotal\b\s*[:.]?\s*([$€£]?\s*\d+(?:,\d{3})*(?:\.\d{2}))/i
    );
    if (subtotalMatch) {
      subtotal = subtotalMatch[1]!.replace(/\s+/g, "");
      continue;
    }

    const taxMatch = line.match(
      /\b(?:sales\s+)?tax\b(?:\s*\([^)]+\))?\s*[:.]?\s*([$€£]?\s*\d+(?:,\d{3})*(?:\.\d{2}))/i
    );
    if (taxMatch) {
      tax = taxMatch[1]!.replace(/\s+/g, "");
      continue;
    }

    const totalMatch = line.match(
      /\b(?:grand\s+total|total\s+due|amount\s+due|balance\s+due|total)\b\s*[:.]?\s*([$€£]?\s*\d+(?:,\d{3})*(?:\.\d{2}))/i
    );
    if (totalMatch) {
      total = totalMatch[1]!.replace(/\s+/g, "");
      continue;
    }

    const itemMatch = line.match(
      /^(.+?)\s{1,}([$€£]\s*\d+(?:,\d{3})*(?:\.\d{2}))\s*$/
    );
    if (
      itemMatch &&
      !/\b(change|cash|visa|mastercard|debit|credit|tendered|payment)\b/i.test(itemMatch[1]!)
    ) {
      lineItems.push({
        description: itemMatch[1]!.trim(),
        amount: itemMatch[2]!.replace(/\s+/g, ""),
      });
      continue;
    }

    if (
      i === 0 &&
      !merchant &&
      !DATE_TOKEN_RE.test(line) &&
      !/[$€£]\d/.test(line) &&
      line.length <= 64
    ) {
      merchant = line;
    }
  }

  let score = 0;
  if (total) score += 2;
  if (lineItems.length >= 2) score += 2;
  else if (lineItems.length === 1 && (subtotal || tax || total)) score += 1;
  if (subtotal || tax) score += 1;

  return {
    data: {
      merchant,
      date,
      lineItems,
      subtotal,
      tax,
      total,
    },
    score,
  };
}

/**
 * Deterministically classify and extract high-stakes medication, clinical lab,
 * or receipt/invoice fields from raw text. Never throws on empty or malformed input.
 */
export function extractHighStakesSummary(
  text: string,
  options?: { ocrConfidence?: number }
): StructuredExtractionResult {
  if (!text || typeof text !== "string" || !text.trim()) {
    return {
      kind: "none",
      title: "No High-Stakes Structure Detected",
      highlights: [],
      summaryLines: [],
    };
  }

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return {
      kind: "none",
      title: "No High-Stakes Structure Detected",
      highlights: [],
      summaryLines: [],
    };
  }

  const med = extractMedication(lines);
  const lab = extractClinicalLab(lines);
  const receipt = extractReceipt(lines);

  const ocrConfidence =
    typeof options?.ocrConfidence === "number" && Number.isFinite(options.ocrConfidence)
      ? options.ocrConfidence
      : undefined;
  const lowConfidenceWarning =
    ocrConfidence !== undefined && ocrConfidence < LOW_OCR_CONFIDENCE_THRESHOLD
      ? `Low OCR confidence (${Math.round(ocrConfidence)}%). Verify all numbers, dosages, and dates directly or with a pharmacist or caregiver.`
      : undefined;

  // Select highest-scoring category above threshold
  const candidates: Array<{ kind: HighStakesDocumentKind; score: number }> = [
    { kind: "medication", score: med.score >= 3 ? med.score : 0 },
    { kind: "clinical_lab", score: lab.score >= 2 ? lab.score : 0 },
    { kind: "receipt", score: receipt.score >= 3 ? receipt.score : 0 },
  ];
  candidates.sort((a, b) => b.score - a.score);
  const winner = candidates[0]!;

  if (winner.score === 0) {
    return {
      kind: "none",
      title: "No High-Stakes Structure Detected",
      highlights: [],
      summaryLines: [],
      lowConfidenceWarning,
    };
  }

  if (winner.kind === "medication") {
    const highlights: ExtractedField[] = [];
    for (const w of med.data.warnings) {
      highlights.push({ label: "Warning", value: w, flag: "warning" });
    }
    if (med.data.medicationName) {
      highlights.push({
        label: "Medication",
        value: med.data.medicationName,
        flag: lowConfidenceWarning ? "low_confidence" : "info",
      });
    }
    if (med.data.strength) {
      highlights.push({
        label: "Strength",
        value: med.data.strength,
        flag: lowConfidenceWarning ? "low_confidence" : "info",
      });
    }
    if (med.data.dosageInstructions.length > 0) {
      highlights.push({
        label: "Dosage",
        value: med.data.dosageInstructions.join(" "),
        flag: lowConfidenceWarning ? "low_confidence" : "info",
      });
    }
    if (med.data.expiryDate) {
      highlights.push({
        label: "Expiry / Discard",
        value: med.data.expiryDate,
        flag: lowConfidenceWarning ? "low_confidence" : "info",
      });
    }
    if (med.data.rxNumber) {
      highlights.push({ label: "Rx Number", value: med.data.rxNumber, flag: "info" });
    }
    if (med.data.refills) {
      highlights.push({ label: "Refills", value: med.data.refills, flag: "info" });
    }

    const summaryLines = highlights.map((h) => `${h.label}: ${h.value}`);
    return {
      kind: "medication",
      title: "Prescription & Medication Label",
      highlights,
      summaryLines,
      safetyBanner:
        "Medication safety check: Assistive extraction only. Verify medication name, strength, dosage, and expiry date with a pharmacist or caregiver before taking.",
      lowConfidenceWarning,
      medication: med.data,
    };
  }

  if (winner.kind === "clinical_lab") {
    const highlights: ExtractedField[] = [];
    for (const row of lab.data.outOfRangeRows) {
      const refPart = row.referenceRange ? ` (Ref: ${row.referenceRange})` : "";
      const flagPart = row.flag ? ` [${row.flag}]` : " [OUT OF RANGE]";
      highlights.push({
        label: `Out-of-Range: ${row.testName}`,
        value: `${row.value}${refPart}${flagPart}`,
        flag: "out_of_range",
      });
    }
    for (const dateLine of lab.data.followUpDates) {
      highlights.push({
        label: "Follow-up / Appointment",
        value: dateLine,
        flag: "info",
      });
    }
    for (const row of lab.data.rows) {
      if (row.outOfRange) continue;
      const refPart = row.referenceRange ? ` (Ref: ${row.referenceRange})` : "";
      highlights.push({
        label: row.testName,
        value: `${row.value}${refPart}`,
        flag: "info",
      });
    }

    const summaryLines = highlights.map((h) => `${h.label}: ${h.value}`);
    return {
      kind: "clinical_lab",
      title: "Clinical & Lab Summary",
      highlights,
      summaryLines,
      safetyBanner:
        "Clinical summary check: Assistive extraction only. Review lab values, out-of-range flags, and follow-up dates directly with your clinician or care team.",
      lowConfidenceWarning,
      clinicalLab: lab.data,
    };
  }

  // Receipt / Invoice
  const highlights: ExtractedField[] = [];
  if (receipt.data.merchant) {
    highlights.push({ label: "Merchant", value: receipt.data.merchant, flag: "info" });
  }
  if (receipt.data.date) {
    highlights.push({ label: "Date", value: receipt.data.date, flag: "info" });
  }
  if (receipt.data.total) {
    highlights.push({ label: "Total", value: receipt.data.total, flag: "info" });
  }
  if (receipt.data.subtotal) {
    highlights.push({ label: "Subtotal", value: receipt.data.subtotal, flag: "info" });
  }
  if (receipt.data.tax) {
    highlights.push({ label: "Tax", value: receipt.data.tax, flag: "info" });
  }
  for (const item of receipt.data.lineItems) {
    highlights.push({
      label: item.description,
      value: item.amount,
      flag: "info",
    });
  }

  const summaryLines = highlights.map((h) => `${h.label}: ${h.value}`);
  return {
    kind: "receipt",
    title: "Receipt & Invoice Summary",
    highlights,
    summaryLines,
    lowConfidenceWarning,
    receipt: receipt.data,
  };
}

/**
 * Flatten an AccessibleDocument into analyzable text lines and run high-stakes extraction.
 */
export function extractHighStakesFromDocument(
  doc: AccessibleDocument,
  options?: { ocrConfidence?: number }
): StructuredExtractionResult {
  const rawLines: string[] = [];
  let hasCodeBlocks = false;
  for (const block of doc.blocks) {
    if (block.metadata?.highStakesHighlights === true) continue;
    if (block.type === "code" || block.type === "terminal_output") {
      hasCodeBlocks = true;
      continue;
    }
    if (block.type === "table" && block.structure?.rows) {
      for (const row of block.structure.rows) {
        if (row.length > 0) {
          rawLines.push(`| ${row.join(" | ")} |`);
        }
      }
    } else if (block.type === "list" && block.structure?.items) {
      for (const item of block.structure.items) {
        rawLines.push(item);
      }
    } else if (block.text) {
      rawLines.push(block.text);
    }
  }
  const joined = rawLines.join("\n");
  if (hasCodeBlocks && !PHARMACY_CONTEXT_RE.test(joined) && !RX_RE.test(joined)) {
    const result = extractHighStakesSummary(joined, options);
    if (result.kind === "medication") {
      return {
        kind: "none",
        title: "No High-Stakes Structure Detected",
        highlights: [],
        summaryLines: [],
        lowConfidenceWarning: result.lowConfidenceWarning,
      };
    }
    return result;
  }
  return extractHighStakesSummary(joined, options);
}

/**
 * Prepend a priority Key Highlights section (and safety banner warning block)
 * to the top of an AccessibleDocument. Idempotent if highlights are already present.
 */
export function prependKeyHighlightsToDocument(
  doc: AccessibleDocument,
  extraction: StructuredExtractionResult
): AccessibleDocument {
  if (extraction.kind === "none" || extraction.highlights.length === 0) {
    return doc;
  }

  const alreadyPinned = doc.blocks.some(
    (b) => b.metadata?.highStakesHighlights === true
  );
  if (alreadyPinned) return doc;

  const prepended: AccessibleBlock[] = [];
  const metaTag = {
    highStakesHighlights: true,
    extractionKind: extraction.kind,
  };

  const bannerParts = [extraction.lowConfidenceWarning, extraction.safetyBanner].filter(
    Boolean
  );
  if (bannerParts.length > 0) {
    prepended.push({
      id: generateBlockId("warning"),
      type: "warning",
      text: bannerParts.join(" "),
      source: "High-Stakes Extractor",
      structure: { urgency: extraction.lowConfidenceWarning ? "high" : "medium" },
      metadata: metaTag,
    });
  }

  prepended.push({
    id: generateBlockId("heading"),
    type: "heading",
    text: `Key Highlights: ${extraction.title}`,
    source: "High-Stakes Extractor",
    structure: { level: 2 },
    metadata: metaTag,
  });

  const warningHighlights = extraction.highlights.filter((h) => h.flag === "warning");
  const otherHighlights = extraction.highlights.filter((h) => h.flag !== "warning");
  const cappedWarnings = warningHighlights.slice(0, 3);
  const pinnedItems = [
    ...cappedWarnings.map((h) => `${h.label}: ${h.value}`),
    ...(warningHighlights.length > 3
      ? [`+${warningHighlights.length - 3} more warnings in document`]
      : []),
    ...otherHighlights.map((h) => `${h.label}: ${h.value}`),
  ];

  prepended.push({
    id: generateBlockId("list"),
    type: "list",
    text: pinnedItems.join("; "),
    source: "High-Stakes Extractor",
    structure: {
      ordered: false,
      items: pinnedItems,
    },
    metadata: metaTag,
  });

  const hasExistingTable = doc.blocks.some((b) => b.type === "table");
  if (
    extraction.kind === "clinical_lab" &&
    extraction.clinicalLab &&
    extraction.clinicalLab.rows.length > 0 &&
    !hasExistingTable
  ) {
    const headers = ["Test", "Result", "Reference", "Status"];
    const rows = extraction.clinicalLab.rows.map((r) => [
      r.testName,
      r.value,
      r.referenceRange ?? "—",
      r.outOfRange ? r.flag ?? "OUT OF RANGE" : r.flag ?? "Normal",
    ]);
    const tableStruct = parseTableStructure(headers, rows, "Extracted Lab Results");
    prepended.push({
      id: generateBlockId("table"),
      type: "table",
      text: "Extracted Lab Results",
      source: "High-Stakes Extractor",
      structure: {
        caption: "Extracted Lab Results",
        headers: tableStruct.headers,
        rowHeaders: tableStruct.rowHeaders,
        rows,
        cells: tableStruct.cells,
      },
      metadata: metaTag,
    });
  }

  return createAccessibleDocument(doc.metadata, [...prepended, ...doc.blocks]);
}

/**
 * Remove prepended Key Highlights blocks so original document order is restored.
 */
export function stripKeyHighlightsFromDocument(
  doc: AccessibleDocument
): AccessibleDocument {
  const filtered = doc.blocks.filter(
    (b) => b.metadata?.highStakesHighlights !== true
  );
  if (filtered.length === doc.blocks.length) return doc;
  return createAccessibleDocument(doc.metadata, filtered);
}

/**
 * Format a StructuredExtractionResult as clean, screen-reader-friendly plain text.
 */
export function formatStructuredSummaryPlainText(
  extraction: StructuredExtractionResult
): string {
  const lines: string[] = [];
  lines.push(`KEY HIGHLIGHTS: ${extraction.title.toUpperCase()}`);
  if (extraction.lowConfidenceWarning) {
    lines.push(`LOW CONFIDENCE WARNING: ${extraction.lowConfidenceWarning}`);
  }
  if (extraction.safetyBanner) {
    lines.push(`SAFETY NOTE: ${extraction.safetyBanner}`);
  }
  if (extraction.summaryLines.length > 0) {
    lines.push("");
    for (const item of extraction.summaryLines) {
      lines.push(`- ${item}`);
    }
  }
  return lines.join("\n").trim();
}

/**
 * Format a StructuredExtractionResult into calm, natural spoken phrasing.
 */
export function formatStructuredSummaryForSpeech(
  extraction: StructuredExtractionResult
): string {
  const parts: string[] = [];
  if (extraction.title) {
    parts.push(normalizeForSpeech(extraction.title));
  }
  if (extraction.lowConfidenceWarning) {
    parts.push(normalizeForSpeech(extraction.lowConfidenceWarning));
  }
  if (extraction.safetyBanner) {
    parts.push(normalizeForSpeech(extraction.safetyBanner));
  }
  if (extraction.summaryLines.length > 0) {
    parts.push(
      extraction.summaryLines
        .map((line) => normalizeForSpeech(line))
        .filter(Boolean)
        .join(". ")
    );
  }
  return normalizeForSpeech(parts.join(". "));
}

/**
 * Translate a StructuredExtractionResult into Unicode Braille (Grade 1)
 * preserving line breaks for `.brf` export.
 */
export function structuredSummaryToUnicodeBraille(
  extraction: StructuredExtractionResult
): string {
  const plain = formatStructuredSummaryPlainText(extraction);
  if (!plain) return "";
  return plain
    .split("\n")
    .map((line) =>
      line
        ? translateGrade1Debug(line)
            .map((c) => c.unicode)
            .join("")
        : ""
    )
    .join("\n");
}

/**
 * One-click export of a StructuredExtractionResult to embosser-ready `.brf`.
 */
export function exportStructuredSummaryToBrf(
  extraction: StructuredExtractionResult,
  options?: { title?: string; lineWidth?: 40 | 80 }
): BrfExportResult {
  const unicodeBraille = structuredSummaryToUnicodeBraille(extraction);
  return downloadBrfFile(unicodeBraille, {
    title: options?.title ?? `${extraction.title}-summary`,
    lineWidth: options?.lineWidth,
  });
}

/**
 * One-click export of a StructuredExtractionResult to a clean `.txt` file.
 */
export function downloadStructuredSummaryText(
  extraction: StructuredExtractionResult,
  title?: string
): { filename: string; content: string } {
  const content = formatStructuredSummaryPlainText(extraction);
  const slug = (title || extraction.title || "summary")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const filename = `${slug || "isvision-summary"}.txt`;

  if (
    content &&
    typeof document !== "undefined" &&
    typeof URL.createObjectURL === "function"
  ) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return { filename, content };
}
