import { executeVisionTriage } from "../../_shared/visionTriage.js";

export async function onRequestPost({ request, env }) {
  const typeSafeKey = env.TYPESAFE_API_KEY ?? env.TYPE_SAFE_JEV;

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { description, mode, source } = body ?? {};
  if (typeof description !== "string" || !description.trim()) {
    return Response.json({ error: "description is required." }, { status: 400 });
  }

  const triage = await executeVisionTriage({
    apiKey: typeSafeKey,
    description,
    mode,
    source,
    model: env.TYPESAFE_MODEL ?? "jev-latest",
  });

  return Response.json(triage);
}
