import { describe, expect, it } from "vitest";
import {
  getRouterBasename,
  normalizeBaseUrl,
  resolvePublicAssetUrl,
} from "./assetUrl";

describe("assetUrl subpath normalization", () => {
  it("normalizes root and subpath base URLs cleanly without double slashes", () => {
    expect(normalizeBaseUrl("/")).toBe("/");
    expect(normalizeBaseUrl("")).toBe("/");
    expect(normalizeBaseUrl("   ")).toBe("/");
    expect(normalizeBaseUrl("///")).toBe("/");

    expect(normalizeBaseUrl("/isVision/")).toBe("/isVision/");
    expect(normalizeBaseUrl("/isVision")).toBe("/isVision/");
    expect(normalizeBaseUrl("isVision")).toBe("/isVision/");
    expect(normalizeBaseUrl("///isVision///")).toBe("/isVision/");
  });

  it("resolves public asset paths cleanly under '/' and '/isVision/'", () => {
    const bases = ["/", "/isVision/", "/isVision", "isVision"];
    const expectedPrefixes = ["/", "/isVision/", "/isVision/", "/isVision/"];

    bases.forEach((base, idx) => {
      const prefix = expectedPrefixes[idx]!;
      const cases: Array<[string, string]> = [
        ["ocr/worker.min.js", `${prefix}ocr/worker.min.js`],
        ["/ocr/worker.min.js", `${prefix}ocr/worker.min.js`],
        ["ocr", `${prefix}ocr`],
        ["/ocr", `${prefix}ocr`],
        ["tables/", `${prefix}tables/`],
        ["/tables/", `${prefix}tables/`],
        ["/pdf/pdf.worker.min.mjs", `${prefix}pdf/pdf.worker.min.mjs`],
        ["liblouis/easy-api.js", `${prefix}liblouis/easy-api.js`],
        ["", prefix],
        ["/", prefix],
      ];

      for (const [input, expected] of cases) {
        const resolved = resolvePublicAssetUrl(input, base);
        expect(resolved).toBe(expected);
        expect(resolved).not.toContain("//");
      }
    });
  });

  it("computes BrowserRouter basename cleanly", () => {
    expect(getRouterBasename("/")).toBe("/");
    expect(getRouterBasename("")).toBe("/");
    expect(getRouterBasename("/isVision/")).toBe("/isVision");
    expect(getRouterBasename("/isVision")).toBe("/isVision");
    expect(getRouterBasename("isVision")).toBe("/isVision");
  });
});
