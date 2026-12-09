import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  IconBook,
  IconBraille,
  IconCamera,
  IconSettings,
} from "./Icons";

export interface PrimaryNavItem {
  path: string;
  label: string;
  icon: ReactNode;
}

export interface AdvancedNavItem {
  path: string;
  label: string;
  category: "Assistive" | "Developer & Diagnostics" | "Help";
}

export const PRIMARY_NAV_ITEMS: PrimaryNavItem[] = [
  { path: "/reader", label: "Reader", icon: <IconBook className="w-5 h-5" /> },
  { path: "/ai-vision", label: "AI Vision", icon: <IconCamera className="w-5 h-5" /> },
  { path: "/tactile-output", label: "Tactile Output", icon: <IconBraille className="w-5 h-5" /> },
  { path: "/settings", label: "Settings", icon: <IconSettings className="w-5 h-5" /> },
];

export const ADVANCED_NAV_ITEMS: AdvancedNavItem[] = [
  { path: "/", label: "Home Overview", category: "Assistive" },
  { path: "/touch-explorer", label: "Touch Explorer", category: "Assistive" },
  { path: "/vault", label: "Personal Vault", category: "Assistive" },
  { path: "/voice-nav", label: "Voice Navigation", category: "Assistive" },
  { path: "/tactile-drill", label: "Tactile Drill", category: "Assistive" },
  { path: "/tactile-graphics", label: "Tactile Graphics", category: "Assistive" },
  { path: "/hardware-emulator", label: "Hardware Emulator", category: "Developer & Diagnostics" },
  { path: "/device-diagnostics", label: "Device Diagnostics", category: "Developer & Diagnostics" },
  { path: "/research-playground", label: "Research Playground", category: "Developer & Diagnostics" },
  { path: "/shortcuts", label: "Keyboard Shortcuts", category: "Help" },
  { path: "/troubleshoot", label: "Troubleshoot", category: "Help" },
  { path: "/onboarding?restart=1", label: "Run Setup Again", category: "Help" },
];

export function TabBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const toggleButtonRef = useRef<HTMLButtonElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);

  // Keep --bottom-nav-height synced to the solid bottom dock height
  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;

    const syncHeight = () => {
      const height = Math.ceil(navEl.getBoundingClientRect().height);
      if (height > 0) {
        document.documentElement.style.setProperty("--bottom-nav-height", `${height}px`);
      }
    };
    syncHeight();

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => syncHeight())
        : null;
    observer?.observe(navEl);

    return () => {
      observer?.disconnect();
    };
  }, []);

  // Close the disclosure on route change so screen-reader focus stays clean
  useEffect(() => {
    setAdvancedOpen(false);
  }, [location.pathname, location.search]);

  // Close on Escape and return focus to the disclosure toggle
  useEffect(() => {
    if (!advancedOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setAdvancedOpen(false);
        toggleButtonRef.current?.focus();
      }
    }
    function handlePointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAdvancedOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [advancedOpen]);

  const isAdvancedRouteActive = ADVANCED_NAV_ITEMS.some(
    (item) => item.path.split("?")[0] === location.pathname
  );

  return (
    <nav
      ref={navRef}
      aria-label="Main navigation"
      className="fixed bottom-0 left-0 right-0 z-40 bg-surface-0 border-t border-surface-border"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div
        ref={containerRef}
        className="relative max-w-3xl w-full mx-auto px-2 sm:px-4 py-1.5"
      >
        <div
          className="
            tabbar-pill
            relative
            flex items-center justify-between gap-1
            rounded-2xl
            bg-surface-1
            border border-surface-border
            shadow-[0_6px_20px_-8px_rgba(0,0,0,0.65)]
            px-1.5 py-1.5
          "
        >
          <ul
            aria-label="Primary navigation"
            className="flex flex-1 items-stretch justify-around gap-1 list-none m-0 p-0"
          >
            {PRIMARY_NAV_ITEMS.map((tab) => {
              const isActive = location.pathname === tab.path;
              return (
                <li key={tab.path} className="flex-auto flex">
                  <button
                    type="button"
                    data-primary-nav-item="true"
                    onClick={() => navigate(tab.path)}
                    className={`
                      tabbar-item-btn
                      relative flex-1 flex items-center justify-center gap-1 sm:gap-2
                      min-h-touch min-w-touch px-2 sm:px-3 rounded-xl
                      text-xs sm:text-sm font-medium whitespace-nowrap transition-colors duration-150
                      focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0
                      ${
                        isActive
                          ? "bg-surface-3 text-amber-200 border border-amber-400/50"
                          : "text-stone-200 hover:text-white hover:bg-surface-2 border border-transparent"
                      }
                    `}
                    aria-current={isActive ? "page" : undefined}
                  >
                    <span className={isActive ? "text-amber-300 shrink-0" : "shrink-0"}>
                      {tab.icon}
                    </span>
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          <button
            ref={toggleButtonRef}
            type="button"
            aria-label="Advanced / Developer"
            aria-expanded={advancedOpen}
            aria-controls="advanced-nav-panel"
            onClick={() => setAdvancedOpen((prev) => !prev)}
            className={`
              tabbar-more-btn
              shrink-0 flex items-center justify-center gap-1
              min-h-touch min-w-touch px-2.5 sm:px-3 rounded-xl
              text-xs sm:text-sm font-medium whitespace-nowrap transition-colors duration-150
              border-l border-surface-border/70
              focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0
              ${
                advancedOpen || isAdvancedRouteActive
                  ? "bg-surface-3 text-amber-200 ring-1 ring-amber-400/50"
                  : "text-stone-200 hover:text-white hover:bg-surface-2"
              }
            `}
          >
            <span className="hidden lg:inline whitespace-nowrap">Advanced / Developer</span>
            <span className="lg:hidden whitespace-nowrap">More</span>
            <span aria-hidden="true" className="text-[10px]">
              {advancedOpen ? "▲" : "▼"}
            </span>
          </button>
        </div>

        {advancedOpen && (
          <div
            id="advanced-nav-panel"
            role="region"
            aria-label="Advanced and Developer tools"
            className="absolute bottom-full left-2 right-2 sm:left-4 sm:right-4 mb-2 rounded-2xl bg-surface-1 border border-surface-border shadow-[0_10px_30px_-10px_rgba(0,0,0,0.75)] p-3 max-h-[60vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between px-2 pb-2 mb-2 border-b border-surface-border">
              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-300">
                Advanced / Developer
              </span>
              <button
                type="button"
                onClick={() => {
                  setAdvancedOpen(false);
                  toggleButtonRef.current?.focus();
                }}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 py-2 text-xs font-medium text-stone-300 hover:text-stone-50 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-1"
              >
                Close
              </button>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {ADVANCED_NAV_ITEMS.map((item) => {
                const basePath = item.path.split("?")[0];
                const isActive = location.pathname === basePath;
                return (
                  <li key={item.path}>
                    <button
                      type="button"
                      onClick={() => {
                        setAdvancedOpen(false);
                        navigate(item.path);
                      }}
                      aria-current={isActive ? "page" : undefined}
                      className={`w-full flex items-center justify-between gap-2 min-h-touch px-3 py-2 rounded-xl text-left text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 ${
                        isActive
                          ? "bg-primary-500/20 text-primary-200 ring-1 ring-primary-400/40"
                          : "text-stone-200 hover:text-stone-50 hover:bg-white/10"
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="text-[11px] text-stone-400">{item.category}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </nav>
  );
}
