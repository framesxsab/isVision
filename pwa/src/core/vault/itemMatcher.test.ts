import { describe, expect, it } from "vitest";
import {
  buildOcrFingerprint,
  detectCodesOpportunistically,
  extractCodesFromText,
  matchCapturedItem,
  normalizeCode,
  type VaultKnownItem,
} from "./itemMatcher";

function makeItem(overrides: Partial<VaultKnownItem> = {}): VaultKnownItem {
  const now = 1_700_000_000_000;
  const label = overrides.label ?? "Blood Pressure Tablet";
  const keywords = overrides.keywords ?? ["lisinopril", "10mg", "evening"];
  return {
    id: overrides.id ?? "item-1",
    label,
    spokenNote: overrides.spokenNote ?? "Take 1 tablet after dinner",
    category: overrides.category ?? "medication",
    codes: overrides.codes ?? ["RX482910"],
    keywords,
    fingerprint: overrides.fingerprint ?? buildOcrFingerprint(label, keywords),
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

describe("itemMatcher", () => {
  it("prioritizes exact normalized code match over fingerprint overlap", () => {
    const bpMed = makeItem({
      id: "bp",
      label: "Lisinopril 10mg",
      spokenNote: "Evening blood pressure tablet",
      codes: ["RX-482910"],
      keywords: ["lisinopril", "10mg"],
    });
    const vitamin = makeItem({
      id: "vit",
      label: "Vitamin D3 2000 IU",
      spokenNote: "Morning supplement bottle",
      codes: ["UPC998877"],
      keywords: ["vitamin", "supplement", "2000", "morning"],
    });

    const match = matchCapturedItem(
      "Vitamin D3 Supplement Bottle NDC ref RX 482910",
      [],
      [vitamin, bpMed]
    );

    expect(match).not.toBeNull();
    expect(match?.item.id).toBe("bp");
    expect(match?.matchReason).toBe("code");
    expect(match?.confidence).toBe(1);
    expect(normalizeCode(match?.matchedCode ?? "")).toBe("RX482910");
  });

  it("matches detected BarcodeDetector code arrays directly", () => {
    const pantry = makeItem({
      id: "tea",
      label: "Chamomile Tea Box",
      category: "household",
      codes: ["036000291452"],
      keywords: ["chamomile", "herbal", "tea"],
    });

    const match = matchCapturedItem("Herbal Infusion", ["036000-291452"], [pantry]);
    expect(match?.item.id).toBe("tea");
    expect(match?.matchReason).toBe("code");
    expect(match?.confidence).toBe(1);
  });

  it("matches by OCR fingerprint tokens and bigrams cleanly", () => {
    const bpMed = makeItem({
      id: "bp",
      label: "Lisinopril 10mg Tablet",
      codes: [],
      keywords: ["lisinopril", "10mg", "tablet", "walgreens"],
    });

    const match = matchCapturedItem(
      "WALGREENS PHARMACY LISINOPRIL 10MG TABLET TAKE ONE BY MOUTH",
      [],
      [bpMed]
    );

    expect(match).not.toBeNull();
    expect(match?.item.id).toBe("bp");
    expect(match?.matchReason).toBe("fingerprint");
    expect(match?.confidence).toBeGreaterThanOrEqual(0.45);
    expect(match?.matchedTokens).toEqual(
      expect.arrayContaining(["lisinopril", "10mg", "tablet"])
    );
  });

  it("rejects low-overlap captures to prevent false positives", () => {
    const bpMed = makeItem({
      id: "bp",
      label: "Blood Pressure Tablet",
      codes: ["RX482910"],
      keywords: ["lisinopril", "10mg", "blood", "pressure", "tablet"],
    });

    const noMatch = matchCapturedItem(
      "Grocery receipt orange juice and sourdough bread",
      [],
      [bpMed]
    );
    expect(noMatch).toBeNull();

    // Only 1 generic token overlap out of many -> must reject
    const weakOverlap = matchCapturedItem(
      "Artisan blood orange sparkling beverage",
      [],
      [bpMed]
    );
    expect(weakOverlap).toBeNull();
  });

  it("handles empty inputs and unsupported BarcodeDetector gracefully", async () => {
    expect(matchCapturedItem("", [], [makeItem()])).toBeNull();
    expect(matchCapturedItem("Lisinopril 10mg", [], [])).toBeNull();
    expect(extractCodesFromText("")).toEqual([]);

    const codes = await detectCodesOpportunistically({});
    expect(Array.isArray(codes)).toBe(true);
    expect(codes).toEqual([]);
  });
});
