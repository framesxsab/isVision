import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AriaLiveProvider,
  createAnnouncementDeduplicator,
  createAriaLiveChannel,
  DEFAULT_DEDUPE_WINDOW_MS,
  useAnnounce,
} from "./AriaLive";
import { getNextRovingIndex, resolveOnboardingFastPath } from "./rovingFocus";
import { getRouteTitle } from "../hooks/useRouteAnnounce";

describe("createAnnouncementDeduplicator", () => {
  it("suppresses identical consecutive messages within the 400ms window and allows them after", () => {
    const dedupe = createAnnouncementDeduplicator(DEFAULT_DEDUPE_WINDOW_MS);

    expect(dedupe.shouldAnnounce("Loaded document", "polite", 1000)).toBe(true);
    expect(dedupe.shouldAnnounce("Loaded document", "polite", 1200)).toBe(false);
    expect(dedupe.shouldAnnounce("  Loaded document  ", "polite", 1399)).toBe(false);
    expect(dedupe.shouldAnnounce("Loaded document", "polite", 1400)).toBe(true);
  });

  it("allows distinct consecutive messages within the window", () => {
    const dedupe = createAnnouncementDeduplicator();

    expect(
      dedupe.shouldAnnounce(
        "Screen Reader Mode enabled. Built-in speech muted.",
        "polite",
        1000
      )
    ).toBe(true);
    expect(
      dedupe.shouldAnnounce(
        "Screen Reader Mode disabled. Built-in speech active.",
        "polite",
        1100
      )
    ).toBe(true);
    expect(
      dedupe.shouldAnnounce(
        "Clinic session ended. All session data wiped.",
        "polite",
        1150
      )
    ).toBe(true);
  });

  it("tracks polite and assertive channels independently and rejects empty strings", () => {
    const dedupe = createAnnouncementDeduplicator();

    expect(dedupe.shouldAnnounce("   ", "polite", 1000)).toBe(false);
    expect(dedupe.shouldAnnounce("Alert message", "polite", 1000)).toBe(true);
    expect(dedupe.shouldAnnounce("Alert message", "assertive", 1050)).toBe(true);
    expect(dedupe.shouldAnnounce("Alert message", "assertive", 1200)).toBe(false);

    dedupe.reset();
    expect(dedupe.shouldAnnounce("Alert message", "assertive", 1250)).toBe(true);
  });
});

describe("getNextRovingIndex", () => {
  it("wraps cleanly for ArrowRight/ArrowLeft and jumps for Home/End", () => {
    expect(getNextRovingIndex("ArrowRight", 0, 3)).toBe(1);
    expect(getNextRovingIndex("ArrowRight", 2, 3)).toBe(0);
    expect(getNextRovingIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(getNextRovingIndex("ArrowLeft", 2, 3)).toBe(1);
    expect(getNextRovingIndex("Home", 2, 3)).toBe(0);
    expect(getNextRovingIndex("End", 0, 3)).toBe(2);
  });

  it("returns null for unrelated keys or empty collections", () => {
    expect(getNextRovingIndex("Enter", 0, 3)).toBeNull();
    expect(getNextRovingIndex("ArrowDown", 0, 3)).toBeNull();
    expect(getNextRovingIndex("ArrowRight", 0, 0)).toBeNull();
  });
});

describe("getRouteTitle", () => {
  it("returns known titles for all primary and secondary routes and falls back to Page", () => {
    expect(getRouteTitle("/reader")).toBe("Accessible Reader");
    expect(getRouteTitle("/ai-vision")).toBe("AI Vision");
    expect(getRouteTitle("/tactile-output")).toBe("Tactile Lab");
    expect(getRouteTitle("/settings")).toBe("Settings");
    expect(getRouteTitle("/vault")).toBe("Personal Vault");
    expect(getRouteTitle("/touch-explorer")).toBe("Touch Explorer");
    expect(getRouteTitle("/shortcuts")).toBe("Keyboard Shortcuts");
    expect(getRouteTitle("/device-diagnostics")).toBe("Device Diagnostics");
    expect(getRouteTitle("/unknown-path")).toBe("Page");
  });
});

describe("resolveOnboardingFastPath", () => {
  it("defaults to /reader unless a specific safe destination route was requested", () => {
    expect(resolveOnboardingFastPath(null)).toBe("/reader");
    expect(resolveOnboardingFastPath("/")).toBe("/reader");
    expect(resolveOnboardingFastPath("/onboarding?restart=1")).toBe("/reader");
    expect(resolveOnboardingFastPath("//evil.example")).toBe("/reader");
    expect(resolveOnboardingFastPath("https://evil.example")).toBe("/reader");
    expect(resolveOnboardingFastPath("/vault")).toBe("/vault");
    expect(resolveOnboardingFastPath("/ai-vision")).toBe("/ai-vision");
  });
});

describe("createAriaLiveChannel & AriaLiveProvider isolation", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("clears then emits normalized text after 50ms independently per channel and stops after dispose", () => {
    vi.useFakeTimers();
    const channel = createAriaLiveChannel();
    const notifications: Array<{ polite: string; assertive: string }> = [];
    const unsubscribe = channel.subscribe(() => {
      notifications.push(channel.getSnapshot());
    });

    expect(channel.announce("Loaded 10 mg doc", "polite")).toBe(true);
    expect(channel.announce("Loaded 10 mg doc", "polite")).toBe(false);
    expect(channel.announce("Urgent alert", "assertive")).toBe(true);

    expect(channel.getSnapshot()).toEqual({ polite: "", assertive: "" });
    vi.advanceTimersByTime(50);
    expect(channel.getSnapshot()).toEqual({
      polite: "Loaded 10 milligrams doc",
      assertive: "Urgent alert",
    });

    vi.advanceTimersByTime(400);
    expect(channel.announce("Next item", "polite")).toBe(true);
    expect(channel.getSnapshot().polite).toBe("");

    channel.dispose();
    vi.advanceTimersByTime(50);
    expect(channel.getSnapshot().polite).toBe("");
    expect(channel.announce("After dispose", "polite")).toBe(false);
    expect(notifications.length).toBeGreaterThan(0);
    unsubscribe();
  });

  it("does not re-render AriaLiveProvider consumers when announce() fires", () => {
    vi.useFakeTimers();
    let renderCount = 0;
    let capturedAnnounce: ((msg: string) => void) | null = null;

    function Consumer() {
      renderCount += 1;
      capturedAnnounce = useAnnounce();
      return createElement("div", { "data-testid": "consumer" }, "ready");
    }

    const html = renderToStaticMarkup(
      createElement(AriaLiveProvider, null, createElement(Consumer))
    );

    expect(renderCount).toBe(1);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-atomic="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain('role="alert"');

    capturedAnnounce!("Updated status");
    vi.advanceTimersByTime(60);
    expect(renderCount).toBe(1);
  });
});
