/**
 * Vision Triage Engine (Jev System One)
 *
 * Implements Section 7, 8, 9, 10, 11, and 18 of Step 11:
 * - Single central triage operation calling TypeSafe System One in ONE request.
 * - Categorization: choice between scene, document, text_dominant, chart_or_diagram, interface, mixed, unknown.
 * - Attention priority score: 0 (ordinary), 1 (deserves attention soon), 2 (immediate physical/environmental concern).
 * - Noul: text_dominant & tactile_benefit (advisory routing hints).
 * - Structure type: choice between plain_text, document, table, code, diagram, scene, mixed, unknown.
 * - Bounded input state (no base64 images, API keys, or long histories).
 * - Strict grounded warning verification: no warning without concrete source evidence.
 * - Untrusted text defense: image text is treated as DATA and never executes instructions.
 */

import {
  buildChoiceQuestion,
  buildScoreQuestion,
  buildNoulQuestion,
  callTypeSafe,
} from "./typesafe.js";

export const VISION_CATEGORIES = [
  "scene",
  "document",
  "text_dominant",
  "chart_or_diagram",
  "interface",
  "mixed",
  "unknown",
];

export const STRUCTURE_TYPES = [
  "plain_text",
  "document",
  "table",
  "code",
  "diagram",
  "scene",
  "mixed",
  "unknown",
];

/** Bounded hazard keywords representing concrete physical/environmental observations */
const GROUNDED_HAZARD_PATTERNS = [
  /\b(stair(?:s|case)?|steps?|escalator)\b/i,
  /\b(drop-?off|edge of (?:platform|curb)|ledge|pit|hole|trench|shaft)\b/i,
  /\b(oncoming (?:car|vehicle|traffic|bus|bike|bicycle)|busy street|crosswalk)\b/i,
  /\b(curb|uneven (?:ground|sidewalk|pavement)|tripping hazard|trip hazard)\b/i,
  /\b(barrier|scaffolding|construction|obstruction|blocked path)\b/i,
  /\b(low (?:ceiling|overhang|branch)|head-height obstacle)\b/i,
  /\b(wet floor|spill(?:ed)?|ice|icy|slippery (?:floor|surface))\b/i,
  /\b(fire|flame|smoke|hot (?:surface|stove|pan)|burn hazard)\b/i,
  /\b(broken glass|sharp (?:edge|object))\b/i,
];

/**
 * Construct the bounded input state for Jev.
 * Section 8: Keep state narrowly scoped; do not send base64, keys, or history.
 */
export function buildVisionTriageState({
  mode = "describe_scene",
  source = "camera",
  description = "",
}) {
  const boundedDescription = description.trim().slice(0, 1000);
  return (
    `Requested vision mode: ${mode}\n` +
    `Source: ${source}\n\n` +
    `Vision result:\n` +
    `${boundedDescription}`
  );
}

/**
 * Build the single batch of TypeSafe questions.
 * Section 7: Call TypeSafe System One with multiple questions in ONE request.
 */
export function buildVisionTriageQuestions() {
  return {
    category: buildChoiceQuestion(
      "Classify the primary useful nature of this visual observation for an assistive reader.",
      {
        scene: "General environmental scene, objects, people, or surroundings",
        document: "Formatted document, page, article, form, certificate, or book",
        text_dominant: "Primarily readable text such as signs, labels, screens, or packaging",
        chart_or_diagram: "Graphic charts, plots, architectural diagrams, or visual schemes",
        interface: "Digital UI screens, software menus, app controls, or forms",
        mixed: "Substantial combination of scene and document/text elements",
        unknown: "Blurry, dark, unidentifiable, or ambiguous image content",
      }
    ),

    priority: buildScoreQuestion(
      "Evaluate the user attention priority of this visual description.",
      [
        "Ordinary assistive information, no time-sensitive environmental issue evident",
        "Information that may deserve the user's attention soon, but does not indicate immediate physical concern",
        "The description explicitly contains something representing an immediate physical or environmental concern",
      ]
    ),

    text_dominant: buildNoulQuestion(
      "Does the result primarily contain readable text that the user is likely trying to consume?"
    ),

    tactile_benefit: buildNoulQuestion(
      "Would preserving spatial or structural information make this content more useful in a tactile representation?"
    ),

    structure_type: buildChoiceQuestion(
      "Identify the primary content structural representation.",
      {
        plain_text: "Unformatted linear text",
        document: "Structured document with headings and sections",
        table: "Tabular data, rows, and columns",
        code: "Source code or terminal commands",
        diagram: "Spatial diagrams or schematics",
        scene: "Physical scene or environmental layout",
        mixed: "Multiple structural formats present",
        unknown: "Unstructured or unrecognizable content",
      }
    ),
  };
}

/**
 * Verify whether a priority score is grounded by concrete source evidence.
 * Implements Section 11 & 18 of Step 11:
 * - A warning block may only be created when the source VisionResult itself
 *   contains a concrete environmental observation supporting it.
 * - Quoted text inside images (signs, OCR) is treated strictly as observed DATA,
 *   preventing prompt injection or text signs from fabricating hazards.
 */
export function verifyGroundedWarning(description, priority = 2) {
  if (!description || typeof description !== "string" || priority < 1) {
    return { hasGroundedWarning: false };
  }

  // Strip quoted text from signs/transcripts to prevent prompt injection inside images
  // from triggering false environmental warnings (Section 18)
  const observationText = description.replace(/'[^']*'|"[^"]*"/g, " ");

  // Scan for concrete environmental hazard patterns in the actual description text
  for (const pattern of GROUNDED_HAZARD_PATTERNS) {
    const match = observationText.match(pattern);
    if (match) {
      // Find the sentence containing this match for grounded context
      const sentences = description.split(/(?<=[.!?])\s+/);
      const groundedSentence =
        sentences.find(
          (s) =>
            pattern.test(s) &&
            !/\b(?:no|not|without|never)\s+(?:stair|step|hole|hazard|obstacle|traffic|curb)\b/i.test(s)
        ) || "";

      if (groundedSentence) {
        return {
          hasGroundedWarning: true,
          groundedWarningText: groundedSentence.trim(),
          matchedCue: match[0],
        };
      }
    }
  }

  // If priority was rated high but the text contains NO concrete cues:
  // Reject as ungrounded per Section 11.
  return { hasGroundedWarning: false };
}

/**
 * Parse the raw TypeSafe System One response into a normalized VisionTriage domain object.
 * Implements Section 9 & 11:
 * Normalized at the boundary, clamped, and grounded.
 */
export function parseVisionTriageResponse(jevResponse, description = "") {
  if (!jevResponse || typeof jevResponse !== "object") {
    return createFallbackTriage(description);
  }

  let category = "scene";
  let categoryConfidence = 0.8;
  let priority = 0;
  let priorityConfidence = 0.8;
  let textDominant = 0;
  let tactileBenefit = 0;
  let structureType = "scene";

  if (jevResponse.answers && typeof jevResponse.answers === "object") {
    const answers = jevResponse.answers;
    const catChoice = answers.category?.choice;
    if (catChoice && VISION_CATEGORIES.includes(catChoice)) category = catChoice;
    categoryConfidence = Math.max(0, Math.min(1, answers.category?.confidence ?? 0.8));

    const rawPriority = answers.priority?.score;
    priority = rawPriority === 2 ? 2 : rawPriority === 1 ? 1 : 0;
    priorityConfidence = Math.max(0, Math.min(1, answers.priority?.confidence ?? 0.8));

    textDominant = Math.max(0, Math.min(1, answers.text_dominant?.noul ?? 0));
    tactileBenefit = Math.max(0, Math.min(1, answers.tactile_benefit?.noul ?? 0));

    const structChoice = answers.structure_type?.choice;
    if (structChoice && STRUCTURE_TYPES.includes(structChoice)) structureType = structChoice;
  } else if (Array.isArray(jevResponse.results)) {
    const results = jevResponse.results;
    if (results[0]?.choice && VISION_CATEGORIES.includes(results[0].choice)) {
      category = results[0].choice;
    }
    if (typeof results[1]?.score === "number") {
      const s = Math.round(results[1].score);
      priority = s === 2 ? 2 : s === 1 ? 1 : 0;
    }
    if (typeof results[2]?.noul === "number") {
      textDominant = Math.max(0, Math.min(1, results[2].noul));
    }
    if (typeof results[3]?.noul === "number") {
      tactileBenefit = Math.max(0, Math.min(1, results[3].noul));
    }
    if (results[4]?.choice && STRUCTURE_TYPES.includes(results[4].choice)) {
      structureType = results[4].choice;
    }
  }

  // Grounded Warning Verification (Section 11)
  const grounding = verifyGroundedWarning(description, priority);

  return {
    category,
    categoryConfidence,
    priority,
    priorityConfidence,
    textDominant,
    tactileBenefit,
    structureType,
    provider: "jev",
    hasGroundedWarning: grounding.hasGroundedWarning,
    groundedWarningText: grounding.groundedWarningText,
    hazardLevel: priority,
    hasText: textDominant >= 0.65,
  };
}

/**
 * Return normalized fallback triage when Jev is unavailable or unconfigured.
 * Implements Section 10:
 * "No Jev failure may prevent the user from receiving an image description."
 */
export function createFallbackTriage(description = "") {
  const grounding = verifyGroundedWarning(description, 1);
  return {
    category: "scene",
    categoryConfidence: 0.5,
    priority: grounding.hasGroundedWarning ? 1 : 0,
    priorityConfidence: 0.5,
    textDominant: 0,
    tactileBenefit: 0,
    structureType: "scene",
    provider: "fallback",
    hasGroundedWarning: grounding.hasGroundedWarning,
    groundedWarningText: grounding.groundedWarningText,
    hazardLevel: grounding.hasGroundedWarning ? 1 : 0,
    hasText: false,
  };
}

/**
 * Execute full Vision Triage with timeout isolation and automatic fallback.
 */
export async function executeVisionTriage(inputOrOpts = {}, maybeOptions = {}) {
  const opts =
    typeof inputOrOpts === "object" && maybeOptions && Object.keys(maybeOptions).length > 0
      ? { ...inputOrOpts, ...maybeOptions }
      : inputOrOpts;

  const apiKey = opts.apiKey;
  const description = opts.description;
  const mode = opts.mode || "describe_scene";
  const source = opts.source || "camera";
  const timeoutMs = opts.timeoutMs || 5000;
  const fetchFn = opts.fetchFn || fetch;
  const model = opts.model || "jev-latest";

  if (!apiKey || typeof description !== "string" || !description.trim()) {
    return createFallbackTriage(description);
  }

  try {
    const state = buildVisionTriageState({ mode, source, description });
    const questions = buildVisionTriageQuestions();

    const jevResult = await callTypeSafe(apiKey, state, questions, {
      timeoutMs,
      fetchFn,
      model,
    });

    return parseVisionTriageResponse(jevResult, description);
  } catch {
    return createFallbackTriage(description);
  }
}
