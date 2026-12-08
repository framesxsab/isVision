import { useEffect, useRef, type MutableRefObject } from "react";
import { useLocation } from "react-router-dom";
import { useAnnounce } from "../a11y/AriaLive";

const routeTitles: Record<string, string> = {
  "/": "Home",
  "/settings": "Settings",
  "/onboarding": "Welcome",
  "/touch-explorer": "Touch Explorer",
  "/ai-vision": "AI Vision",
  "/reader": "Accessible Reader",
  "/voice-nav": "Voice Navigation",
  "/tactile-output": "Tactile Lab",
  "/tactile-drill": "Tactile Drill",
  "/tactile-graphics": "Tactile Graphics",
  "/hardware-emulator": "Hardware Emulator",
  "/device-diagnostics": "Device Diagnostics",
  "/research-playground": "Research Playground",
  "/shortcuts": "Keyboard Shortcuts",
  "/troubleshoot": "Troubleshoot",
  "/vault": "Personal Vault",
};

export function getRouteTitle(pathname: string): string {
  return routeTitles[pathname] ?? "Page";
}

/**
 * Updates document.title and deterministically moves focus to the destination
 * page's primary heading (or #main-content fallback) on route transitions,
 * without firing redundant double route announcements.
 *
 * Designed to run inside `<Suspense>` (via a parent-owned `lastPathRef`) so it
 * executes only after the destination lazy route chunk has committed to the DOM.
 */
export function useRouteAnnounce(
  externalLastPathRef?: MutableRefObject<string | null>
) {
  const location = useLocation();
  const announce = useAnnounce();
  const internalLastPathRef = useRef<string | null>(null);
  const pathRef = externalLastPathRef ?? internalLastPathRef;

  useEffect(() => {
    const title = getRouteTitle(location.pathname);
    document.title = `${title} — isVisible`;

    // Initial page load: record starting route without hijacking focus
    if (pathRef.current === null) {
      pathRef.current = location.pathname;
      return;
    }

    if (pathRef.current === location.pathname) {
      return;
    }

    pathRef.current = location.pathname;

    // Onboarding manages its own step-heading focus
    if (location.pathname === "/onboarding") {
      return;
    }

    const focusDestination = (): HTMLElement | null => {
      const heading = document.querySelector<HTMLElement>("#main-content h1");
      if (heading) {
        if (!heading.hasAttribute("tabindex")) {
          heading.setAttribute("tabindex", "-1");
        }
        heading.focus({ preventScroll: false });
        return heading;
      }
      return null;
    };

    let cancelled = false;
    let rafId = 0;

    const focusedHeading = focusDestination();
    if (focusedHeading) {
      rafId = requestAnimationFrame(() => {
        if (cancelled) return;
        const active = document.activeElement;
        const main = document.getElementById("main-content");
        if (!active || active === document.body || (main && !main.contains(active))) {
          focusDestination();
        }
      });
      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
      };
    }

    let attempts = 0;
    const tryFocus = () => {
      if (cancelled) return;
      if (focusDestination()) {
        return;
      }
      if (attempts++ < 30) {
        rafId = requestAnimationFrame(tryFocus);
        return;
      }
      const main = document.getElementById("main-content");
      if (main) {
        if (!main.hasAttribute("tabindex")) {
          main.setAttribute("tabindex", "-1");
        }
        main.focus({ preventScroll: false });
      }
      announce(`Navigated to ${title}`, "polite");
    };
    rafId = requestAnimationFrame(tryFocus);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [location.pathname, announce, pathRef]);
}
