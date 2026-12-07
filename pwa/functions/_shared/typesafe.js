// Shared TypeSafe AI System One (Jev model) client used by both the Cloudflare Worker
// and the local Node dev server.
//
// System One models return structured decisions directly without token streaming or JSON coercion.

const DEFAULT_TYPESAFE_ENDPOINT = "https://api.typesafe.ai/v1/systemone";
const DEFAULT_TYPESAFE_MODEL = "jev-latest";
const DEFAULT_TIMEOUT_MS = 10_000;

export function buildChoiceQuestion(instructions, criteria) {
  return {
    type: "choice",
    instructions,
    criteria,
  };
}

export function buildScoreQuestion(instructions, criteria) {
  return {
    type: "score",
    instructions,
    criteria,
  };
}

export function buildNoulQuestion(instructions) {
  return {
    type: "noul",
    instructions,
  };
}

export async function callTypeSafe(
  apiKey,
  state,
  questions,
  options = {}
) {
  if (!apiKey || typeof apiKey !== "string") {
    throw new Error("TypeSafe API key is required.");
  }

  const endpoint = options.endpoint || DEFAULT_TYPESAFE_ENDPOINT;
  const model = options.model || DEFAULT_TYPESAFE_MODEL;
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const doFetch = options.fetchFn || fetch;

  const res = await doFetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey.trim()}`,
    },
    body: JSON.stringify({
      state,
      model,
      questions,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => "");
    throw new Error(`TypeSafe API error (${res.status}): ${errorText}`);
  }

  const data = await res.json();
  return data;
}
