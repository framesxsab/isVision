import { describe, expect, it, vi } from "vitest";
import {
  buildChoiceQuestion,
  buildNoulQuestion,
  buildScoreQuestion,
  callTypeSafe,
} from "./typesafe.js";

describe("TypeSafe Question Builders", () => {
  it("builds a valid Choice question structure", () => {
    const q = buildChoiceQuestion("Pick team", {
      billing: "Payment issues",
      tech: "Bugs",
    });
    expect(q).toEqual({
      type: "choice",
      instructions: "Pick team",
      criteria: {
        billing: "Payment issues",
        tech: "Bugs",
      },
    });
  });

  it("builds a valid Score question structure", () => {
    const q = buildScoreQuestion("Rate severity", [
      "Low severity",
      "Medium severity",
      "Critical severity",
    ]);
    expect(q).toEqual({
      type: "score",
      instructions: "Rate severity",
      criteria: [
        "Low severity",
        "Medium severity",
        "Critical severity",
      ],
    });
  });

  it("builds a valid Noul question structure", () => {
    const q = buildNoulQuestion("Is this an urgent request?");
    expect(q).toEqual({
      type: "noul",
      instructions: "Is this an urgent request?",
    });
  });
});

describe("callTypeSafe", () => {
  it("throws if apiKey is missing or invalid", async () => {
    await expect(callTypeSafe("", "state", {})).rejects.toThrow("TypeSafe API key is required.");
    await expect(callTypeSafe(null, "state", {})).rejects.toThrow("TypeSafe API key is required.");
  });

  it("dispatches POST request to TypeSafe endpoint and returns parsed json", async () => {
    const mockResponse = {
      model: "jev-1.13.0",
      answers: {
        urgent: { type: "noul", noul: 1.0 },
      },
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockResponse,
    });

    const result = await callTypeSafe("test-api-key", "Test state", {
      urgent: buildNoulQuestion("Is urgent?"),
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.typesafe.ai/v1/systemone",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer test-api-key",
        },
        body: JSON.stringify({
          state: "Test state",
          model: "jev-latest",
          questions: {
            urgent: {
              type: "noul",
              instructions: "Is urgent?",
            },
          },
        }),
      })
    );

    expect(result).toEqual(mockResponse);
    fetchSpy.mockRestore();
  });

  it("handles upstream error response", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "Unauthorized key",
    });

    await expect(
      callTypeSafe("invalid-key", "state", {})
    ).rejects.toThrow("TypeSafe API error (401): Unauthorized key");

    fetchSpy.mockRestore();
  });
});
