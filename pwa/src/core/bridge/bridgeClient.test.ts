/**
 * Unit tests for BridgeClient, BridgeProtocol, and BridgeStore.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useBridgeStore } from "./bridgeStore";
import { bridgeClient } from "./bridgeClient";
import {
  buildHello,
  buildAuthenticate,
  buildSendBlock,
  buildSendFrame,
  buildClearDisplay,
  PROTOCOL_NAME,
  PROTOCOL_VERSION,
} from "./bridgeProtocol";
import { recordBridgeTelemetry, getBridgeTelemetrySnapshot, clearBridgeTelemetry } from "./bridgeTelemetry";

describe("Bridge Protocol Message Builders", () => {
  it("builds a valid hello envelope", () => {
    const msg = buildHello();
    expect(msg.protocol).toBe(PROTOCOL_NAME);
    expect(msg.version).toBe(PROTOCOL_VERSION);
    expect(msg.type).toBe("hello");
    expect(msg.client).toBe("isvision-pwa");
    expect(msg.id).toMatch(/^hello-/);
  });

  it("builds an authenticate envelope with trimmed token", () => {
    const msg = buildAuthenticate("sess-999", "  secret-token  ");
    expect(msg.type).toBe("authenticate");
    expect(msg.sessionId).toBe("sess-999");
    expect(msg.token).toBe("secret-token");
  });

  it("builds a send_document_block envelope", () => {
    const msg = buildSendBlock({
      id: "block-code-1",
      type: "code",
      text: "console.log('hi');",
      recommendedBrailleMode: "g1",
    });
    expect(msg.type).toBe("send_document_block");
    expect(msg.block.id).toBe("block-code-1");
    expect(msg.block.type).toBe("code");
    expect(msg.block.recommendedBrailleMode).toBe("g1");
  });

  it("builds a send_braille_frame envelope with sequence", () => {
    const msg = buildSendFrame(
      {
        index: 0,
        cellStart: 0,
        masks: [1, 3, 9],
      },
      42
    );
    expect(msg.type).toBe("send_braille_frame");
    expect(msg.sequence).toBe(42);
    expect(msg.frame.masks).toEqual([1, 3, 9]);
  });

  it("builds a clear_display envelope", () => {
    const msg = buildClearDisplay();
    expect(msg.type).toBe("clear_display");
  });
});

describe("BridgeStore & State Transitions", () => {
  beforeEach(() => {
    useBridgeStore.getState().reset();
  });

  it("starts in disabled state", () => {
    const s = useBridgeStore.getState();
    expect(s.state).toBe("disabled");
    expect(s.capabilities).toBeNull();
  });

  it("updates states and capabilities correctly", () => {
    const store = useBridgeStore.getState();
    store.setState("connecting");
    expect(useBridgeStore.getState().state).toBe("connecting");

    store.setCapabilities({
      braille: true,
      tactileFrames: true,
      brltty: true,
      serial: false,
      mock: false,
      cellCount: 40,
      dotCount: 8,
      deviceName: "BRLTTY Braille Edge 40",
      supportsText: true,
      supportsFrames: true,
    });

    const current = useBridgeStore.getState();
    expect(current.capabilities?.brltty).toBe(true);
    expect(current.capabilities?.cellCount).toBe(40);
  });

  it("records and clears telemetry without logging user text", () => {
    clearBridgeTelemetry();
    recordBridgeTelemetry({
      state: "ready",
      adapterType: "Mock Braille",
      cellCount: 40,
    });
    const snaps = getBridgeTelemetrySnapshot();
    expect(snaps.length).toBe(1);
    expect(snaps[0]?.state).toBe("ready");
    expect(snaps[0]?.cellCount).toBe(40);
    expect((snaps[0] as any).text).toBeUndefined();
    expect((snaps[0] as any).token).toBeUndefined();
  });
});

describe("BridgeClient Lifecycle with Mocked WebSocket", () => {
  let mockWsInstance: any = null;

  beforeEach(() => {
    useBridgeStore.getState().reset();

    class FakeWebSocket {
      public static readonly CONNECTING = 0;
      public static readonly OPEN = 1;
      public static readonly CLOSING = 2;
      public static readonly CLOSED = 3;

      public readyState: number = 0; // CONNECTING
      public onopen: (() => void) | null = null;
      public onmessage: ((event: { data: string }) => void) | null = null;
      public onerror: (() => void) | null = null;
      public onclose: ((event: { code: number }) => void) | null = null;
      public sent: string[] = [];

      constructor(public url: string) {
        mockWsInstance = this;
        setTimeout(() => {
          this.readyState = 1; // OPEN
          this.onopen?.();
        }, 5);
      }

      send(data: string) {
        this.sent.push(data);
      }

      close(code = 1000) {
        this.readyState = 3; // CLOSED
        this.onclose?.({ code });
      }
    }

    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    bridgeClient.disconnect();
    vi.unstubAllGlobals();
  });

  it("initiates connection and sends hello message", async () => {
    bridgeClient.connect("ws://127.0.0.1:8765");
    expect(useBridgeStore.getState().state).toBe("connecting");

    await new Promise((r) => setTimeout(r, 15));
    expect(mockWsInstance.sent.length).toBe(1);
    const hello = JSON.parse(mockWsInstance.sent[0]);
    expect(hello.type).toBe("hello");
  });

  it("transitions to pairing when hello_ack indicates authRequired", async () => {
    bridgeClient.connect("ws://127.0.0.1:8765");
    await new Promise((r) => setTimeout(r, 15));

    // Simulate hello_ack from companion
    mockWsInstance.onmessage({
      data: JSON.stringify({
        protocol: "isvision-bridge",
        version: "1.0",
        type: "hello_ack",
        sessionId: "sess-abc",
        authRequired: true,
        capabilities: {
          braille: true,
          tactileFrames: true,
          brltty: false,
          serial: false,
          mock: true,
          cellCount: 40,
          dotCount: 8,
          deviceName: "Mock",
          supportsText: true,
          supportsFrames: true,
        },
      }),
    });

    expect(useBridgeStore.getState().state).toBe("pairing");
    expect(useBridgeStore.getState().sessionId).toBe("sess-abc");

    // Submit token
    bridgeClient.authenticate("pairing-secret-789");
    expect(mockWsInstance.sent.length).toBe(2);
    const authSent = JSON.parse(mockWsInstance.sent[1]);
    expect(authSent.type).toBe("authenticate");
    expect(authSent.token).toBe("pairing-secret-789");

    // Simulate auth_ack
    mockWsInstance.onmessage({
      data: JSON.stringify({
        protocol: "isvision-bridge",
        version: "1.0",
        type: "auth_ack",
        status: "authenticated",
        capabilities: {
          braille: true,
          tactileFrames: true,
          brltty: false,
          serial: false,
          mock: true,
          cellCount: 40,
          dotCount: 8,
          deviceName: "Mock",
          supportsText: true,
          supportsFrames: true,
        },
      }),
    });

    expect(useBridgeStore.getState().state).toBe("ready");
  });

  it("sends structured document blocks when ready", async () => {
    bridgeClient.connect("ws://127.0.0.1:8765");
    await new Promise((r) => setTimeout(r, 15));

    // Simulate hello_ack with authRequired: false (or auth_ack)
    mockWsInstance.onmessage({
      data: JSON.stringify({
        protocol: "isvision-bridge",
        version: "1.0",
        type: "hello_ack",
        sessionId: "sess-123",
        authRequired: false,
        capabilities: {
          braille: true,
          tactileFrames: true,
          brltty: false,
          serial: false,
          mock: true,
          cellCount: 40,
          dotCount: 8,
          deviceName: "Mock",
          supportsText: true,
          supportsFrames: true,
        },
      }),
    });

    expect(useBridgeStore.getState().state).toBe("ready");

    const sent = bridgeClient.sendBlock({
      id: "b-1",
      type: "code",
      text: "let x = 10;",
    });

    expect(sent).toBe(true);
    const lastSent = JSON.parse(mockWsInstance.sent[mockWsInstance.sent.length - 1]);
    expect(lastSent.type).toBe("send_document_block");
    expect(lastSent.block.text).toBe("let x = 10;");
  });

  it("handles disconnect and reset cleanly", async () => {
    bridgeClient.connect("ws://127.0.0.1:8765");
    await new Promise((r) => setTimeout(r, 15));

    bridgeClient.disconnect();
    expect(useBridgeStore.getState().state).toBe("disconnected");
    expect(useBridgeStore.getState().capabilities).toBeNull();
  });
});
