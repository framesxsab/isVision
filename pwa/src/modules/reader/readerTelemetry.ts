/**
 * Reader Telemetry — Privacy-safe structured metrics for Reader and STEM navigation.
 *
 * Implements Section 42 of Phase 5:
 * Measures parse durations, block counts by type, navigation actions, and error classes
 * without storing or logging raw document contents, URLs with sensitive query strings,
 * source code, math expressions, or speech text.
 */

export interface ReaderTelemetryEvent {
  event_type: "parse" | "navigation" | "handoff" | "speech";
  source_type: "url" | "paste" | "preload" | "vision";
  total_blocks: number;
  block_type_counts?: Record<string, number>;
  nav_unit?: string;
  duration_ms?: number;
  error_class?: string;
  timestamp: number;
}

const MAX_BUFFERED_EVENTS = 50;
const eventBuffer: ReaderTelemetryEvent[] = [];

/**
 * Record a privacy-safe Reader telemetry event.
 */
export function recordReaderTelemetry(
  event: Omit<ReaderTelemetryEvent, "timestamp"> & { timestamp?: number }
): ReaderTelemetryEvent {
  const sanitized: ReaderTelemetryEvent = {
    event_type: event.event_type,
    source_type: event.source_type,
    total_blocks: Math.max(0, event.total_blocks),
    block_type_counts: event.block_type_counts ? { ...event.block_type_counts } : undefined,
    nav_unit: event.nav_unit,
    duration_ms: event.duration_ms !== undefined ? Math.max(0, Math.round(event.duration_ms)) : undefined,
    error_class: event.error_class,
    timestamp: event.timestamp ?? Date.now(),
  };

  eventBuffer.unshift(sanitized);
  if (eventBuffer.length > MAX_BUFFERED_EVENTS) {
    eventBuffer.pop();
  }

  return sanitized;
}

export function getReaderTelemetryEvents(): readonly ReaderTelemetryEvent[] {
  return eventBuffer;
}

export function getLatestReaderTelemetry(): ReaderTelemetryEvent | null {
  return eventBuffer[0] ?? null;
}

export function clearReaderTelemetry(): void {
  eventBuffer.length = 0;
}
