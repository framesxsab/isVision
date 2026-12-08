/**
 * Loopback-Only Local VLM Vision Plugin (`builtin.local-vlm-bridge`).
 *
 * Implements `VisionRecognitionPlugin` (SDK v1.0.0) to connect strictly to a
 * user-configured loopback inference server (`http://127.0.0.1:*` or
 * `http://localhost:*`), supporting:
 * - Ollama `/api/generate` and `/api/chat`
 * - Local OpenAI-compatible `/v1/chat/completions` (SmolVLM, Florence-2, Qwen2.5-VL, LLaVA, llama.cpp)
 *
 * Strict SSRF & Privacy Guard:
 * Any non-loopback host, non-HTTP scheme, or URL containing embedded credentials
 * is rejected immediately before any network call is attempted.
 */

import {
  ISVISION_SDK_VERSION,
  type VisionRecognitionInput,
  type VisionRecognitionOutput,
  type VisionRecognitionPlugin,
} from "../../sdk/types";
import {
  buildVisionPrompt,
  DEFAULT_VISION_MODE,
  type VisionMode,
} from "../../modules/ai-vision/visionModes";
import {
  DEFAULT_LOCAL_VLM_ENDPOINT,
  DEFAULT_LOCAL_VLM_MODEL,
  useSettingsStore,
} from "../store/settingsStore";

export const LOCAL_VLM_PLUGIN_ID = "builtin.local-vlm-bridge" as const;
export const DEFAULT_LOCAL_VLM_TIMEOUT_MS = 15_000;

export type LocalVlmProtocol =
  | "ollama_generate"
  | "ollama_chat"
  | "openai_compatible";

export interface LocalVlmConfig {
  enabled: boolean;
  endpoint: string;
  model: string;
  timeoutMs?: number;
}

export class LocalVlmSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalVlmSecurityError";
  }
}

export type LoopbackValidationResult =
  | { ok: true; normalizedUrl: string; protocol: LocalVlmProtocol }
  | { ok: false; error: string };

/**
 * Strictly enforce loopback-only endpoints (`http://127.0.0.1:*` or `http://localhost:*`).
 * Prevents SSRF, LAN probing, cloud metadata access, or accidental external leaks.
 */
export function validateLoopbackEndpoint(rawUrl: string): LoopbackValidationResult {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    return {
      ok: false,
      error:
        "Local VLM endpoint URL is required and must target http://127.0.0.1 or http://localhost.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error:
        "Invalid Local VLM URL. Only loopback endpoints (http://127.0.0.1:* or http://localhost:*) are permitted.",
    };
  }

  if (parsed.protocol !== "http:") {
    return {
      ok: false,
      error:
        "Only plain http:// loopback endpoints (http://127.0.0.1:* or http://localhost:*) are permitted for Local VLM.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: "Embedded URL credentials are not allowed in Local VLM endpoints.",
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "127.0.0.1" && host !== "localhost") {
    return {
      ok: false,
      error: `Blocked non-loopback Local VLM host "${parsed.hostname}". Only 127.0.0.1 and localhost are allowed.`,
    };
  }

  const pathLower = parsed.pathname.toLowerCase();
  let protocol: LocalVlmProtocol = "ollama_generate";
  if (pathLower.includes("/v1/chat/completions")) {
    protocol = "openai_compatible";
  } else if (pathLower.includes("/api/chat")) {
    protocol = "ollama_chat";
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    protocol,
  };
}

export function assertLoopbackEndpoint(rawUrl: string): {
  normalizedUrl: string;
  protocol: LocalVlmProtocol;
} {
  const result = validateLoopbackEndpoint(rawUrl);
  if (!result.ok) {
    throw new LocalVlmSecurityError(result.error);
  }
  return { normalizedUrl: result.normalizedUrl, protocol: result.protocol };
}

function getDefaultConfigFromStore(): LocalVlmConfig {
  try {
    const state = useSettingsStore.getState();
    return {
      enabled: Boolean(state.localVlmEnabled && !state.kioskMode),
      endpoint: state.localVlmEndpoint || DEFAULT_LOCAL_VLM_ENDPOINT,
      model: state.localVlmModel || DEFAULT_LOCAL_VLM_MODEL,
      timeoutMs: DEFAULT_LOCAL_VLM_TIMEOUT_MS,
    };
  } catch {
    return {
      enabled: false,
      endpoint: DEFAULT_LOCAL_VLM_ENDPOINT,
      model: DEFAULT_LOCAL_VLM_MODEL,
      timeoutMs: DEFAULT_LOCAL_VLM_TIMEOUT_MS,
    };
  }
}

async function normalizeImageInput(
  image: string | Blob | File
): Promise<{ rawBase64: string; dataUrl: string }> {
  if (typeof image === "string") {
    const trimmed = image.trim();
    const match = trimmed.match(/^data:([^;]+);base64,(.+)$/i);
    if (match?.[2]) {
      return { rawBase64: match[2], dataUrl: trimmed };
    }
    return {
      rawBase64: trimmed,
      dataUrl: `data:image/jpeg;base64,${trimmed}`,
    };
  }

  const buffer = await image.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const rawBase64 = btoa(binary);
  const mime = image.type || "image/jpeg";
  return {
    rawBase64,
    dataUrl: `data:${mime};base64,${rawBase64}`,
  };
}

function extractOpenAiContentText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (
          part &&
          typeof part === "object" &&
          "text" in part &&
          typeof (part as { text?: unknown }).text === "string"
        ) {
          return (part as { text: string }).text;
        }
        return "";
      })
      .filter(Boolean)
      .join(" ")
      .trim();
  }
  return "";
}

export function parseLocalVlmResponseText(
  protocol: LocalVlmProtocol,
  payload: unknown
): string {
  if (!payload || typeof payload !== "object") {
    throw new Error("Local VLM returned an invalid non-object JSON payload.");
  }

  const data = payload as Record<string, unknown>;
  if (typeof data.error === "string" && data.error.trim()) {
    throw new Error(data.error.trim());
  }

  if (protocol === "ollama_generate") {
    if (typeof data.response === "string" && data.response.trim()) {
      return data.response.trim();
    }
  }

  if (protocol === "ollama_chat") {
    const msg = data.message as Record<string, unknown> | undefined;
    if (msg && typeof msg.content === "string" && msg.content.trim()) {
      return msg.content.trim();
    }
  }

  if (protocol === "openai_compatible") {
    const choices = Array.isArray(data.choices) ? data.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    const message = first?.message as Record<string, unknown> | undefined;
    const content = extractOpenAiContentText(message?.content);
    if (content) return content;
  }

  // Tolerant fallback if server returns one of the other standard local fields
  if (typeof data.response === "string" && data.response.trim()) {
    return data.response.trim();
  }
  const msg = data.message as Record<string, unknown> | undefined;
  if (msg && typeof msg.content === "string" && msg.content.trim()) {
    return msg.content.trim();
  }

  throw new Error("Local VLM returned an empty or unrecognized response schema.");
}

async function fetchLoopbackJson(params: {
  url: string;
  body: Record<string, unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(100, params.timeoutMs));

  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException("Aborted", "AbortError");
    }
    params.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(params.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params.body),
      signal: controller.signal,
    });

    const json = await response.json().catch(() => null);
    if (!response.ok) {
      const serverErr =
        json && typeof json === "object" && "error" in json && typeof (json as { error?: unknown }).error === "string"
          ? (json as { error: string }).error
          : `HTTP ${response.status}`;
      throw new Error(`Local VLM request failed (${serverErr}).`);
    }

    return json;
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(
        `Local VLM timed out after ${params.timeoutMs} ms.`
      );
      timeoutErr.name = "TimeoutError";
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    params.signal?.removeEventListener("abort", onExternalAbort);
  }
}

function buildLocalVlmPayload(params: {
  protocol: LocalVlmProtocol;
  model: string;
  prompt: string;
  rawBase64?: string;
  dataUrl?: string;
}): Record<string, unknown> {
  const { protocol, model, prompt, rawBase64, dataUrl } = params;

  if (protocol === "ollama_generate") {
    return {
      model,
      prompt,
      ...(rawBase64 ? { images: [rawBase64] } : {}),
      stream: false,
    };
  }

  if (protocol === "ollama_chat") {
    return {
      model,
      stream: false,
      messages: [
        {
          role: "user",
          content: prompt,
          ...(rawBase64 ? { images: [rawBase64] } : {}),
        },
      ],
    };
  }

  // OpenAI-compatible multimodal chat completions
  const content: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
  if (dataUrl) {
    content.push({
      type: "image_url",
      image_url: { url: dataUrl },
    });
  }

  return {
    model,
    stream: false,
    messages: [
      {
        role: "user",
        content,
      },
    ],
  };
}

export function createLocalVlmVisionPlugin(
  getConfig?: () => Partial<LocalVlmConfig>
): VisionRecognitionPlugin {
  const resolveConfig = (): LocalVlmConfig => {
    const base = getDefaultConfigFromStore();
    const override = getConfig?.();
    return {
      enabled: override?.enabled ?? base.enabled,
      endpoint: override?.endpoint ?? base.endpoint,
      model: override?.model ?? base.model,
      timeoutMs: override?.timeoutMs ?? base.timeoutMs ?? DEFAULT_LOCAL_VLM_TIMEOUT_MS,
    };
  };

  return {
    id: LOCAL_VLM_PLUGIN_ID,
    name: "Local VLM Bridge (Loopback Only)",
    version: "1.0.0",
    sdkVersion: ISVISION_SDK_VERSION,
    kind: "vision_recognition",
    description:
      "Connects strictly to a user-hosted loopback server (http://127.0.0.1:* or http://localhost:*) serving SmolVLM, Florence-2, Qwen2.5-VL, or LLaVA.",
    author: "isVision Core",
    builtin: true,
    isOfflineCapable: true,
    requiresWebGpu: false,
    isAvailable: () => {
      const cfg = resolveConfig();
      return cfg.enabled && validateLoopbackEndpoint(cfg.endpoint).ok;
    },
    async recognize(input: VisionRecognitionInput): Promise<VisionRecognitionOutput> {
      const cfg = resolveConfig();
      const { normalizedUrl, protocol } = assertLoopbackEndpoint(cfg.endpoint);
      const { rawBase64, dataUrl } = await normalizeImageInput(input.image);

      const mode: VisionMode = input.promptMode ?? DEFAULT_VISION_MODE;
      const prompt = buildVisionPrompt(mode, { target: input.targetObject });
      const body = buildLocalVlmPayload({
        protocol,
        model: cfg.model || DEFAULT_LOCAL_VLM_MODEL,
        prompt,
        rawBase64,
        dataUrl,
      });

      const json = await fetchLoopbackJson({
        url: normalizedUrl,
        body,
        timeoutMs: cfg.timeoutMs ?? DEFAULT_LOCAL_VLM_TIMEOUT_MS,
        signal: input.signal,
      });

      const text = parseLocalVlmResponseText(protocol, json);
      return {
        text,
        confidence: 0.9,
        providerLabel: `Local VLM (${cfg.model || DEFAULT_LOCAL_VLM_MODEL})`,
      };
    },
  };
}

export async function askLocalVlmFollowUp(params: {
  question: string;
  capturedText: string;
  imageBase64?: string | null;
  config?: Partial<LocalVlmConfig>;
  signal?: AbortSignal;
}): Promise<{ answer: string; providerLabel: string }> {
  const base = getDefaultConfigFromStore();
  const endpoint = params.config?.endpoint ?? base.endpoint;
  const model = params.config?.model ?? base.model;
  const timeoutMs = params.config?.timeoutMs ?? base.timeoutMs ?? DEFAULT_LOCAL_VLM_TIMEOUT_MS;

  const { normalizedUrl, protocol } = assertLoopbackEndpoint(endpoint);

  let rawBase64: string | undefined;
  let dataUrl: string | undefined;
  if (params.imageBase64 && params.imageBase64.trim()) {
    const normalizedImg = await normalizeImageInput(params.imageBase64);
    rawBase64 = normalizedImg.rawBase64;
    dataUrl = normalizedImg.dataUrl;
  }

  const prompt = [
    "Answer the user's question concisely using ONLY the captured image and captured text below.",
    "Never invent or guess missing facts.",
    'If the answer is not present, reply exactly: "Not found in the captured text; verify with a caregiver or pharmacist."',
    "",
    `Captured text:\n${params.capturedText}`,
    "",
    `Question: ${params.question.trim()}`,
  ].join("\n");

  const body = buildLocalVlmPayload({
    protocol,
    model: model || DEFAULT_LOCAL_VLM_MODEL,
    prompt,
    rawBase64,
    dataUrl,
  });

  const json = await fetchLoopbackJson({
    url: normalizedUrl,
    body,
    timeoutMs,
    signal: params.signal,
  });

  const answer = parseLocalVlmResponseText(protocol, json);
  return {
    answer,
    providerLabel: `Local VLM (${model || DEFAULT_LOCAL_VLM_MODEL})`,
  };
}
