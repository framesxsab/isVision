import { callNvidia } from "../../_shared/nvidia.js";
import { callTypeSafe } from "../../_shared/typesafe.js";
import {
  buildIntentAllowedNames,
  buildIntentSystemPrompt,
  buildIntentUserPrompt,
  buildJevIntentQuestions,
  parseIntentModelResult,
  parseJevIntentResponse,
  sanitizeIntentCatalog,
} from "../../_shared/intent.js";

export async function onRequestPost({ request, env }) {
  const typeSafeKey = env.TYPESAFE_API_KEY ?? env.TYPE_SAFE_JEV;
  const nvidiaKey = env.NVIDIA_API_KEY;

  // Intent parsing is optional — if no keys configured, fall through to client-side matching.
  if (!typeSafeKey && !nvidiaKey) {
    return Response.json({ command: null, confidence: 0 });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { transcript, availableCommands, alternatives, commandCatalog } = body ?? {};
  if (typeof transcript !== "string" || !Array.isArray(availableCommands)) {
    return Response.json(
      { error: "transcript and availableCommands are required." },
      { status: 400 },
    );
  }

  const catalog = sanitizeIntentCatalog(commandCatalog, availableCommands);
  const allowedNames = buildIntentAllowedNames(catalog, availableCommands);

  // Fast path: TypeSafe Jev System One model
  if (typeSafeKey) {
    try {
      const questions = buildJevIntentQuestions(catalog, availableCommands);
      const state = Array.isArray(alternatives) && alternatives.length > 0
        ? `Spoken input: "${transcript}". Alternative speech recognition guesses: ${alternatives.join(", ")}`
        : `Spoken input: "${transcript}"`;

      const jevResult = await callTypeSafe(typeSafeKey, state, questions, {
        model: env.TYPESAFE_MODEL ?? "jev-latest",
      });

      const parsed = parseJevIntentResponse(jevResult, allowedNames);
      return Response.json(parsed);
    } catch {
      // If Jev fails and we have no NVIDIA fallback, return 0 confidence
      if (!nvidiaKey) {
        return Response.json({ command: null, confidence: 0 });
      }
    }
  }

  // Fallback path: NVIDIA generative LLM
  try {
    const result = await callNvidia(
      nvidiaKey,
      env.NVIDIA_INTENT_MODEL ?? "meta/llama-3.1-8b-instruct",
      [
        { role: "system", content: buildIntentSystemPrompt(catalog, availableCommands) },
        { role: "user", content: buildIntentUserPrompt(transcript, alternatives) },
      ],
      100,
    );
    return Response.json(parseIntentModelResult(result, allowedNames));
  } catch {
    return Response.json({ command: null, confidence: 0 });
  }
}
