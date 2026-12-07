import { describe, it, expect, beforeEach } from "vitest";
import {
  recordVisionTelemetry,
  getVisionTelemetryEvents,
  getLatestVisionTelemetry,
  clearVisionTelemetry,
} from "./visionTelemetry";

describe("visionTelemetry", () => {
  beforeEach(() => {
    clearVisionTelemetry();
  });

  it("records sanitized telemetry without leaking image or sensitive text", () => {
    const event = recordVisionTelemetry({
      vision_mode: "describe_scene",
      capture_source: "camera",
      vision_provider: "nvidia",
      vision_duration_ms: 1250.4,
      triage_duration_ms: 320.6,
      triage_provider: "jev",
      triage_fallback: false,
      document_conversion_ms: 2.1,
      speech_start_ms: 1573.1,
      total_first_useful_audio_ms: 1573.1,
    });

    expect(event.vision_duration_ms).toBe(1250);
    expect(event.triage_duration_ms).toBe(321);
    expect(event.vision_mode).toBe("describe_scene");
    expect(event.triage_fallback).toBe(false);

    // Verify properties cannot contain arbitrary payload leaks
    const keys = Object.keys(event);
    expect(keys).not.toContain("rawImage");
    expect(keys).not.toContain("base64");
    expect(keys).not.toContain("ocrText");
    expect(keys).not.toContain("target");

    expect(getLatestVisionTelemetry()).toEqual(event);
    expect(getVisionTelemetryEvents().length).toBe(1);
  });

  it("caps the circular buffer at 50 entries", () => {
    for (let i = 0; i < 60; i++) {
      recordVisionTelemetry({
        vision_mode: "read_text",
        capture_source: "upload",
        vision_provider: "nvidia",
        vision_duration_ms: 100 + i,
        triage_duration_ms: 50,
        triage_provider: "jev",
        triage_fallback: false,
        document_conversion_ms: 1,
        speech_start_ms: 150 + i,
        total_first_useful_audio_ms: 150 + i,
      });
    }

    const events = getVisionTelemetryEvents();
    expect(events.length).toBe(50);
    expect(events[0]?.vision_duration_ms).toBe(159);
  });
});
