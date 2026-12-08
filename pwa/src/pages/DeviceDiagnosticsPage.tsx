import { useState, useCallback, useEffect } from "react";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/Button";
import { deviceManager } from "@/modules/tactile-output/deviceManager";
import { useAnnounce } from "@/core/a11y/AriaLive";
import { setEnabled, isEnabled, uninstallPlugin, installPlugin, parseManifest } from "@/modules/tactile-output/registry";
import { createLoggingSink } from "@/modules/tactile-output/plugin";
import { bridgeClient } from "@/core/bridge/bridgeClient";
import type { RuntimeDiagnostics } from "@/core/bridge/bridgeTypes";
import {
  getDesktopShortcutStatus,
  type GlobalShortcutStatusReport,
} from "@/core/platform/desktopShortcuts";
import {
  getOsInspectorStatus,
  type OsInspectorStatus,
} from "@/core/platform/osInspector";
import {
  LOCAL_VISION_MODELS,
  probeLocalVisionCapabilities,
  type LocalVisionCapabilityReport,
} from "@/core/ai/localModelManager";
import { ISVISION_SDK_VERSION, pluginRegistry } from "@/sdk";

export default function DeviceDiagnosticsPage() {
  const [current, setCurrent] = useState<string | null>(deviceManager.getCurrentName());
  const [messages, setMessages] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [nativeDiag, setNativeDiag] = useState<RuntimeDiagnostics | null>(null);
  const [shortcutStatus, setShortcutStatus] = useState<GlobalShortcutStatusReport | null>(null);
  const [osInspectorStatus, setOsInspectorStatus] = useState<OsInspectorStatus | null>(null);
  const [localVisionCaps, setLocalVisionCaps] = useState<LocalVisionCapabilityReport | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [exportedJson, setExportedJson] = useState<string | null>(null);
  const announce = useAnnounce();

  const devices = deviceManager.list();
  void tick;

  const handleConnect = useCallback(async (name: string) => {
    setError(null);
    try {
      await deviceManager.connect(name);
      setCurrent(name);
      const msg = `Connected to ${name}`;
      setMessages((m) => [...m, msg]);
      announce(msg);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Connect failed";
      setError(msg);
      announce(msg, "assertive");
    }
  }, [announce]);

  const handleDisconnect = useCallback(() => {
    deviceManager.disconnect();
    setCurrent(null);
    const msg = "Disconnected";
    setMessages((m) => [...m, msg]);
    announce(msg);
  }, [announce]);

  const handleHotSwap = useCallback(async (name: string) => {
    setError(null);
    try {
      const sink = await deviceManager.connect(name);
      deviceManager.setSink(sink);
      setCurrent(name);
      const msg = `Hot-swapped to ${name} without reload`;
      setMessages((m) => [...m, msg]);
      announce(msg);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Hot-swap failed";
      setError(msg);
      announce(msg, "assertive");
    }
  }, [announce]);

  const handleToggle = useCallback((name: string, on: boolean) => {
    setEnabled(name, on);
    setTick((t) => t + 1);
    const msg = `${name} ${on ? "enabled" : "disabled"}`;
    setMessages((m) => [...m, msg]);
    announce(msg);
  }, [announce]);

  const handleUninstall = useCallback((name: string) => {
    const ok = uninstallPlugin(name);
    setTick((t) => t + 1);
    const msg = ok ? `Uninstalled ${name}` : `Failed to uninstall ${name}`;
    setMessages((m) => [...m, msg]);
    announce(msg);
  }, [announce]);

  const handleInstallFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const m = parseManifest(json);
      if (!m) throw new Error("Invalid manifest");
      const ok = installPlugin(m, () => createLoggingSink());
      const msg = ok ? `Installed ${m.name} (sandbox)` : `Failed to install ${m.name}`;
      setMessages((mm) => [...mm, msg]);
      announce(msg);
      setTick((t) => t + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Install failed";
      setError(msg);
      announce(msg, "assertive");
    }
  }, [announce]);

  const refreshDiagnostics = useCallback(async () => {
    setDiagLoading(true);
    try {
      const [diag, shortcuts, osInspector, localVision] = await Promise.all([
        bridgeClient.getDiagnostics(),
        getDesktopShortcutStatus(),
        getOsInspectorStatus(),
        probeLocalVisionCapabilities(),
      ]);
      setNativeDiag(diag);
      setShortcutStatus(shortcuts);
      setOsInspectorStatus(osInspector);
      setLocalVisionCaps(localVision);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to fetch diagnostics";
      setError(msg);
    } finally {
      setDiagLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleExportDiagnostics = useCallback(async () => {
    try {
      const json = await bridgeClient.exportDiagnostics();
      setExportedJson(json);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `isvision-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      announce("Content-safe diagnostics exported successfully.");
    } catch {
      announce("Failed to export diagnostics.", "assertive");
    }
  }, [announce]);

  const handleRestartSidecar = useCallback(async () => {
    try {
      announce("Restarting companion sidecar...");
      const ok = await bridgeClient.restartSidecar();
      if (ok) {
        announce("Companion restarted successfully.");
        await refreshDiagnostics();
      } else {
        announce("Companion restart returned failure.", "assertive");
      }
    } catch {
      announce("Companion restart failed.", "assertive");
    }
  }, [announce, refreshDiagnostics]);

  return (
    <PageShell title="Device Diagnostics" accent="emerald">
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        <section aria-labelledby="devices-heading" className="surface-panel border border-surface-border rounded-2xl p-5">
          <h2 id="devices-heading" className="text-lg font-semibold text-stone-50">Available devices</h2>
          <p className="text-sm text-stone-400 mt-1">Auto-discovered via runtime capability detection. Hot-swap does not reload the page.</p>
          {devices.length === 0 ? (
            <p className="text-sm text-stone-500 mt-4" role="status">No devices registered. Import a sink to register.</p>
          ) : (
            <>
              <ul className="mt-4 space-y-2" aria-label="Device list">
                {devices.map((d) => (
                  <li key={d.manifest.name} className="flex flex-col gap-2 surface-card border border-surface-border rounded-xl p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <span className="text-stone-50 font-medium">{d.manifest.name}</span>
                        <span className="ml-2 text-xs text-stone-400">v{d.manifest.version}</span>
                        <span className={`ml-2 text-xs px-2 py-0.5 rounded-full border ${d.available ? "text-emerald-300 border-emerald-400/30 bg-emerald-500/10" : "text-amber-300 border-amber-400/30 bg-amber-500/10"}`}>
                          {d.available ? "Available" : d.reason}
                        </span>
                        <p className="text-xs text-stone-500 mt-1">{d.manifest.cells} cells, {d.manifest.dots}-dot, {d.manifest.capabilities.join(", ")} {d.manifest.requires?.length ? `· requires ${d.manifest.requires.join(", ")}` : ""}</p>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-stone-400">
                        <input type="checkbox" role="switch" aria-checked={isEnabled(d.manifest.name)} checked={isEnabled(d.manifest.name)} onChange={(e) => handleToggle(d.manifest.name, e.target.checked)} className="sr-only peer" />
                        <span aria-hidden="true" className="w-10 h-6 rounded-full bg-surface-3 peer-checked:bg-primary-500/40 border border-surface-border block relative"><span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-stone-200 peer-checked:translate-x-4 transition-transform block" /></span>
                        {isEnabled(d.manifest.name) ? "Enabled" : "Disabled"}
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" onClick={() => handleConnect(d.manifest.name)} disabled={!d.available} aria-label={`Connect to ${d.manifest.name}`}>
                        Connect
                      </Button>
                      <Button variant="ghost" onClick={() => handleHotSwap(d.manifest.name)} disabled={!d.available} aria-label={`Hot-swap to ${d.manifest.name}`}>
                        Hot-swap
                      </Button>
                      <Button variant="ghost" onClick={() => handleUninstall(d.manifest.name)} aria-label={`Uninstall ${d.manifest.name}`}>
                        Uninstall
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                <label className="text-sm text-stone-300">Install plugin from manifest JSON
                  <input type="file" accept=".json" onChange={handleInstallFile} className="block mt-2 text-sm text-stone-400 file:mr-3 file:rounded-lg file:border file:border-surface-border file:bg-surface-2 file:text-stone-200 file:px-3 file:py-2" aria-label="Install plugin manifest" />
                </label>
                <p className="text-xs text-stone-500 mt-1">Safe sandbox: factory wrapped in try/catch, version and dependency validated before registration.</p>
              </div>
            </>
          )}
          <div className="mt-4 flex gap-2">
            <Button variant="ghost" onClick={handleDisconnect} disabled={!current} aria-label="Disconnect current device">Disconnect</Button>
            <span className="text-sm text-stone-400 py-3" role="status" aria-live="polite">Current: {current ?? "none"}</span>
          </div>
          {error && <p className="text-sm text-rose-300 mt-3" role="alert">{error}</p>}
        </section>

        <section aria-labelledby="transcript-heading" className="surface-panel border border-surface-border rounded-2xl p-5">
          <h2 id="transcript-heading" className="text-lg font-semibold text-stone-50">Transcript</h2>
          {messages.length === 0 ? (
            <p className="text-sm text-stone-500 mt-2">No actions yet. Connect a device to see live announcements.</p>
          ) : (
            <ol className="mt-2 space-y-1" aria-label="Transcript">
              {messages.map((m, i) => <li key={i} className="text-sm text-stone-300">{m}</li>)}
            </ol>
          )}
          <div aria-live="polite" aria-atomic="true" className="sr-only">{messages[messages.length - 1] ?? ""}</div>
        </section>

        <section aria-labelledby="native-diag-heading" className="surface-panel border border-surface-border rounded-2xl p-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h2 id="native-diag-heading" className="text-lg font-semibold text-stone-50">Native Runtime Supervisor & Bridge Diagnostics</h2>
              <p className="text-sm text-stone-400 mt-1">Authoritative hardware state, process supervisor health, and protocol negotiation.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={refreshDiagnostics} disabled={diagLoading} aria-label="Refresh diagnostics">
                {diagLoading ? "Refreshing..." : "Refresh"}
              </Button>
              <Button variant="secondary" onClick={handleExportDiagnostics} aria-label="Export content-safe diagnostics JSON">
                Export diagnostics
              </Button>
              <Button variant="ghost" onClick={handleRestartSidecar} aria-label="Restart companion sidecar process">
                Restart companion
              </Button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
            <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
              <span className="text-xs text-stone-500 uppercase tracking-wider font-semibold">Versions & Protocol</span>
              <p className="text-stone-300"><span className="text-stone-400">Desktop:</span> {nativeDiag?.desktopVersion ?? "0.3.0-rc"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Companion:</span> {nativeDiag?.companionVersion ?? "Unknown"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Bridge Protocol:</span> {nativeDiag?.protocolVersion ?? "Unknown"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Transport:</span> {nativeDiag?.runtimeTransport ?? "Unknown"}</p>
            </div>

            <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
              <span className="text-xs text-stone-500 uppercase tracking-wider font-semibold">Process Supervisor</span>
              <p className="text-stone-300"><span className="text-stone-400">Status:</span> {nativeDiag?.sidecarStatus ?? "Unknown"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Restarts:</span> {nativeDiag?.restartCount ?? 0} / {nativeDiag?.maxRestarts ?? 3}</p>
              <p className="text-stone-300"><span className="text-stone-400">Integrity:</span> {nativeDiag?.integrityVerified ? "SHA-256 Verified" : "Unverified / Dev Mode"}</p>
              <p className="text-stone-300 truncate" title={nativeDiag?.sidecarSha256}><span className="text-stone-400">Digest:</span> {nativeDiag?.sidecarSha256 ? `${nativeDiag.sidecarSha256.slice(0, 16)}...` : "None"}</p>
            </div>

            <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
              <span className="text-xs text-stone-500 uppercase tracking-wider font-semibold">Hardware Adapter</span>
              <p className="text-stone-300"><span className="text-stone-400">Requested:</span> {nativeDiag?.adapterRequested ?? "auto"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Active:</span> {nativeDiag?.adapterActive ?? "none"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Simulation:</span> {nativeDiag?.simulationMode ? "Yes (Mock Display)" : "No (Physical)"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Device:</span> {nativeDiag?.deviceName ?? "Unknown"}</p>
            </div>

            <div className="surface-card border border-surface-border rounded-xl p-3 space-y-1">
              <span className="text-xs text-stone-500 uppercase tracking-wider font-semibold">BrlAPI & Physical State</span>
              <p className="text-stone-300"><span className="text-stone-400">BrlAPI:</span> {nativeDiag?.brlapiInstalled ? "Available" : "Not installed"}</p>
              <p className="text-stone-300"><span className="text-stone-400">BRLTTY Daemon:</span> {nativeDiag?.brlttyReachable ? "Reachable" : "Unreachable"}</p>
              <p className="text-stone-300"><span className="text-stone-400">Physical Display:</span> {nativeDiag?.physicalDisplayConnected ? "Connected" : (nativeDiag?.simulationMode ? "Simulation Only" : "Not connected")}</p>
              <p className="text-stone-300"><span className="text-stone-400">Dimensions:</span> {nativeDiag?.cellCount ?? 0} cells · {nativeDiag?.dotCount ?? 8} dots</p>
            </div>
          </div>

          {nativeDiag?.lastError && (
            <div className="mt-4 p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-sm text-rose-300" role="alert">
              <p className="font-semibold">Last Runtime Error: {nativeDiag.lastErrorCode ?? "RUNTIME_ERROR"}</p>
              <p className="text-xs mt-1 text-rose-200">{nativeDiag.lastError}</p>
            </div>
          )}

          {exportedJson && (
            <div className="mt-4">
              <h3 className="text-xs font-semibold text-stone-400 uppercase tracking-wider">Exported Diagnostics Preview</h3>
              <pre className="text-xs text-stone-300 mt-1 bg-surface-2 border border-surface-border rounded-lg p-3 overflow-auto max-h-48">{exportedJson}</pre>
            </div>
          )}
        </section>

        <section
          aria-labelledby="shortcuts-diag-heading"
          className="surface-panel border border-surface-border rounded-2xl p-5"
          data-testid="desktop-shortcuts-status"
        >
          <h2 id="shortcuts-diag-heading" className="text-lg font-semibold text-stone-50">
            Desktop Global Shortcuts
          </h2>
          <p className="text-sm text-stone-400 mt-1">
            {shortcutStatus?.supported
              ? "System-wide shortcuts capture clipboard text cleanly even while focus is outside isVision."
              : "Browser/PWA runtime detected — global OS shortcuts require the Tauri Desktop shell."}
          </p>
          <ul className="mt-4 space-y-2" aria-label="Global shortcut registration status">
            {(shortcutStatus?.shortcuts ?? []).map((s) => (
              <li
                key={s.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 surface-card border border-surface-border rounded-xl p-3 text-sm"
              >
                <div>
                  <span className="font-mono text-primary-300 font-semibold">{s.accelerator}</span>
                  <p className="text-xs text-stone-300 mt-0.5">{s.description}</p>
                </div>
                <span
                  className={`text-xs px-2.5 py-1 rounded-full border self-start sm:self-center ${
                    s.registered
                      ? "text-emerald-300 border-emerald-400/30 bg-emerald-500/10"
                      : "text-amber-300 border-amber-400/30 bg-amber-500/10"
                  }`}
                >
                  {s.registered
                    ? "Registered"
                    : s.conflictReason || "Unavailable in Web mode"}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="os-inspector-diag-heading"
          data-testid="os-inspector-diagnostics"
          className="surface-panel border border-surface-border rounded-2xl p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 id="os-inspector-diag-heading" className="text-lg font-semibold text-stone-50">
              OS-Wide UI Automation Inspector
            </h2>
            <span className="text-xs px-2.5 py-0.5 rounded bg-surface-2 text-stone-300 font-mono">
              Global Toggle: Ctrl+Alt+I
            </span>
          </div>
          <p className="text-xs text-stone-400 mb-3">
            {osInspectorStatus?.supported
              ? "Dedicated Win32 MTA UI Automation background thread (opt-in only; parks at 0% CPU when idle)."
              : "Browser / PWA fallback active (Windows UI Automation requires the Tauri desktop shell)."}
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-surface-2 border border-surface-border">
              <dt className="text-stone-400">Inspector State</dt>
              <dd className="font-mono text-stone-100 mt-1">
                {osInspectorStatus?.active ? "Active" : "Idle / Opt-in Off"}
              </dd>
            </div>
            <div className="p-3 rounded-xl bg-surface-2 border border-surface-border">
              <dt className="text-stone-400">Poll Interval / Worker Thread</dt>
              <dd className="font-mono text-stone-100 mt-1">
                {osInspectorStatus ? `${osInspectorStatus.pollIntervalMs} ms` : "130 ms"} ·{" "}
                {osInspectorStatus?.threadRunning ? "Running" : "Not spawned"}
              </dd>
            </div>
          </dl>
          {osInspectorStatus?.lastError && (
            <p className="mt-2.5 text-xs text-amber-300" role="status" aria-live="off">
              {osInspectorStatus.lastError}
            </p>
          )}
        </section>

        <section
          aria-labelledby="sdk-diag-heading"
          data-testid="sdk-diagnostics-panel"
          className="surface-panel border border-surface-border rounded-2xl p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 id="sdk-diag-heading" className="text-lg font-semibold text-stone-50">
              Open-Source Plugin SDK &amp; Local Vision Readiness
            </h2>
            <span className="text-xs px-2.5 py-0.5 rounded bg-surface-2 text-stone-300 font-mono">
              SDK v{ISVISION_SDK_VERSION}
            </span>
          </div>
          <p className="text-xs text-stone-400 mb-3">
            Hardware capability probe for opt-in on-device vision models (Florence-2 / SmolVLM descriptors) and fault-isolated SDK adapters. No model weights are bundled or auto-downloaded.
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-surface-2 border border-surface-border">
              <dt className="text-stone-400">WebGPU / WASM SIMD</dt>
              <dd className="font-mono text-stone-100 mt-1">
                {localVisionCaps?.webGpuAdapterAvailable
                  ? `WebGPU Ready (${localVisionCaps.adapterSummary ?? "Adapter"})`
                  : localVisionCaps?.webGpuApiPresent
                    ? "WebGPU API present (no adapter)"
                    : "WebGPU Unavailable"}
                {" · "}
                {localVisionCaps?.wasmSimdSupported ? "WASM SIMD Ready" : "WASM Baseline"}
              </dd>
            </div>
            <div className="p-3 rounded-xl bg-surface-2 border border-surface-border">
              <dt className="text-stone-400">Registered SDK Plugins &amp; Cue Profile</dt>
              <dd className="font-mono text-stone-100 mt-1">
                {pluginRegistry.listPlugins().length} registered ·{" "}
                {pluginRegistry.getActiveSpatialCueProfile()?.name ?? "Default"}
              </dd>
            </div>
            <div className="p-3 rounded-xl bg-surface-2 border border-surface-border">
              <dt className="text-stone-400">Opt-In Model Catalog &amp; Kiosk Guard</dt>
              <dd className="font-mono text-stone-100 mt-1">
                {LOCAL_VISION_MODELS.length} models (Not Installed) ·{" "}
                {localVisionCaps?.persistentCacheAllowed === false
                  ? "Cache Blocked (Kiosk Mode)"
                  : "Opt-In Cache Allowed"}
              </dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="diag-heading" className="surface-panel border border-surface-border rounded-2xl p-5">
          <h2 id="diag-heading" className="text-lg font-semibold text-stone-50">Local Device Registry (In-Memory Sinks)</h2>
          <pre className="text-xs text-stone-400 mt-2 overflow-auto">{JSON.stringify(deviceManager.diagnostics(), null, 2)}</pre>
        </section>
      </div>
    </PageShell>
  );
}
