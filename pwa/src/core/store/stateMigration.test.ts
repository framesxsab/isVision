import { describe, expect, it } from "vitest";
import { runMigrations, type MigrationStep } from "./stateMigration";

// Minimal step set that mirrors the real settings store evolution
const EXAMPLE_STEPS: MigrationStep[] = [
  {
    from: 0,
    to: 1,
    migrate: (s) => ({
      ...s,
      setupStatus: s.setupStatus ?? { camera: "unknown", microphone: "unknown", voiceConfirmed: false },
    }),
  },
  {
    from: 1,
    to: 2,
    migrate: (s) => ({ ...s, visionRetainHistory: s.visionRetainHistory ?? true }),
  },
  {
    from: 2,
    to: 3,
    migrate: (s) => ({ ...s, lastSession: s.lastSession ?? null }),
  },
  {
    from: 3,
    to: 4,
    migrate: (s) => ({ ...s, voiceConfirmAloud: s.voiceConfirmAloud ?? true }),
  },
  {
    from: 4,
    to: 5,
    migrate: (s) => {
      const ss = (s.setupStatus ?? {}) as Record<string, unknown>;
      return { ...s, setupStatus: { ...ss, offlineTablesCached: ss.offlineTablesCached ?? false } };
    },
  },
  {
    from: 5,
    to: 6,
    migrate: (s) => ({ ...s, hapticIntensity: typeof s.hapticIntensity === "number" ? s.hapticIntensity : 1.0 }),
  },
  {
    from: 6,
    to: 7,
    migrate: (s) => ({
      ...s,
      appVersion: s.appVersion ?? "0.1.0",
      lastMigratedAt: typeof s.lastMigratedAt === "number" ? s.lastMigratedAt : Date.now(),
    }),
  },
];

describe("runMigrations", () => {
  it("applies all steps from v0 to v7", () => {
    const result = runMigrations({}, 0, 7, EXAMPLE_STEPS);
    expect(result.stepsApplied).toBe(7);
    expect(result.finalVersion).toBe(7);
    expect(result.downgradeDetected).toBe(false);
    expect(result.failed).toBe(false);
    expect(result.state.visionRetainHistory).toBe(true);
    expect(result.state.voiceConfirmAloud).toBe(true);
    expect(result.state.hapticIntensity).toBe(1.0);
    expect(result.state.appVersion).toBe("0.1.0");
    expect(typeof result.state.lastMigratedAt).toBe("number");
  });

  it("is idempotent: running migration twice on output state does not corrupt values", () => {
    const run1 = runMigrations({ speechRate: 1.2 }, 0, 7, EXAMPLE_STEPS);
    const run2 = runMigrations(run1.state, 7, 7, EXAMPLE_STEPS);
    expect(run2.stepsApplied).toBe(0);
    expect(run2.state).toEqual(run1.state);
  });

  it("applies only the steps needed for a partial migration (v3 → v5)", () => {
    const initial = { visionRetainHistory: true, lastSession: null, voiceConfirmAloud: true };
    const result = runMigrations(initial, 3, 5, EXAMPLE_STEPS);
    expect(result.stepsApplied).toBe(2);
    expect(result.finalVersion).toBe(5);
    const ss = result.state.setupStatus as Record<string, unknown>;
    expect(ss.offlineTablesCached).toBe(false);
  });

  it("preserves existing fields during migration", () => {
    const initial = { speechRate: 1.5, fontSize: 24 };
    const result = runMigrations(initial, 0, 7, EXAMPLE_STEPS);
    expect(result.state.speechRate).toBe(1.5);
    expect(result.state.fontSize).toBe(24);
  });

  it("does not overwrite fields that already have values", () => {
    const initial = { visionRetainHistory: false };
    const result = runMigrations(initial, 1, 2, EXAMPLE_STEPS);
    expect(result.state.visionRetainHistory).toBe(false);
  });

  it("handles null persisted state", () => {
    const result = runMigrations(null, 0, 7, EXAMPLE_STEPS);
    expect(result.stepsApplied).toBe(7);
    expect(result.state.visionRetainHistory).toBe(true);
  });

  it("handles undefined persisted state", () => {
    const result = runMigrations(undefined, 0, 7, EXAMPLE_STEPS);
    expect(result.stepsApplied).toBe(7);
  });

  it("detects downgrade and returns state unmodified", () => {
    const initial = { appVersion: "0.2.0", futureField: "keep" };
    const result = runMigrations(initial, 8, 7, EXAMPLE_STEPS);
    expect(result.downgradeDetected).toBe(true);
    expect(result.stepsApplied).toBe(0);
    expect(result.finalVersion).toBe(8);
    expect(result.state.futureField).toBe("keep");
  });

  it("handles a throwing migration step safely by falling back without throwing", () => {
    const faultySteps: MigrationStep[] = [
      {
        from: 0,
        to: 1,
        migrate: () => {
          throw new Error("Simulated corrupt data syntax exception");
        },
      },
    ];

    const fallbackDefaults = { safe: true, version: 1 };
    const result = runMigrations({ badData: true }, 0, 1, faultySteps, fallbackDefaults);

    expect(result.failed).toBe(true);
    expect(result.failureReason).toContain("Simulated corrupt data syntax exception");
    expect(result.state).toEqual(fallbackDefaults);
  });

  it("handles out-of-order step registration", () => {
    const reversed = [...EXAMPLE_STEPS].reverse();
    const result = runMigrations({}, 0, 7, reversed);
    expect(result.stepsApplied).toBe(7);
    expect(result.finalVersion).toBe(7);
  });

  it("round-trip: v7 state read on v7 code is identity", () => {
    const v7State = runMigrations({}, 0, 7, EXAMPLE_STEPS).state;
    const roundTrip = runMigrations(v7State, 7, 7, EXAMPLE_STEPS);
    expect(roundTrip.stepsApplied).toBe(0);
    expect(roundTrip.state).toEqual(v7State);
  });
});
