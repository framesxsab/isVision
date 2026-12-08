// Troubleshoot — capability triage surface for users (and supporters helping
// over the phone) to see at a glance which browser features isVisible can use
// on this device. Per docs/ux-impact-plan.md this is intentionally a sub-page,
// not the primary onboarding surface — the *inline* "Camera is blocked, tap
// here to fix it" copy on each module is the real fix for non-technical users.
// This page is for cases where the inline copy isn't enough.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/Button";
import { IconArrowLeft } from "@/components/Icons";
import { InstallPrompt } from "@/components/InstallPrompt";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { useSettingsStore } from "@/core/store/settingsStore";
import { getBuildInfo } from "@/core/utils/buildInfo";
import { validateEnvironment, type EnvironmentReport } from "@/core/utils/envValidation";
import {
  checkReadiness,
  type ReadinessReport,
  LANGUAGE_LABELS,
} from "@/core/utils/offlineReadiness";
import type { LiblouisTableId } from "@/modules/tactile-output/liblouisAdapter";
import {
  detectCapability,
  queryMediaPermission,
  type CapabilityId,
  type CapabilityReport,
} from "@/core/utils/capabilities";

interface Row {
  id: string;
  label: string;
  hint: string;
  report: CapabilityReport;
  // Optional CTA — for permission-class rows we route to the onboarding
  // restart flow; for capability-class rows there's nothing actionable in
  // the app itself, so we leave it undefined.
  cta?: { label: string; onClick: () => void };
}

const CAPABILITY_LABELS: Record<CapabilityId, { label: string; hint: string }> = {
  camera: {
    label: "Camera API",
    hint: "Browser support needed before AI Vision can request camera access.",
  },
  microphone: {
    label: "Microphone API",
    hint: "Browser support needed before Voice Navigation can request microphone access.",
  },
  "speech-synthesis": {
    label: "Speech synthesis",
    hint: "The voice that reads pages and confirms actions.",
  },
  "speech-recognition": {
    label: "Speech recognition",
    hint: "Powers Voice Navigation and the F6 hotkey.",
  },
  "clipboard-write": {
    label: "Clipboard copy",
    hint: "Lets AI Vision and Tactile Lab copy text out.",
  },
  "clipboard-read": {
    label: "Clipboard paste",
    hint: "Lets Tactile Lab pick up text you've copied elsewhere.",
  },
  "web-serial": {
    label: "Web Serial",
    hint: "Needed to talk to a wired refreshable braille display.",
  },
  "web-hid": {
    label: "WebHID",
    hint: "Alternative path to braille hardware on Chromium.",
  },
  vibration: {
    label: "Vibration",
    hint: "Adds haptic orientation cues on supported phones and tablets.",
  },
  "service-worker": {
    label: "Service worker",
    hint: "Keeps the installed app shell available offline.",
  },
  "cache-storage": {
    label: "Cache Storage",
    hint: "Stores braille translation assets and app files for offline use.",
  },
};

// Order matters — the items a blind user is most likely to need are at the
// top, with hardware capabilities at the bottom (hardware is contributor /
// power-user territory, not the default journey).
const CAPABILITY_ORDER: CapabilityId[] = [
  "camera",
  "microphone",
  "speech-synthesis",
  "speech-recognition",
  "vibration",
  "clipboard-write",
  "clipboard-read",
  "service-worker",
  "cache-storage",
  "web-serial",
  "web-hid",
];

export default function TroubleshootPage() {
  const navigate = useNavigate();
  const announce = useAnnounce();
  const setupStatus = useSettingsStore((s) => s.setupStatus);
  const setSetupStatus = useSettingsStore((s) => s.setSetupStatus);

  // Detect everything on mount and on a manual refresh. We don't auto-poll —
  // a blind user re-reading the page should hear stable content, not have
  // it shift under them every second.
  const [refreshTick, setRefreshTick] = useState(0);

  const rows = useMemo<Row[]>(() => {
    // Permission rows come first because they're the most common source of
    // "the app feels broken" — and the ones we can actually fix in-app.
    const permissionRows: Row[] = [
      {
        id: "camera-permission",
        label: "Camera access",
        hint: "Required for AI Vision scene descriptions.",
        report: permissionToReport(setupStatus.camera, "camera"),
        cta:
          setupStatus.camera === "granted"
            ? undefined
            : {
                label: "Re-run setup",
                onClick: () => navigate("/onboarding?restart=1"),
              },
      },
      {
        id: "microphone-permission",
        label: "Microphone access",
        hint: "Required for Voice Navigation and the F6 hotkey.",
        report: permissionToReport(setupStatus.microphone, "microphone"),
        cta:
          setupStatus.microphone === "granted"
            ? undefined
            : {
                label: "Re-run setup",
                onClick: () => navigate("/onboarding?restart=1"),
              },
      },
    ];

    const capabilityRows: Row[] = CAPABILITY_ORDER.map((id) => {
      const meta = CAPABILITY_LABELS[id];
      return {
        id,
        label: meta.label,
        hint: meta.hint,
        report: detectCapability(id),
      };
    });

    return [...permissionRows, ...capabilityRows];
    // refreshTick is the explicit "re-read" signal; including setupStatus in
    // deps makes the permission rows track the store live without a manual
    // refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupStatus, refreshTick, navigate]);

  const blockedCount = rows.filter((r) => !r.report.available).length;

  const refreshPermissionStatus = useCallback(async () => {
    const [camera, microphone] = await Promise.all([
      queryMediaPermission("camera"),
      queryMediaPermission("microphone"),
    ]);
    setSetupStatus({
      ...(camera ? { camera } : {}),
      ...(microphone ? { microphone } : {}),
    });
  }, [setSetupStatus]);

  useEffect(() => {
    announce(
      blockedCount === 0
        ? "Troubleshoot. Everything looks ready on this device."
        : `Troubleshoot. ${blockedCount} item${blockedCount === 1 ? " needs" : "s need"} attention.`
    );
    // We deliberately re-announce when the blocked count changes so a
    // returning user with a fix in hand hears the new summary.
  }, [announce, blockedCount]);

  useEffect(() => {
    void refreshPermissionStatus();
    const onFocus = () => void refreshPermissionStatus();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshPermissionStatus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshPermissionStatus]);

  const handleRefresh = () => {
    void refreshPermissionStatus();
    setRefreshTick((t) => t + 1);
    announce("Status refreshed.");
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header
        style={{ top: "var(--kiosk-bar-height, 0px)" }}
        className="sticky z-30 bg-gray-900/95 backdrop-blur border-b border-gray-700 px-4 py-3"
      >
        <div className="flex items-center justify-between max-w-lg mx-auto">
          <Button variant="ghost" onClick={() => navigate("/settings")} aria-label="Back to settings">
            <IconArrowLeft className="w-5 h-5 inline mr-1" /> Settings
          </Button>
          <h1
            tabIndex={-1}
            className="text-lg font-bold text-white rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900"
          >
            Troubleshoot
          </h1>
          <div className="w-20" />
        </div>
      </header>

      <div className="flex-1 px-4 py-5 pb-nav max-w-lg mx-auto w-full space-y-6">
        <section
          aria-label="Summary"
          className={`rounded-2xl border p-4 ${
            blockedCount === 0
              ? "bg-emerald-500/10 border-emerald-400/30"
              : "bg-amber-500/10 border-amber-400/30"
          }`}
        >
          <p className="text-stone-50 font-semibold mb-1">
            {blockedCount === 0
              ? "Everything looks ready"
              : `${blockedCount} item${blockedCount === 1 ? "" : "s"} need attention`}
          </p>
          <p className="text-sm text-stone-300 leading-relaxed">
            Each row below shows whether a feature is available on this device
            and what to do when it isn't. Most modules will still work without
            the optional hardware features.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={handleRefresh} aria-label="Refresh capability checks">
              Refresh
            </Button>
            <Button
              variant="secondary"
              onClick={() => navigate("/onboarding?restart=1")}
              aria-label="Re-open the setup walkthrough"
            >
              Re-run setup
            </Button>
          </div>
        </section>

        <section aria-label="Capability details">
          <ul className="space-y-2">
            {rows.map((row) => (
              <CapabilityRow key={row.id} row={row} />
            ))}
          </ul>
        </section>

        <InstallPrompt />

        <BuildInfoSection />
        <OfflineReadinessSection />
        <EnvironmentCheckSection />
        <MigrationSection />
      </div>
    </div>
  );
}

function CapabilityRow({ row }: { row: Row }) {
  const ok = row.report.available;
  const tone = ok
    ? { dot: "bg-emerald-400", state: "Ready", stateClass: "text-emerald-300" }
    : { dot: "bg-rose-400", state: "Unavailable", stateClass: "text-rose-300" };
  return (
    <li
      // The whole row gets one aria-label so screen-reader users hear the
      // status, the label, and the suggestion together — not three jumpy
      // announcements as focus walks the inner spans.
      className="surface-card border border-surface-border rounded-xl p-3"
      aria-label={`${row.label}: ${tone.state}. ${row.report.available ? row.hint : row.report.reason + " " + row.report.suggestion}`}
    >
      <div className="flex items-start gap-3" aria-hidden="true">
        <span
          className={`mt-1.5 inline-block w-2.5 h-2.5 rounded-full ${tone.dot} shadow-[0_0_8px_currentColor]`}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-stone-50 font-medium">{row.label}</span>
            <span className={`text-sm ${tone.stateClass}`}>{tone.state}</span>
          </div>
          <p className="text-xs text-stone-400 mt-1 leading-relaxed">
            {ok ? row.hint : row.report.reason}
          </p>
          {!ok && row.report.suggestion && (
            <p className="text-xs text-stone-300 mt-1 leading-relaxed">
              {row.report.suggestion}
            </p>
          )}
        </div>
      </div>
      {row.cta && (
        // The button must stay OUTSIDE the aria-hidden wrapper above —
        // hiding a focusable control from assistive tech strands keyboard
        // and screen-reader users (axe: aria-hidden-focus). The row label
        // already announced the problem; this is the fix action.
        <div className="mt-3 pl-[22px]">
          <button
            type="button"
            onClick={row.cta.onClick}
            aria-label={`${row.cta.label} for ${row.label}`}
            className="min-h-touch px-3 py-2 rounded-lg text-sm font-medium bg-surface-2 hover:bg-surface-3 text-stone-100 border border-surface-border focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
          >
            {row.cta.label}
          </button>
        </div>
      )}
    </li>
  );
}

// Translate the persisted permission tri-state into the same CapabilityReport
// shape the rest of the page uses, so the row renderer doesn't have to fork
// for permission vs. feature checks.
function permissionToReport(
  state: "granted" | "denied" | "unknown",
  kind: "camera" | "microphone"
): CapabilityReport {
  if (state === "granted") {
    return { available: true, reason: "", suggestion: "" };
  }
  if (state === "denied") {
    return {
      available: false,
      reason: `${kind === "camera" ? "Camera" : "Microphone"} access is blocked.`,
      suggestion: `Re-run setup, or allow ${kind} access for this site in your browser settings.`,
    };
  }
  return {
    available: false,
    reason: `${kind === "camera" ? "Camera" : "Microphone"} access hasn't been granted yet.`,
    suggestion: "Re-run setup to grant access.",
  };
}

// --- Phase 7 Diagnostic Sections ---

function BuildInfoSection() {
  const info = getBuildInfo();
  return (
    <section aria-label="Build information" className="space-y-2">
      <h2 className="text-sm font-semibold text-stone-300 uppercase tracking-wider">Build Info</h2>
      <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
        <InfoRow label="Version" value={info.version} />
        <InfoRow label="Built" value={info.timestamp ? new Date(info.timestamp).toLocaleString() : "dev"} />
        <InfoRow label="Commit" value={info.commit || "—"} />
      </div>
    </section>
  );
}

function OfflineReadinessSection() {
  const [report, setReport] = useState<ReadinessReport | null>(null);

  useEffect(() => {
    void checkReadiness().then(setReport);
  }, []);

  if (!report) return null;

  return (
    <section aria-label="Offline readiness" className="space-y-2">
      <h2 className="text-sm font-semibold text-stone-300 uppercase tracking-wider">Offline Readiness</h2>
      <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
        <StatusRow label="App Shell" status={report.appShell} />
        <StatusRow label="Liblouis Runtime" status={report.liblouisRuntime} />
        {(Object.entries(report.tables) as [LiblouisTableId, string][]).map(([id, status]) => (
          <StatusRow key={id} label={`Table: ${LANGUAGE_LABELS[id] ?? id}`} status={status as "cached" | "missing" | "unknown"} />
        ))}
        <InfoRow label="Service Worker" value={report.serviceWorkerState} />
        <InfoRow label="Cache Storage" value={report.estimatedStorageKB != null ? `~${report.estimatedStorageKB} KB` : "unknown"} />
        <InfoRow label="Last Online" value={report.lastOnlineAt ? new Date(report.lastOnlineAt).toLocaleTimeString() : "—"} />
      </div>
    </section>
  );
}

function EnvironmentCheckSection() {
  const [report, setReport] = useState<EnvironmentReport | null>(null);

  useEffect(() => {
    setReport(validateEnvironment());
  }, []);

  if (!report) return null;

  return (
    <section aria-label="Environment checks" className="space-y-2">
      <h2 className="text-sm font-semibold text-stone-300 uppercase tracking-wider">Environment</h2>
      <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
        {report.checks.map((check) => (
          <div key={check.id} className="flex items-baseline gap-2">
            <span className={`text-xs font-mono ${check.passed ? "text-emerald-400" : "text-rose-400"}`}>
              {check.passed ? "✓" : "✗"}
            </span>
            <span className="text-sm text-stone-200">{check.label}</span>
            {!check.passed && check.suggestion && (
              <span className="text-xs text-stone-400"> — {check.suggestion}</span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function MigrationSection() {
  const appVersion = useSettingsStore((s) => s.appVersion);
  const lastMigratedAt = useSettingsStore((s) => s.lastMigratedAt);

  return (
    <section aria-label="State migration" className="space-y-2">
      <h2 className="text-sm font-semibold text-stone-300 uppercase tracking-wider">State</h2>
      <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
        <InfoRow label="Settings Version" value={`v7 (app ${appVersion})`} />
        <InfoRow label="Last Migrated" value={lastMigratedAt ? new Date(lastMigratedAt).toLocaleString() : "never"} />
      </div>
    </section>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between items-baseline gap-2">
      <span className="text-sm text-stone-400">{label}</span>
      <span className="text-sm text-stone-200 font-mono">{value}</span>
    </div>
  );
}

function StatusRow({ label, status }: { label: string; status: "cached" | "missing" | "unknown" }) {
  const color = status === "cached" ? "text-emerald-400" : status === "missing" ? "text-rose-400" : "text-stone-500";
  return (
    <div className="flex justify-between items-baseline gap-2">
      <span className="text-sm text-stone-400">{label}</span>
      <span className={`text-sm font-mono ${color}`}>{status}</span>
    </div>
  );
}
