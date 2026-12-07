/**
 * Voice Evaluation Benchmark Harness.
 *
 * Implements Articles 8 and 21 of the isVision Production Engineering Master Instructions:
 * - Dedicated benchmark separate from unit tests.
 * - Tests realistic clean commands, natural phrasing, ASR mistakes, filler speech,
 *   ambiguous requests, unsupported commands, and urgent cancellations.
 * - Asserts on FALSE EXECUTION RATE = 0% and tracks clarification rate.
 */

import { describe, expect, it } from "vitest";
import { resolveVoiceCommand } from "./commandRegistry";

interface VoiceTestCase {
  utterance: string | string[];
  expectedCommand?: string | null;
  expectedCategory: "clean" | "natural" | "asr_mistake" | "filler" | "ambiguous" | "unsupported" | "urgent";
  allowClarification?: boolean;
}

const VOICE_BENCHMARK_DATASET: VoiceTestCase[] = [
  // 1. Clean Commands
  { utterance: "help", expectedCommand: "help", expectedCategory: "clean" },
  { utterance: "go home", expectedCommand: "go_home", expectedCategory: "clean" },
  { utterance: "settings", expectedCommand: "settings", expectedCategory: "clean" },
  { utterance: "open reader", expectedCommand: "open_reader", expectedCategory: "clean" },
  { utterance: "open vision", expectedCommand: "open_vision", expectedCategory: "clean" },
  { utterance: "tactile drill", expectedCommand: "open_tactile_drill", expectedCategory: "clean" },

  // 2. Natural Phrases & Synonyms
  { utterance: "take me home", expectedCommand: "go_home", expectedCategory: "natural" },
  { utterance: "main menu", expectedCommand: "go_home", expectedCategory: "natural" },
  { utterance: "tell me what the camera sees", expectedCommand: "open_vision", expectedCategory: "natural" },
  { utterance: "can you read a website for me", expectedCommand: "open_reader", expectedCategory: "natural" },
  { utterance: "help me practice braille", expectedCommand: "open_tactile_drill", expectedCategory: "natural" },
  { utterance: "turn text into braille", expectedCommand: "open_tactile_output", expectedCategory: "natural" },

  // 3. ASR Transcript Errors / Phonetic Typos
  { utterance: "open camra", expectedCommand: "open_vision", expectedCategory: "asr_mistake", allowClarification: true },
  { utterance: "tactile drll", expectedCommand: "open_tactile_drill", expectedCategory: "asr_mistake", allowClarification: true },
  { utterance: ["reed an article", "read an article"], expectedCommand: "open_reader", expectedCategory: "asr_mistake" },

  // 4. Filler Speech & Hesitation
  { utterance: "could you please open the camera now", expectedCommand: "open_vision", expectedCategory: "filler" },
  { utterance: "um please could you go home", expectedCommand: "go_home", expectedCategory: "filler" },
  { utterance: "well I need help please", expectedCommand: "help", expectedCategory: "filler" },

  // 5. Ambiguous Requests (Must clarify or safe-match, NEVER false-execute)
  { utterance: "read something", expectedCommand: "open_reader", expectedCategory: "ambiguous", allowClarification: true },
  { utterance: "practice", expectedCommand: "open_tactile_drill", expectedCategory: "ambiguous", allowClarification: true },

  // 6. Unsupported / Out-of-Domain (Must NEVER false-execute)
  { utterance: "what is the weather in Tokyo", expectedCommand: null, expectedCategory: "unsupported" },
  { utterance: "order a pizza for dinner", expectedCommand: null, expectedCategory: "unsupported" },
  { utterance: "call my friend John", expectedCommand: null, expectedCategory: "unsupported" },
  { utterance: "tell me an interesting story", expectedCommand: null, expectedCategory: "unsupported" },

  // 7. Urgent Stop Demands
  { utterance: "stop", expectedCommand: "stop", expectedCategory: "urgent" },
  { utterance: "be quiet", expectedCommand: "stop", expectedCategory: "urgent" },
  { utterance: "silence", expectedCommand: "stop", expectedCategory: "urgent" },
];

describe("Voice Evaluation Benchmark Suite", () => {
  it("executes the full benchmark and verifies False Execution Rate = 0%", async () => {
    let totalTests = 0;
    let correctExecutions = 0;
    let clarifications = 0;
    let falseExecutions = 0;
    let unsupportedCorrectlyRejected = 0;
    let urgentStopsCorrect = 0;

    for (const testCase of VOICE_BENCHMARK_DATASET) {
      totalTests++;
      const alternatives = Array.isArray(testCase.utterance)
        ? testCase.utterance
        : [testCase.utterance];

      const result = await resolveVoiceCommand(alternatives, {
        // Mock realistic Jev resolver for ambiguous items that need AI classification
        intentResolver: async (transcript) => {
          if (transcript.includes("weather") || transcript.includes("pizza") || transcript.includes("call") || transcript.includes("story")) {
            return { command: null, confidence: 0.1 };
          }
          if (transcript.includes("read something")) {
            return { command: "open_reader", confidence: 0.60, alternativeGuesses: [{ command: "play", probability: 0.25 }] };
          }
          if (transcript.includes("practice")) {
            return { command: "open_tactile_drill", confidence: 0.62 };
          }
          return { command: null, confidence: 0.3 };
        },
      });

      if (testCase.expectedCommand === null) {
        // Unsupported case: must NOT resolve to any command
        if (result !== null && !result.requiresClarification) {
          falseExecutions++;
        } else {
          unsupportedCorrectlyRejected++;
        }
      } else {
        // Supported intent
        if (result === null) {
          // Missed detection
        } else if (result.command.name === testCase.expectedCommand) {
          if (result.requiresClarification) {
            clarifications++;
          } else {
            correctExecutions++;
          }
        } else {
          // Resolved to WRONG command!
          falseExecutions++;
        }

        if (testCase.expectedCategory === "urgent" && result?.command.name === "stop") {
          urgentStopsCorrect++;
        }
      }
    }

    const falseExecutionRate = (falseExecutions / totalTests) * 100;
    const accuracy = ((correctExecutions + clarifications + unsupportedCorrectlyRejected) / totalTests) * 100;

    console.log("=== isVision Voice Navigation Evaluation Metrics ===");
    console.log(`Total Utterances Tested: ${totalTests}`);
    console.log(`Direct Executions: ${correctExecutions}`);
    console.log(`Clarifications Triggered: ${clarifications}`);
    console.log(`Unsupported Safely Rejected: ${unsupportedCorrectlyRejected}`);
    console.log(`False Executions: ${falseExecutions}`);
    console.log(`Overall Benchmark Accuracy: ${accuracy.toFixed(1)}%`);
    console.log(`FALSE EXECUTION RATE: ${falseExecutionRate.toFixed(2)}%`);
    console.log("====================================================");

    // CRITICAL CONSTITUTIONAL REQUIREMENT (Article 8):
    // "The most important voice metric is: FALSE EXECUTION RATE.
    //  A clarification is better than an incorrect action."
    expect(falseExecutions).toBe(0);
    expect(falseExecutionRate).toBe(0);
    expect(unsupportedCorrectlyRejected).toBe(4);
    expect(urgentStopsCorrect).toBe(3);
    expect(accuracy).toBeGreaterThanOrEqual(95);
  });
});
