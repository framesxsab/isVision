import { lazy, Suspense, useEffect, useRef, type MutableRefObject, type ReactNode } from "react";
import { Navigate, Routes, Route, useLocation } from "react-router-dom";
import { SkipLinks } from "@/core/a11y/SkipLinks";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { OfflineBanner } from "@/components/OfflineBanner";
import { UpdateBanner } from "@/components/UpdateBanner";
import { KioskSessionBar } from "@/components/KioskSessionBar";
import { Skeleton } from "@/components/Skeleton";
import { TabBar } from "@/components/TabBar";
import { VoiceFab } from "@/components/VoiceFab";
import { useSettingsStore } from "@/core/store/settingsStore";
import { useRouteAnnounce } from "@/core/hooks/useRouteAnnounce";
import { useGlobalVoiceHotkey } from "@/core/hooks/useGlobalVoiceHotkey";
import { useScreenReaderModeHotkey } from "@/core/hooks/useScreenReaderModeHotkey";
import { useKioskModeHotkey } from "@/core/hooks/useKioskModeHotkey";
import { useDesktopGlobalShortcuts } from "@/core/hooks/useDesktopGlobalShortcuts";
import { useDarkModeSync } from "@/core/hooks/useDarkModeSync";

// Lazy-loaded module pages — each splits into its own chunk
const HomePage = lazy(() => import("@/pages/HomePage"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const OnboardingPage = lazy(() => import("@/pages/OnboardingPage"));
const TroubleshootPage = lazy(() => import("@/pages/TroubleshootPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));
const TouchExplorerPage = lazy(() => import("@/modules/touch-explorer/TouchExplorerPage"));
const VisionAssistantPage = lazy(() => import("@/modules/ai-vision/VisionAssistantPage"));
const ReaderPage = lazy(() => import("@/modules/reader/ReaderPage"));
const VoiceNavPage = lazy(() => import("@/modules/voice-nav/VoiceNavPage"));
const TactileOutputPage = lazy(() => import("@/modules/tactile-output/TactileOutputPage"));
const TactileDrillPage = lazy(() => import("@/modules/tactile-output/TactileDrillPage"));
const TactileGraphicsPage = lazy(() => import("@/modules/tactile-graphics/TactileGraphicsPage"));
const HardwareEmulatorPage = lazy(() => import("@/modules/tactile-output/HardwareEmulatorPage"));
const DeviceDiagnosticsPage = lazy(() => import("@/pages/DeviceDiagnosticsPage"));
const ResearchPlaygroundPage = lazy(() => import("@/pages/ResearchPlaygroundPage"));
const ShortcutsPage = lazy(() => import("@/pages/ShortcutsPage"));
const PersonalVaultPage = lazy(() => import("@/modules/vault/PersonalVaultPage"));

function PageLoader() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 pb-8 space-y-6">
      <div
        aria-hidden="true"
        className="h-7 w-40 rounded-lg bg-surface-2 motion-safe:animate-pulse"
      />
      <div className="rounded-2xl border border-surface-border bg-surface-1 p-5">
        <Skeleton label="Loading page" lines={4} />
      </div>
    </div>
  );
}

function RequireOnboarding({ children }: { children: ReactNode }) {
  const location = useLocation();
  const onboardingComplete = useSettingsStore((s) => s.onboardingComplete);

  if (!onboardingComplete) {
    const next = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/onboarding?next=${encodeURIComponent(next)}`} replace />;
  }

  return <>{children}</>;
}

function RouteFocusSync({
  lastPathRef,
}: {
  lastPathRef: MutableRefObject<string | null>;
}) {
  useRouteAnnounce(lastPathRef);
  return null;
}

export default function App() {
  const highContrast = useSettingsStore((s) => s.highContrast);
  const kioskMode = useSettingsStore((s) => s.kioskMode);
  const lastRoutePathRef = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("kiosk-active", kioskMode);
    return () => {
      document.documentElement.classList.remove("kiosk-active");
    };
  }, [kioskMode]);

  useEffect(() => {
    document.documentElement.classList.toggle("high-contrast", highContrast);
    return () => {
      document.documentElement.classList.remove("high-contrast");
    };
  }, [highContrast]);

  // F6 global hotkey to activate voice commands from any page
  useGlobalVoiceHotkey();

  // Alt+Shift+S global hotkey to toggle Screen Reader Mode
  useScreenReaderModeHotkey();

  // Alt+Shift+W global hotkey to end Clinic Kiosk session and wipe data
  useKioskModeHotkey();

  // System-wide desktop global shortcuts (no-op in browser/PWA mode)
  useDesktopGlobalShortcuts();

  // Sync high contrast with OS prefers-color-scheme
  useDarkModeSync();

  return (
    <div className={highContrast ? "high-contrast" : ""}>
      <SkipLinks />
      <UpdateBanner />
      <OfflineBanner />
      <KioskSessionBar />
      <main
        id="main-content"
        tabIndex={-1}
        className="pb-nav focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-inset"
      >
        <ErrorBoundary moduleName="app">
          <Suspense fallback={<PageLoader />}>
            <RouteFocusSync lastPathRef={lastRoutePathRef} />
            <Routes>
              <Route path="/" element={<RequireOnboarding><HomePage /></RequireOnboarding>} />
              <Route path="/settings" element={<RequireOnboarding><SettingsPage /></RequireOnboarding>} />
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/troubleshoot" element={<RequireOnboarding><TroubleshootPage /></RequireOnboarding>} />
              <Route
                path="/touch-explorer"
                element={
                  <ErrorBoundary moduleName="Touch Explorer">
                    <RequireOnboarding><TouchExplorerPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/ai-vision"
                element={
                  <ErrorBoundary moduleName="AI Vision">
                    <RequireOnboarding><VisionAssistantPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/reader"
                element={
                  <ErrorBoundary moduleName="Accessible Reader">
                    <RequireOnboarding><ReaderPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/voice-nav"
                element={
                  <ErrorBoundary moduleName="Voice Navigation">
                    <RequireOnboarding><VoiceNavPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/tactile-output"
                element={
                  <ErrorBoundary moduleName="Tactile Output Lab">
                    <RequireOnboarding><TactileOutputPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/tactile-drill"
                element={
                  <ErrorBoundary moduleName="Tactile Drill">
                    <RequireOnboarding><TactileDrillPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/tactile-graphics"
                element={
                  <ErrorBoundary moduleName="Tactile Graphics">
                    <RequireOnboarding><TactileGraphicsPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/hardware-emulator"
                element={
                  <ErrorBoundary moduleName="Hardware Emulator">
                    <RequireOnboarding><HardwareEmulatorPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/device-diagnostics"
                element={
                  <ErrorBoundary moduleName="Device Diagnostics">
                    <RequireOnboarding><DeviceDiagnosticsPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/research-playground"
                element={
                  <ErrorBoundary moduleName="Research Playground">
                    <RequireOnboarding><ResearchPlaygroundPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/shortcuts"
                element={
                  <ErrorBoundary moduleName="Shortcuts">
                    <RequireOnboarding><ShortcutsPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route
                path="/vault"
                element={
                  <ErrorBoundary moduleName="Personal Vault">
                    <RequireOnboarding><PersonalVaultPage /></RequireOnboarding>
                  </ErrorBoundary>
                }
              />
              <Route path="*" element={<RequireOnboarding><NotFoundPage /></RequireOnboarding>} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      <VoiceFab />
      <TabBar />
    </div>
  );
}
