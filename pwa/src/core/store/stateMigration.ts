// State migration framework for isVision persisted stores.
//
// Complies with Phase 7 Master Instructions (Sections 26, 27, 28, 29, 54):
// - Central, version-gated migration execution.
// - Idempotent steps.
// - Safe migration failure: preserves diagnostics, reverts to default/snapshot if corrupted,
//   never crashes application startup, and never exposes stack traces.
// - Retains an in-memory snapshot until migration completes successfully.

export interface MigrationStep {
  /** The version this step migrates FROM. */
  from: number;
  /** The version this step migrates TO. */
  to: number;
  /** Pure function that transforms persisted state. */
  migrate: (state: Record<string, unknown>) => Record<string, unknown>;
}

export interface MigrationResult {
  state: Record<string, unknown>;
  /** The version after all applicable migrations ran. */
  finalVersion: number;
  /** How many migration steps were applied. */
  stepsApplied: number;
  /** Whether a downgrade was detected (stored version > target). */
  downgradeDetected: boolean;
  /** True if an error occurred during migration and safe fallback was activated. */
  failed: boolean;
  /** Human-readable diagnostic reason if failed (no raw stack traces). */
  failureReason?: string;
}

/**
 * Run a chain of migration steps on persisted state with snapshot backup and safe fallback.
 *
 * Steps are applied in `from` order. Only steps where
 * `from >= fromVersion && to <= targetVersion` are applied.
 *
 * If `fromVersion > targetVersion`, the state is returned unmodified and
 * `downgradeDetected` is set — we never discard newer state.
 */
export function runMigrations(
  persisted: Record<string, unknown> | null | undefined,
  fromVersion: number,
  targetVersion: number,
  steps: readonly MigrationStep[],
  defaultFallback?: Record<string, unknown>,
): MigrationResult {
  // 1. Take in-memory snapshot before applying any mutations
  const snapshot: Record<string, unknown> = { ...(persisted ?? {}) };

  // Downgrade guard: opening older code with newer persisted data.
  // We keep the state as-is rather than risk destructive transforms.
  if (fromVersion > targetVersion) {
    return {
      state: snapshot,
      finalVersion: fromVersion,
      stepsApplied: 0,
      downgradeDetected: true,
      failed: false,
    };
  }

  // Sort steps by `from` to ensure correct ordering even if registered out of sequence
  const sorted = [...steps].sort((a, b) => a.from - b.from);

  let state: Record<string, unknown> = { ...snapshot };
  let applied = 0;
  let currentVersion = fromVersion;

  try {
    for (const step of sorted) {
      if (step.from >= currentVersion && step.to <= targetVersion) {
        state = step.migrate(state);
        currentVersion = step.to;
        applied++;
      }
    }

    return {
      state,
      finalVersion: currentVersion,
      stepsApplied: applied,
      downgradeDetected: false,
      failed: false,
    };
  } catch (err) {
    // Safe failure: do not crash application startup.
    // Fall back to clean defaults if provided, otherwise preserve clean snapshot.
    const failureReason =
      err instanceof Error
        ? `Migration from v${currentVersion} failed: ${err.message}`
        : "Unknown migration error";

    return {
      state: defaultFallback ? { ...defaultFallback } : snapshot,
      finalVersion: defaultFallback ? targetVersion : currentVersion,
      stepsApplied: applied,
      downgradeDetected: false,
      failed: true,
      failureReason,
    };
  }
}
