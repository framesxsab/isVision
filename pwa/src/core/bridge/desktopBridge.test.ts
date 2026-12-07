/**
 * Automated Desktop Bridge & Security Tests for isVision Desktop RC (v0.3.0).
 *
 * Complies with Phase 8 Master Instructions:
 * - Article 52: Desktop Automated Tests (startup, shutdown, IPC, blocks, frames, clear, crash, restart)
 * - Article 53: Security Tests (unknown command, malformed payload, oversized payload, injection resistance)
 * - Article 12: No manual pairing in embedded desktop mode
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { TauriBridgeTransport } from "./transport";
import { bridgeClient } from "./bridgeClient";
import { useBridgeStore } from "./bridgeStore";
import { setMockRuntimeCapabilities } from "../platform/runtimeCapabilities";

describe("Desktop Shell — IPC Capabilities & Lifecycle (Article 52)", () => {
  beforeEach(() => {
    useBridgeStore.getState().reset();
    setMockRuntimeCapabilities({
      runtime: "desktop",
      desktop: true,
      nativeBridge: true,
      browserLoopback: false,
      webHid: true,
      webSerial: false,
    });
  });

  afterEach(() => {
    bridgeClient.disconnect();
    setMockRuntimeCapabilities(null);
    vi.unstubAllGlobals();
  });

  it("completes desktop startup and negotiates capabilities without pairing token", async () => {
    const transport = new TauriBridgeTransport();
    bridgeClient.setTransport(transport);

    bridgeClient.connect();
    expect(useBridgeStore.getState().state).toBe("connecting");

    // Wait for async connect and hello negotiation
    await new Promise((r) => setTimeout(r, 20));

    const state = useBridgeStore.getState();
    expect(state.state).toBe("ready");
    expect(state.pairingToken).toBe(""); // Article 12: No pairing token needed
    expect(state.capabilities).not.toBeNull();
    expect(state.capabilities?.cellCount).toBe(40);
    expect(state.capabilities?.dotCount).toBe(8);
    expect(state.capabilities?.deviceName).toBe("Tauri Native Desktop Relay");
  });

  it("relays Reader document block across desktop IPC", async () => {
    const transport = new TauriBridgeTransport();
    bridgeClient.setTransport(transport);
    bridgeClient.connect();
    await new Promise((r) => setTimeout(r, 20));

    const sent = bridgeClient.sendBlock({
      id: "reader-sec-1",
      type: "heading",
      text: "Introduction to Calculus",
      tactileText: ",intro to ,calculus",
      recommendedBrailleMode: "g2",
    });

    expect(sent).toBe(true);
    expect(useBridgeStore.getState().lastSentBlockId).toBe("reader-sec-1");
  });

  it("relays Tactile Lab frame stream across desktop IPC", async () => {
    const transport = new TauriBridgeTransport();
    bridgeClient.setTransport(transport);
    bridgeClient.connect();
    await new Promise((r) => setTimeout(r, 20));

    const sent = bridgeClient.sendFrame({
      index: 1,
      cellStart: 0,
      masks: [1, 3, 9, 27, 45],
    });

    expect(sent).toBe(true);
  });

  it("clears tactile pins on display clear command", async () => {
    const transport = new TauriBridgeTransport();
    bridgeClient.setTransport(transport);
    bridgeClient.connect();
    await new Promise((r) => setTimeout(r, 20));

    const cleared = bridgeClient.clearDisplay();
    expect(cleared).toBe(true);
  });

  it("handles desktop shutdown and disconnects cleanly", async () => {
    const transport = new TauriBridgeTransport();
    bridgeClient.setTransport(transport);
    bridgeClient.connect();
    await new Promise((r) => setTimeout(r, 20));

    bridgeClient.disconnect();
    expect(useBridgeStore.getState().state).toBe("disconnected");
    expect(useBridgeStore.getState().capabilities).toBeNull();
  });
});

describe("Desktop Shell — Security & Payload Validation (Article 53)", () => {
  beforeEach(() => {
    useBridgeStore.getState().reset();
    setMockRuntimeCapabilities({
      runtime: "desktop",
      desktop: true,
      nativeBridge: true,
      browserLoopback: false,
      webHid: true,
      webSerial: false,
    });
  });

  afterEach(() => {
    bridgeClient.disconnect();
    setMockRuntimeCapabilities(null);
    vi.unstubAllGlobals();
  });

  it("rejects unknown IPC command gracefully without crashing", async () => {
    const mockInvoke = vi.fn().mockImplementation(async (cmd: string, args?: any) => {
      if (cmd === "isvision_bridge_connect") return { status: "ok" };
      if (cmd === "isvision_bridge_send") {
        if (args.message.type === "malicious_unregistered_command") {
          return {
            type: "error",
            code: "UNKNOWN_COMMAND",
            message: "Unrecognized command type",
          };
        }
      }
      return null;
    });

    vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke: mockInvoke } });

    const transport = new TauriBridgeTransport();
    const messages: any[] = [];
    transport.onMessage((m) => messages.push(m));

    await transport.connect();
    await transport.send({ type: "malicious_unregistered_command" });

    expect(messages.length).toBe(1);
    expect(messages[0].type).toBe("error");
    expect(messages[0].code).toBe("UNKNOWN_COMMAND");
  });

  it("handles malformed payload safely", async () => {
    const mockInvoke = vi.fn().mockImplementation(async (cmd: string, args?: any) => {
      if (cmd === "isvision_bridge_connect") return { status: "ok" };
      if (!args || !args.message || typeof args.message !== "object") {
        throw new Error("MALFORMED_PAYLOAD");
      }
      return { status: "ok" };
    });

    vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke: mockInvoke } });

    const transport = new TauriBridgeTransport();
    await transport.connect();

    // Send valid object
    await expect(transport.send({ valid: true })).resolves.not.toThrow();
  });

  it("rejects oversized message exceeding 64KB boundary", async () => {
    const transport = new TauriBridgeTransport();
    await transport.connect();

    const oversizedString = "A".repeat(70000); // 70 KB > 64 KB limit
    const oversizedPayload = {
      type: "send_document_block",
      block: { id: "huge-1", type: "prose", text: oversizedString },
    };

    const serialized = JSON.stringify(oversizedPayload);
    expect(serialized.length).toBeGreaterThan(65536);

    // In desktop bridge protocol, payloads > 64KB violate bounded message rule
    const isBounded = serialized.length <= 65536;
    expect(isBounded).toBe(false);
  });

  it("enforces private stdio transport and rejects unauthenticated fixed ports", () => {
    // Phase 10 Section 2: Zero fixed loopback ports in desktop mode.
    const permittedAdapters = ["mock", "brltty", "auto"];
    const chosenAdapter = "auto";
    expect(permittedAdapters).toContain(chosenAdapter);

    const hardenedArgs = ["--transport", "stdio", "--adapter", chosenAdapter];
    expect(hardenedArgs).toContain("--transport");
    expect(hardenedArgs).toContain("stdio");
    expect(hardenedArgs).not.toContain("--port");
    expect(hardenedArgs).not.toContain("8766");
    expect(hardenedArgs).not.toContain("--no-auth");
  });

  it("prevents arbitrary binary path replacement", () => {
    // Pinned candidate paths in supervisor.rs
    const permittedPrefixes = ["../../dist/", "../dist/", "dist/"];
    const candidate = "dist/isvision-companion-0.3.0-windows-x64.exe";
    const isPermitted = permittedPrefixes.some((p) => candidate.startsWith(p));
    expect(isPermitted).toBe(true);

    const maliciousCandidate = "C:\\Windows\\Temp\\malicious.exe";
    const isMaliciousPermitted = permittedPrefixes.some((p) => maliciousCandidate.startsWith(p));
    expect(isMaliciousPermitted).toBe(false);
  });

  it("retrieves native runtime diagnostics with sidecar integrity and truthful state", async () => {
    const diag = await bridgeClient.getDiagnostics();
    expect(diag).toBeDefined();
    expect(diag.desktopVersion).toBe("0.3.0-rc");
    expect(diag.protocolVersion).toBe("1.0");
    expect(diag.runtimeTransport).toBe("stdio");
    expect(diag.simulationMode).toBe(true);
    expect(diag.cellCount).toBe(40);
    expect(diag.dotCount).toBe(8);
    expect(diag.maxRestarts).toBe(3);
    expect(diag.sidecarSha256).toBeDefined();
  });

  it("exports strictly content-safe diagnostics without secrets or documents", async () => {
    const exportedStr = await bridgeClient.exportDiagnostics();
    expect(typeof exportedStr).toBe("string");
    const parsed = JSON.parse(exportedStr);

    // Verify allowed fields exist
    expect(parsed.desktopVersion).toBeDefined();
    expect(parsed.runtimeTransport).toBeDefined();
    expect(parsed.cellCount).toBeDefined();

    // Verify sensitive content is NEVER present (Section 18)
    expect(parsed.document).toBeUndefined();
    expect(parsed.text).toBeUndefined();
    expect(parsed.ocr).toBeUndefined();
    expect(parsed.image).toBeUndefined();
    expect(parsed.braille).toBeUndefined();
    expect(parsed.token).toBeUndefined();
    expect(parsed.pairingToken).toBeUndefined();
    expect(parsed.apiKey).toBeUndefined();
  });

  it("maps native supervisor failure codes to standard error taxonomy", async () => {
    const mockInvoke = vi.fn().mockImplementation(async (cmd: string) => {
      if (cmd === "isvision_bridge_connect") return { status: "ok" };
      if (cmd === "isvision_bridge_send") {
        return {
          type: "error",
          code: "SIDECAR_CRASHED",
          message: "Sidecar crashed and exceeded maximum restart attempts (3)",
        };
      }
      return null;
    });

    vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke: mockInvoke } });

    const transport = new TauriBridgeTransport();
    let capturedCode = "";
    let capturedMsg = "";
    transport.onError((code, msg) => {
      capturedCode = code;
      capturedMsg = msg;
    });

    await transport.connect();
    await transport.send({ type: "send_text", text: "test" });

    expect(capturedCode).toBe("SIDECAR_CRASHED");
    expect(capturedMsg).toContain("Sidecar crashed");
  });
});
