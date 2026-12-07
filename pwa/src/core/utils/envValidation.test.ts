import { afterEach, describe, expect, it, vi } from "vitest";
import { validateEnvironment } from "./envValidation";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("validateEnvironment", () => {
  it("returns all checks with a checkedAt timestamp", () => {
    const report = validateEnvironment();
    expect(report.checks.length).toBeGreaterThanOrEqual(5);
    expect(typeof report.checkedAt).toBe("number");
    expect(report.checkedAt).toBeLessThanOrEqual(Date.now());
  });

  it("reports secure context as passed when window.isSecureContext is true", () => {
    vi.stubGlobal("window", { isSecureContext: true, speechSynthesis: {} });
    const report = validateEnvironment();
    const check = report.checks.find((c) => c.id === "secure-context");
    expect(check?.passed).toBe(true);
  });

  it("reports secure context as failed when window.isSecureContext is false", () => {
    vi.stubGlobal("window", { isSecureContext: false });
    const report = validateEnvironment();
    const check = report.checks.find((c) => c.id === "secure-context");
    expect(check?.passed).toBe(false);
    expect(check?.suggestion).toContain("HTTPS");
  });

  it("reports service worker API availability based on navigator", () => {
    vi.stubGlobal("navigator", { serviceWorker: {} });
    const report = validateEnvironment();
    const check = report.checks.find((c) => c.id === "service-worker-api");
    expect(check?.passed).toBe(true);
  });

  it("reports service worker API as unavailable when navigator lacks it", () => {
    vi.stubGlobal("navigator", {});
    const report = validateEnvironment();
    const check = report.checks.find((c) => c.id === "service-worker-api");
    expect(check?.passed).toBe(false);
  });

  it("reports cache storage based on globalThis.caches", () => {
    vi.stubGlobal("caches", { match: async () => undefined });
    const report = validateEnvironment();
    const check = report.checks.find((c) => c.id === "cache-storage-api");
    expect(check?.passed).toBe(true);
  });

  it("allPassed is true only when every check passes", () => {
    // In a bare test env, at least secure context or speech synthesis will fail
    const report = validateEnvironment();
    const expectedAll = report.checks.every((c) => c.passed);
    expect(report.allPassed).toBe(expectedAll);
  });

  it("each check has required fields", () => {
    const report = validateEnvironment();
    for (const check of report.checks) {
      expect(typeof check.id).toBe("string");
      expect(typeof check.label).toBe("string");
      expect(typeof check.passed).toBe("boolean");
      expect(typeof check.reason).toBe("string");
      expect(typeof check.suggestion).toBe("string");
    }
  });
});
