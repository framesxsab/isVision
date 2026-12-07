/**
 * Tests for BridgeTransport implementations and RuntimeCapabilities.
 *
 * Complies with Phase 8 Master Instructions (Articles 6, 7, 37, 38).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  WebSocketBridgeTransport,
  TauriBridgeTransport,
} from "./transport";
import {
  detectRuntimeCapabilities,
  getRuntimeCapabilities,
  setMockRuntimeCapabilities,
} from "../platform/runtimeCapabilities";

describe("RuntimeCapabilities Detection", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    setMockRuntimeCapabilities(null);
    vi.unstubAllGlobals();
  });

  it("detects web runtime by default in standard browser environment", () => {
    const caps = detectRuntimeCapabilities();
    expect(caps.runtime).toBe("web");
    expect(caps.desktop).toBe(false);
    expect(caps.nativeBridge).toBe(false);
    expect(caps.browserLoopback).toBe(true);
  });

  it("detects desktop runtime when __TAURI__ is present in window", () => {
    vi.stubGlobal("window", { __TAURI__: {} });
    const caps = detectRuntimeCapabilities();
    expect(caps.runtime).toBe("desktop");
    expect(caps.desktop).toBe(true);
    expect(caps.nativeBridge).toBe(true);
    expect(caps.browserLoopback).toBe(false);
  });

  it("detects desktop runtime when __TAURI_INTERNALS__ is present in window", () => {
    vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke: vi.fn() } });
    const caps = detectRuntimeCapabilities();
    expect(caps.runtime).toBe("desktop");
    expect(caps.desktop).toBe(true);
    expect(caps.nativeBridge).toBe(true);
  });

  it("allows overriding runtime capabilities for tests", () => {
    setMockRuntimeCapabilities({
      runtime: "desktop",
      desktop: true,
      nativeBridge: true,
      browserLoopback: false,
      webHid: true,
      webSerial: true,
    });
    const caps = getRuntimeCapabilities();
    expect(caps.runtime).toBe("desktop");
    expect(caps.webHid).toBe(true);
  });
});

describe("WebSocketBridgeTransport", () => {
  let mockWsInstance: any = null;

  beforeEach(() => {
    class FakeWebSocket {
      public static readonly CONNECTING = 0;
      public static readonly OPEN = 1;
      public static readonly CLOSING = 2;
      public static readonly CLOSED = 3;

      public readyState: number = 0;
      public onopen: (() => void) | null = null;
      public onmessage: ((event: { data: string }) => void) | null = null;
      public onerror: (() => void) | null = null;
      public onclose: ((event: { code: number }) => void) | null = null;
      public sent: string[] = [];

      constructor(public url: string) {
        mockWsInstance = this;
        setTimeout(() => {
          this.readyState = 1;
          this.onopen?.();
        }, 5);
      }

      send(data: string) {
        this.sent.push(data);
      }

      close(code = 1000) {
        this.readyState = 3;
        this.onclose?.({ code });
      }
    }

    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("connects, changes state, and receives messages", async () => {
    const transport = new WebSocketBridgeTransport();
    expect(transport.type).toBe("websocket");

    const states: string[] = [];
    transport.onStateChange((s) => states.push(s));

    const messages: any[] = [];
    transport.onMessage((m) => messages.push(m));

    await transport.connect("ws://127.0.0.1:8765");
    expect(states).toContain("connecting");
    expect(states).toContain("connected");

    // Simulate incoming message
    mockWsInstance.onmessage({
      data: JSON.stringify({ type: "hello_ack", sessionId: "sess-1" }),
    });
    expect(messages.length).toBe(1);
    expect(messages[0].type).toBe("hello_ack");

    // Send outgoing message
    await transport.send({ type: "hello" });
    expect(mockWsInstance.sent.length).toBe(1);
    expect(JSON.parse(mockWsInstance.sent[0]).type).toBe("hello");

    // Disconnect
    await transport.disconnect();
    expect(states).toContain("disconnected");
  });

  it("handles connection errors properly", async () => {
    class FailingWebSocket {
      public readyState = 0;
      public onerror: (() => void) | null = null;
      constructor() {
        setTimeout(() => {
          this.onerror?.();
        }, 5);
      }
    }
    vi.stubGlobal("WebSocket", FailingWebSocket);

    const transport = new WebSocketBridgeTransport();
    const errors: Array<{ code: string; msg: string }> = [];
    transport.onError((code, msg) => errors.push({ code, msg }));

    await expect(transport.connect("ws://invalid")).rejects.toThrow();
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]!.code).toBe("CONNECTION_FAILED");
  });
});

describe("TauriBridgeTransport", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("connects in mock mode and provides simulated desktop hello_ack", async () => {
    const transport = new TauriBridgeTransport();
    expect(transport.type).toBe("tauri");

    const states: string[] = [];
    transport.onStateChange((s) => states.push(s));

    const messages: any[] = [];
    transport.onMessage((m) => messages.push(m));

    await transport.connect();
    expect(states).toContain("connected");

    // Send hello message
    await transport.send({ type: "hello" });
    expect(messages.length).toBe(1);
    expect(messages[0].type).toBe("hello_ack");
    expect(messages[0].authRequired).toBe(false); // No manual pairing in desktop mode!
    expect(messages[0].capabilities.deviceName).toBe("Tauri Native Desktop Relay");
    expect(messages[0].capabilities.cellCount).toBe(40);

    // Send frame
    await transport.send({ type: "send_braille_frame", frame: { index: 5, cellStart: 0, masks: [1] } });
    expect(messages.length).toBe(2);
    expect(messages[1].type).toBe("frame_ack");
    expect(messages[1].index).toBe(5);

    // Clear display
    await transport.send({ type: "clear_display" });
    expect(messages.length).toBe(3);
    expect(messages[2].type).toBe("clear_ack");

    await transport.disconnect();
    expect(states).toContain("disconnected");
  });

  it("invokes native __TAURI_INTERNALS__ when present in window", async () => {
    const mockInvoke = vi.fn().mockImplementation(async (cmd: string, args?: any) => {
      if (cmd === "isvision_bridge_connect") {
        return { status: "ok" };
      }
      if (cmd === "isvision_bridge_send") {
        if (args.message.type === "hello") {
          return {
            type: "hello_ack",
            protocol: "isvision-bridge",
            version: "1.0",
            authRequired: false,
            capabilities: {
              braille: true,
              tactileFrames: true,
              brltty: true,
              serial: false,
              mock: false,
              cellCount: 80,
              dotCount: 8,
              deviceName: "Native BrlAPI 80-cell",
              supportsText: true,
              supportsFrames: true,
            },
          };
        }
      }
      return null;
    });

    (window as any).__TAURI_INTERNALS__ = { invoke: mockInvoke };

    const transport = new TauriBridgeTransport();
    const messages: any[] = [];
    transport.onMessage((m) => messages.push(m));

    await transport.connect();
    expect(mockInvoke).toHaveBeenCalledWith("isvision_bridge_connect");

    await transport.send({ type: "hello" });
    expect(mockInvoke).toHaveBeenCalledWith("isvision_bridge_send", { message: { type: "hello" } });
    expect(messages.length).toBe(1);
    expect(messages[0].capabilities.cellCount).toBe(80);
  });

  it("retrieves diagnostics and exports report via TauriBridgeTransport", async () => {
    const transport = new TauriBridgeTransport();
    await transport.connect();

    const diag = await transport.getDiagnostics();
    expect(diag).toBeDefined();
    expect(diag.desktopVersion).toBe("0.3.0");
    expect(diag.runtimeTransport).toBe("stdio");
    expect(diag.simulationMode).toBe(true);

    const exported = await transport.exportDiagnostics();
    expect(typeof exported).toBe("string");
    const parsed = JSON.parse(exported);
    expect(parsed.desktopVersion).toBe("0.3.0");
    expect(parsed.runtimeTransport).toBe("stdio");

    const restarted = await transport.restartSidecar();
    expect(restarted).toBe(true);
  });
});
