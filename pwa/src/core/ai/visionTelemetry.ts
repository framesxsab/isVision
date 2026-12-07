/**
 * Vision Telemetry — Privacy-safe structured metrics for Task-Oriented AI Vision.
 *
 * Implements Section 19 of Step 11:
 * Measures execution durations, pipeline milestones, and error classes without
 * storing or logging raw images, base64 buffers, full scene descriptions, OCR
 * text, or user target queries.
 */

export interface VisionTelemetryEvent {
  vision_mode: string;
  capture_source: "camera" | "upload";
  vision_provider: string;
  vision_duration_ms: number;
  triage_duration_ms: number;
  triage_provider: string;
  triage_fallback: boolean;
  document_conversion_ms: number;
  speech_start_ms: number;
  total_first_useful_audio_ms: number;
  error_class?: string;
  timestamp: number;
}

const MAX_BUFFERED_EVENTS = 50;
const eventBuffer: VisionTelemetryEvent[] = [];

/**
 * Record a privacy-safe telemetry event.
 */
export function recordVisionTelemetry(
  event: Omit<VisionTelemetryEvent, "timestamp"> & { timestamp?: number }
): VisionTelemetryEvent {
  const sanitized: VisionTelemetryEvent = {
    vision_mode: event.vision_mode,
    capture_source: event.capture_source,
    vision_provider: event.vision_provider || "unknown",
    vision_duration_ms: Math.max(0, Math.round(event.vision_duration_ms)),
    triage_duration_ms: Math.max(0, Math.round(event.triage_duration_ms)),
    triage_provider: event.triage_provider || "unknown",
    triage_fallback: Boolean(event.triage_fallback),
    document_conversion_ms: Math.max(0, Math.round(event.document_conversion_ms)),
    speech_start_ms: Math.max(0, Math.round(event.speech_start_ms)),
    total_first_useful_audio_ms: Math.max(
      0,
      Math.round(event.total_first_useful_audio_ms)
    ),
    error_class: event.error_class,
    timestamp: event.timestamp ?? Date.now(),
  };

  eventBuffer.unshift(sanitized);
  if (eventBuffer.length > MAX_BUFFERED_EVENTS) {
    eventBuffer.pop();
  }

  return sanitized;
}

/**
 * Retrieve recent telemetry events.
 */
export function getVisionTelemetryEvents(): readonly VisionTelemetryEvent[] {
  return eventBuffer;
}

/**
 * Retrieve the most recent event.
 */
export function getLatestVisionTelemetry(): VisionTelemetryEvent | null {
  return eventBuffer[0] ?? null;
}

/**
 * Clear the in-memory telemetry buffer.
 */
export function clearVisionTelemetry(): void {
  eventBuffer.length = 0;
}
