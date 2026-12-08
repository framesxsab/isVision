import { afterEach, describe, expect, it, vi } from "vitest";
import { createPluginRegistry } from "../../sdk/pluginRegistry";
import {
  assertLoopbackEndpoint,
  createLocalVlmVisionPlugin,
  LOCAL_VLM_PLUGIN_ID,
  LocalVlmSecurityError,
  parseLocalVlmResponseText,
  validateLoopbackEndpoint,
} from "./localVlmPlugin";

describe("localVlmPlugin — Loopback-Only Local VLM Vision Plugin", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("allows loopback 127.0.0.1 and localhost URLs and rejects all remote/non-loopback hosts", () => {
    const okOllama = validateLoopbackEndpoint("http://127.0.0.1:11434/api/generate");
    expect(okOllama.ok).toBe(true);
    if (okOllama.ok) {
      expect(okOllama.protocol).toBe("ollama_generate");
    }

    const okOpenAi = validateLoopbackEndpoint("http://localhost:8080/v1/chat/completions");
    expect(okOpenAi.ok).toBe(true);
    if (okOpenAi.ok) {
      expect(okOpenAi.protocol).toBe("openai_compatible");
    }

    const blockedUrls = [
      "",
      "not-a-url",
      "https://api.openai.com/v1/chat/completions",
      "http://example.com:11434/api/generate",
      "http://192.168.1.50:11434/api/generate",
      "http://10.0.0.5:11434/api/generate",
      "http://169.254.169.254/latest/meta-data",
      "http://0.0.0.0:11434/api/generate",
      "http://localhost.evil.com/api/generate",
      "http://127.0.0.1.evil.com/api/generate",
      "http://user:pass@127.0.0.1:11434/api/generate",
      "https://127.0.0.1:11434/api/generate",
      "file:///etc/passwd",
    ];

    for (const url of blockedUrls) {
      const res = validateLoopbackEndpoint(url);
      expect(res.ok).toBe(false);
      expect(() => assertLoopbackEndpoint(url)).toThrow(LocalVlmSecurityError);
    }
  });

  it("parses Ollama /api/generate, Ollama /api/chat, and OpenAI /v1/chat/completions schemas", () => {
    expect(
      parseLocalVlmResponseText("ollama_generate", { response: "  Prescription bottle on desk. " })
    ).toBe("Prescription bottle on desk.");

    expect(
      parseLocalVlmResponseText("ollama_chat", { message: { content: "Receipt total is $24.30." } })
    ).toBe("Receipt total is $24.30.");

    expect(
      parseLocalVlmResponseText("openai_compatible", {
        choices: [{ message: { content: "A blue coffee mug." } }],
      })
    ).toBe("A blue coffee mug.");

    expect(
      parseLocalVlmResponseText("openai_compatible", {
        choices: [
          {
            message: {
              content: [
                { type: "text", text: "Line one." },
                { type: "text", text: "Line two." },
              ],
            },
          },
        ],
      })
    ).toBe("Line one. Line two.");

    expect(() => parseLocalVlmResponseText("ollama_generate", {})).toThrow(
      /empty or unrecognized/i
    );
  });

  it("executes against loopback endpoint via PluginRegistry and blocks remote hosts without network calls", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ response: "Lisinopril 10mg bottle on wooden table." }),
    });
    vi.stubGlobal("fetch", fetchSpy);

    const registry = createPluginRegistry({ registerBuiltins: true });
    registry.registerVisionPlugin(
      createLocalVlmVisionPlugin(() => ({
        enabled: true,
        endpoint: "http://127.0.0.1:11434/api/generate",
        model: "qwen2.5vl",
        timeoutMs: 5000,
      }))
    );

    const okRes = await registry.runVisionRecognition(LOCAL_VLM_PLUGIN_ID, {
      image: "data:image/jpeg;base64,AAAA",
      promptMode: "read_text",
    });

    expect(okRes.ok).toBe(true);
    expect(okRes.data?.text).toBe("Lisinopril 10mg bottle on wooden table.");
    expect(okRes.data?.providerLabel).toBe("Local VLM (qwen2.5vl)");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Non-loopback endpoint must fail safely via PluginRegistry without invoking fetch
    fetchSpy.mockClear();
    registry.registerVisionPlugin(
      createLocalVlmVisionPlugin(() => ({
        enabled: true,
        endpoint: "https://remote-evil.example.com/v1/chat/completions",
        model: "qwen2.5vl",
      }))
    );

    const blockedRes = await registry.runVisionRecognition(LOCAL_VLM_PLUGIN_ID, {
      image: "data:image/jpeg;base64,AAAA",
      promptMode: "describe_scene",
    });

    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.error).toMatch(/Blocked non-loopback|Only plain http/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("handles unreachable servers and request timeouts cleanly without crashing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    const registry = createPluginRegistry({ registerBuiltins: true });
    registry.registerVisionPlugin(
      createLocalVlmVisionPlugin(() => ({
        enabled: true,
        endpoint: "http://localhost:11434/api/generate",
        model: "smolvlm",
      }))
    );

    const unreachable = await registry.runVisionRecognition(LOCAL_VLM_PLUGIN_ID, {
      image: "AAAA",
      promptMode: "describe_scene",
    });
    expect(unreachable.ok).toBe(false);
    expect(unreachable.error).toContain("Failed to fetch");

    // Simulate timeout via AbortSignal-aware fetch
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          })
      )
    );

    registry.registerVisionPlugin(
      createLocalVlmVisionPlugin(() => ({
        enabled: true,
        endpoint: "http://127.0.0.1:11434/api/generate",
        model: "smolvlm",
        timeoutMs: 200,
      }))
    );

    const pending = registry.runVisionRecognition(LOCAL_VLM_PLUGIN_ID, {
      image: "AAAA",
      promptMode: "describe_scene",
    });
    await vi.advanceTimersByTimeAsync(250);
    const timedOut = await pending;
    expect(timedOut.ok).toBe(false);
    expect(timedOut.error).toMatch(/timed out/i);
  });
});
