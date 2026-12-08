/**
 * Local Personal Recognition Item Matcher (100% offline, deterministic).
 *
 * Strictly matches user-authored Personal Vault tags (`VaultKnownItem`) against
 * captured OCR text and opportunistically detected barcodes/Rx codes.
 * Never performs network calls, biometric face recognition, or medical diagnosis.
 */

export type VaultItemCategory =
  | "medication"
  | "document"
  | "household"
  | "personal";

export interface VaultKnownItem {
  id: string;
  label: string;
  spokenNote: string;
  category: VaultItemCategory;
  codes: string[];
  keywords: string[];
  fingerprint: string;
  createdAt: number;
  updatedAt: number;
}

export interface VaultItemMatch {
  item: VaultKnownItem;
  confidence: number;
  matchReason: "code" | "fingerprint";
  matchedCode?: string;
  matchedTokens: string[];
}

export interface ItemMatchOptions {
  minFingerprintThreshold?: number;
}

const DEFAULT_MIN_FINGERPRINT_THRESHOLD = 0.45;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "this",
  "that",
  "your",
  "you",
  "are",
  "was",
  "were",
  "take",
  "each",
  "once",
  "daily",
  "every",
  "use",
  "note",
  "item",
]);

export function normalizeCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function extractCodesFromText(text: string): string[] {
  if (!text || !text.trim()) return [];
  const results = new Set<string>();

  // Explicit Rx / NDC / SKU / Ref patterns (e.g. "Rx# 482910", "NDC: 0071-0155")
  const labeledPattern =
    /\b(?:RX|NDC|REF|SKU|ID|SN)\s*#?\s*[:\-]?\s*([A-Z0-9][A-Z0-9-]{3,24})/gi;
  for (const match of text.matchAll(labeledPattern)) {
    const normalized = normalizeCode(match[1] ?? "");
    if (normalized.length >= 4) {
      results.add(normalized);
    }
  }

  // Long numeric barcodes/serials (6+ digits, ignoring pure hyphens/spaces)
  const numericPattern = /\b\d[\d -]{4,22}\d\b/g;
  for (const match of text.matchAll(numericPattern)) {
    const normalized = normalizeCode(match[0]);
    if (normalized.length >= 6) {
      results.add(normalized);
    }
  }

  // Mixed alphanumeric codes (at least 4 chars containing both letter and digit)
  const rawTokens = text.split(/[\s,;|/()]+/);
  for (const token of rawTokens) {
    const normalized = normalizeCode(token);
    if (
      normalized.length >= 4 &&
      /[A-Z]/.test(normalized) &&
      /\d/.test(normalized)
    ) {
      results.add(normalized);
    }
  }

  return Array.from(results);
}

export function tokenizeForFingerprint(text: string): string[] {
  if (!text || !text.trim()) return [];
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => {
      if (!t) return false;
      if (STOP_WORDS.has(t)) return false;
      if (/\d/.test(t)) return t.length >= 2;
      return t.length >= 3;
    });

  return Array.from(new Set(tokens));
}

export function buildOcrFingerprint(
  text: string,
  extraKeywords: string[] = []
): string {
  const combined = [text, ...extraKeywords].filter(Boolean).join(" ");
  return tokenizeForFingerprint(combined).join(" ");
}

function buildBigrams(tokens: string[]): Set<string> {
  const bigrams = new Set<string>();
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.add(`${tokens[i]}_${tokens[i + 1]}`);
  }
  return bigrams;
}

interface BarcodeDetectorLike {
  detect: (source: unknown) => Promise<Array<{ rawValue?: string }>>;
}

interface GlobalWithBarcodeDetector {
  BarcodeDetector?: new () => BarcodeDetectorLike;
}

/**
 * Opportunistically checks the Web `BarcodeDetector` API when present.
 * Never throws or warns loudly on unsupported platforms (e.g., Windows WebView2/Firefox/Safari).
 */
export async function detectCodesOpportunistically(
  source?: unknown
): Promise<string[]> {
  if (!source || !("BarcodeDetector" in globalThis)) {
    return [];
  }
  const Ctor = (globalThis as unknown as GlobalWithBarcodeDetector)
    .BarcodeDetector;
  if (typeof Ctor !== "function") {
    return [];
  }

  try {
    const detector = new Ctor();
    const detected = await detector.detect(source);
    if (!Array.isArray(detected)) return [];
    const codes = new Set<string>();
    for (const entry of detected) {
      if (typeof entry?.rawValue === "string") {
        const norm = normalizeCode(entry.rawValue);
        if (norm.length >= 3) {
          codes.add(norm);
        }
      }
    }
    return Array.from(codes);
  } catch {
    return [];
  }
}

export function matchCapturedItem(
  ocrText: string,
  detectedCodes: string[],
  savedItems: VaultKnownItem[],
  options?: ItemMatchOptions
): VaultItemMatch | null {
  if (!Array.isArray(savedItems) || savedItems.length === 0) {
    return null;
  }

  const threshold =
    options?.minFingerprintThreshold ?? DEFAULT_MIN_FINGERPRINT_THRESHOLD;

  const cleanOcr = (ocrText ?? "").trim();
  const ocrCodeTokens = new Set<string>([
    ...detectedCodes.map(normalizeCode).filter((c) => c.length >= 3),
    ...extractCodesFromText(cleanOcr),
  ]);
  const fullNormalizedText = normalizeCode(cleanOcr);

  // Priority 1: Exact normalized code match (confidence 1.0)
  for (const item of savedItems) {
    for (const rawCode of item.codes ?? []) {
      const itemCode = normalizeCode(rawCode);
      if (itemCode.length < 3) continue;

      const matchedViaList = ocrCodeTokens.has(itemCode);
      const matchedViaSubstring =
        itemCode.length >= 4 &&
        fullNormalizedText.length >= itemCode.length &&
        fullNormalizedText.includes(itemCode);

      if (matchedViaList || matchedViaSubstring) {
        return {
          item,
          confidence: 1.0,
          matchReason: "code",
          matchedCode: rawCode,
          matchedTokens: [rawCode],
        };
      }
    }
  }

  if (!cleanOcr) {
    return null;
  }

  // Priority 2: Token & bigram OCR fingerprint overlap
  const ocrTokens = tokenizeForFingerprint(cleanOcr);
  if (ocrTokens.length === 0) {
    return null;
  }
  const ocrTokenSet = new Set(ocrTokens);
  const ocrBigrams = buildBigrams(ocrTokens);

  let bestMatch: VaultItemMatch | null = null;

  for (const item of savedItems) {
    const itemSource = [
      item.label,
      item.fingerprint,
      ...(item.keywords ?? []),
    ]
      .filter(Boolean)
      .join(" ");
    const itemTokens = tokenizeForFingerprint(itemSource);
    if (itemTokens.length === 0) continue;

    const matchedTokens = itemTokens.filter((token) => ocrTokenSet.has(token));
    if (matchedTokens.length === 0) continue;

    // Require >= 2 meaningful tokens, or 1 specific >= 5-char token if item has only 1 token
    const firstMatch = matchedTokens[0];
    const hasMinimumEvidence =
      matchedTokens.length >= 2 ||
      (itemTokens.length === 1 &&
        matchedTokens.length === 1 &&
        firstMatch !== undefined &&
        firstMatch.length >= 5);
    if (!hasMinimumEvidence) {
      continue;
    }

    const tokenRecall = matchedTokens.length / itemTokens.length;
    const itemBigrams = buildBigrams(itemTokens);
    let bigramScore = tokenRecall;
    if (itemBigrams.size > 0) {
      let bigramHits = 0;
      for (const bg of itemBigrams) {
        if (ocrBigrams.has(bg)) bigramHits += 1;
      }
      bigramScore = bigramHits / itemBigrams.size;
    }

    const score = Number(
      Math.min(0.95, 0.72 * tokenRecall + 0.28 * bigramScore).toFixed(3)
    );

    if (score >= threshold) {
      if (
        !bestMatch ||
        score > bestMatch.confidence ||
        (score === bestMatch.confidence && item.updatedAt > bestMatch.item.updatedAt)
      ) {
        bestMatch = {
          item,
          confidence: score,
          matchReason: "fingerprint",
          matchedTokens,
        };
      }
    }
  }

  return bestMatch;
}
