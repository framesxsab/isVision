import { useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { useSettingsStore } from "@/core/store/settingsStore";
import { useInstallPrompt } from "@/core/hooks/useInstallPrompt";
import { Button } from "@/components/Button";
import {
  IconBook,
  IconBraille,
  IconCamera,
  IconClipboard,
  IconGrid,
  IconMicrophone,
  IconSettings,
  IconTarget,
  IconTouch,
} from "@/components/Icons";

interface ActionItem {
  id: string;
  title: string;
  description: string;
  icon: ReactNode;
  path: string;
}

const DAILY_ACTIONS: ActionItem[] = [
  {
    id: "ai-vision",
    title: "Scan with AI Vision",
    description: "Point your camera or upload a photo to hear labels, text, and scenes.",
    icon: <IconCamera className="w-6 h-6" />,
    path: "/ai-vision",
  },
  {
    id: "reader",
    title: "Read a Document",
    description: "Paste a URL or import PDF, Word, EPUB, and notes for clean read-aloud.",
    icon: <IconBook className="w-6 h-6" />,
    path: "/reader",
  },
  {
    id: "vault",
    title: "Personal Vault",
    description: "Keep saved item tags, medication notes, contacts, and daily check-ins on-device.",
    icon: <IconClipboard className="w-6 h-6" />,
    path: "/vault",
  },
  {
    id: "voice-nav",
    title: "Voice Assistant",
    description: "Control isVisible hands-free, or press F6 anywhere to speak a command.",
    icon: <IconMicrophone className="w-6 h-6" />,
    path: "/voice-nav",
  },
];

const BRAILLE_TOOLS: ActionItem[] = [
  {
    id: "touch-explorer",
    title: "Touch Explorer",
    description: "Explore layouts and screens by touch and haptics.",
    icon: <IconTouch className="w-5 h-5" />,
    path: "/touch-explorer",
  },
  {
    id: "tactile-output",
    title: "Tactile Output",
    description: "Convert text to braille for refreshable displays.",
    icon: <IconBraille className="w-5 h-5" />,
    path: "/tactile-output",
  },
  {
    id: "tactile-drill",
    title: "Tactile Drill",
    description: "Practice braille recognition and track accuracy.",
    icon: <IconTarget className="w-5 h-5" />,
    path: "/tactile-drill",
  },
  {
    id: "tactile-graphics",
    title: "Tactile Graphics",
    description: "Turn charts or diagrams into tactile pin matrices.",
    icon: <IconGrid className="w-5 h-5" />,
    path: "/tactile-graphics",
  },
];

export default function HomePage() {
  const navigate = useNavigate();
  const lastSession = useSettingsStore((s) => s.lastSession);
  const setLastSession = useSettingsStore((s) => s.setLastSession);
  const { canInstall, install } = useInstallPrompt();

  return (
    <div className="min-h-screen max-w-3xl mx-auto pl-4 pr-[4.75rem] sm:pl-6 lg:px-6 pt-8 sm:pt-10 pb-nav-action space-y-8">
      {/* Header */}
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">
            Daily accessibility assistant
          </p>
          <h1
            tabIndex={-1}
            className="mt-1 text-3xl sm:text-4xl font-bold text-stone-50 tracking-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:rounded"
          >
            isVisible
          </h1>
          <p className="mt-2 text-base text-stone-300 leading-relaxed">
            Scan what is in front of you, read documents aloud, or check your personal notes.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate("/settings")}
          aria-label="Open settings"
          className="shrink-0 inline-flex items-center justify-center min-h-touch min-w-touch rounded-xl bg-surface-1 border border-surface-border text-stone-200 hover:bg-surface-2 hover:text-white transition-colors focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
        >
          <IconSettings className="w-5 h-5" />
        </button>
      </header>

      {/* Resume reading card */}
      {lastSession?.route === "/reader" &&
        typeof lastSession.payload.url === "string" &&
        Number(lastSession.payload.total) > 0 && (
          <ResumeCard
            title={String(lastSession.payload.title ?? "Article")}
            url={String(lastSession.payload.url)}
            chunkIndex={Number(lastSession.payload.chunkIndex) || 0}
            total={Number(lastSession.payload.total)}
            onResume={() =>
              navigate("/reader", {
                state: {
                  resume: {
                    url: String(lastSession.payload.url),
                    chunkIndex: Number(lastSession.payload.chunkIndex) || 0,
                  },
                },
              })
            }
            onDismiss={() => setLastSession(null)}
          />
        )}

      {/* Primary Daily Actions */}
      <section aria-labelledby="daily-tools-heading">
        <h2
          id="daily-tools-heading"
          className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-300 mb-3"
        >
          Daily tools
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {DAILY_ACTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`home-action-${item.id}`}
              onClick={() => navigate(item.path)}
              aria-label={`${item.title}. ${item.description}`}
              className="group min-h-[124px] w-full text-left rounded-2xl bg-surface-1 border border-surface-border hover:border-amber-400/50 hover:bg-surface-2 p-5 transition-colors focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
            >
              <div
                aria-hidden="true"
                className="w-11 h-11 rounded-xl bg-surface-2 border border-surface-border text-amber-300 flex items-center justify-center mb-3"
              >
                {item.icon}
              </div>
              <h3 className="text-lg font-semibold text-stone-50 tracking-tight">
                {item.title}
              </h3>
              <p className="text-sm text-stone-300 leading-relaxed mt-1">
                {item.description}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Quiet Secondary Section: Braille & Tactile Tools */}
      <section aria-labelledby="braille-tools-heading">
        <h2
          id="braille-tools-heading"
          className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-300 mb-3"
        >
          Braille &amp; tactile tools
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {BRAILLE_TOOLS.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => navigate(tool.path)}
              aria-label={`${tool.title}. ${tool.description}`}
              className="w-full rounded-xl bg-surface-1 border border-surface-border hover:bg-surface-2 hover:border-stone-500 p-4 text-left flex items-start gap-3 min-h-touch transition-colors focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
            >
              <span
                aria-hidden="true"
                className="shrink-0 mt-0.5 text-amber-300"
              >
                {tool.icon}
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-stone-100 tracking-tight">
                  {tool.title}
                </h3>
                <p className="text-xs text-stone-300 mt-0.5 leading-relaxed">
                  {tool.description}
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Install prompt */}
      {canInstall && (
        <section
          aria-label="Install app"
          className="rounded-2xl border border-surface-border bg-surface-1 p-5"
        >
          <p className="text-xs uppercase tracking-[0.16em] font-semibold text-amber-300 mb-1">
            Install
          </p>
          <h2 className="text-xl font-bold text-stone-50 mb-1">
            Add isVisible to your device
          </h2>
          <p className="text-sm text-stone-300 mb-4">
            Works offline. Opens like a native app. No store needed.
          </p>
          <Button onClick={install} size="lg">
            Install isVisible
          </Button>
        </section>
      )}
    </div>
  );
}

function ResumeCard({
  title,
  url,
  chunkIndex,
  total,
  onResume,
  onDismiss,
}: {
  title: string;
  url: string;
  chunkIndex: number;
  total: number;
  onResume: () => void;
  onDismiss: () => void;
}) {
  const position = `Paragraph ${chunkIndex + 1} of ${total}`;
  let domain = url;
  try {
    domain = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // keep original string
  }

  return (
    <section
      aria-label={`Resume reading ${title}, ${position}`}
      className="p-5 rounded-2xl border border-amber-400/40 bg-surface-1"
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-[0.16em] font-semibold text-amber-300 mb-1">
            Pick up where you left off
          </p>
          <h2 className="text-lg font-semibold text-stone-50 truncate">{title}</h2>
          <p className="text-xs text-stone-300 mt-0.5 truncate">
            {domain} · {position}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss resume card"
          className="shrink-0 inline-flex items-center justify-center min-h-touch min-w-touch rounded-xl text-stone-300 hover:text-stone-50 hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-primary-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 transition-colors"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
      <Button onClick={onResume} className="w-full sm:w-auto">
        Resume reading
      </Button>
    </section>
  );
}
