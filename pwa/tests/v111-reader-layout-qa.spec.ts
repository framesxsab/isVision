import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(
  page: Page,
  extraState: Record<string, unknown> = {}
) {
  await page.addInitScript((extra) => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({
        state: { onboardingComplete: true, ...extra },
        version: 11,
      })
    );
  }, extraState);
}

async function installMockSpeechSynthesis(page: Page) {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    let timers: number[] = [];
    let speaking = false;
    let pending = false;

    const clearAllTimers = () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers = [];
    };

    class MockUtterance {
      text: string;
      rate = 1;
      pitch = 1;
      volume = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => void) | null = null;
      onend: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisEvent) => void) | null = null;
      onerror: ((this: SpeechSynthesisUtterance, ev: SpeechSynthesisErrorEvent) => void) | null = null;
      constructor(text = "") {
        this.text = text;
      }
    }

    const mockSynth = {
      get speaking() {
        return speaking;
      },
      get pending() {
        return pending;
      },
      paused: false,
      getVoices: () => [],
      addEventListener: () => {},
      removeEventListener: () => {},
      cancel: () => {
        clearAllTimers();
        speaking = false;
        pending = false;
      },
      pause: () => {},
      resume: () => {},
      speak: (utterance: MockUtterance) => {
        speaking = true;
        pending = false;
        spoken.push(utterance.text);
        const startId = window.setTimeout(() => {
          utterance.onstart?.call(
            utterance as unknown as SpeechSynthesisUtterance,
            {} as SpeechSynthesisEvent
          );
        }, 15);
        const endId = window.setTimeout(() => {
          speaking = false;
          utterance.onend?.call(
            utterance as unknown as SpeechSynthesisUtterance,
            {} as SpeechSynthesisEvent
          );
        }, 280);
        timers.push(startId, endId);
      },
    };

    (window as unknown as { __spokenTexts?: string[] }).__spokenTexts = spoken;
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: MockUtterance,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: mockSynth,
      configurable: true,
      writable: true,
    });
  });
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

test.describe("v1.1.1 QA Fix Batch — Reader Playback, Medication Guard & Layout", () => {
  test("technical Markdown import does not trigger medication summary, Reader Play advances & keeps active block above flush bottom bars", async ({
    page,
  }) => {
    await skipOnboarding(page);
    await installMockSpeechSynthesis(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    const longSections = Array.from({ length: 14 }, (_, idx) => {
      const n = idx + 1;
      return `Paragraph ${n}: HyperSABMemory persists schema transactions in SQLite and exports JSON snapshots via the local API commit pipeline.`;
    }).join("\n\n");

    const technicalMd = [
      "# HyperSABMemory_Gemini_Knowledge_Handoff",
      "",
      "- Warning: JSON is the default integrated release backend for local state.",
      "- Warning: SQLite foundation requires explicit schema transactions before commit.",
      "- Do not bypass the API migration check during release builds.",
      "",
      "## Detailed Architecture Notes",
      "",
      longSections,
    ].join("\n");

    await page.locator("#reader-file-input").setInputFiles({
      name: "HyperSABMemory_Gemini_Knowledge_Handoff.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(technicalMd, "utf-8"),
    });

    await expect(
      page.getByRole("heading", { name: "HyperSABMemory_Gemini_Knowledge_Handoff" }).first()
    ).toBeVisible();

    // Must NOT misclassify technical Markdown as Prescription / Medication
    await expect(page.getByTestId("high-stakes-summary-section")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Prescription / Medication");

    // Bottom transport bar sits flush above Main navigation with 0 gap
    const transportBar = page.getByTestId("reader-transport-bar");
    const mainNav = page.getByRole("navigation", { name: "Main navigation" });
    await expect(transportBar).toBeVisible();
    await expect(mainNav).toBeVisible();

    const transportRect = await transportBar.boundingBox();
    const navRect = await mainNav.boundingBox();
    expect(transportRect).not.toBeNull();
    expect(navRect).not.toBeNull();
    expect(Math.abs(transportRect!.y + transportRect!.height - navRect!.y)).toBeLessThanOrEqual(2);

    // Jump near the bottom of the long doc and start playback so active block must scroll clear of stacked bottom bars
    const playPauseBtn = page.getByTestId("reader-play-pause");
    await expect(playPauseBtn).toContainText("Play");
    await playPauseBtn.click();

    await expect(playPauseBtn).toContainText("Pause");

    // Verify playback speaks Section 1 and advances cleanly to Section 2+
    await expect
      .poll(async () => {
        return page.evaluate(
          () => (window as unknown as { __spokenTexts?: string[] }).__spokenTexts?.length ?? 0
        );
      })
      .toBeGreaterThanOrEqual(2);

    const activeBlock = page.locator('[data-reader-active="true"]');
    await expect(activeBlock).toBeVisible();
    const activeRect = await activeBlock.boundingBox();
    const liveTransportRect = await transportBar.boundingBox();
    expect(activeRect).not.toBeNull();
    expect(liveTransportRect).not.toBeNull();
    expect(activeRect!.y + activeRect!.height).toBeLessThanOrEqual(liveTransportRect!.y + 2);

    // Pause cleanly
    await playPauseBtn.click();
    await expect(playPauseBtn).toContainText("Play");

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Reader Play with Screen Reader Mode surfaces explicit override banner instead of stuck Pause", async ({
    page,
  }) => {
    await skipOnboarding(page, { screenReaderMode: true });
    await installMockSpeechSynthesis(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto("/reader");
    await page.waitForLoadState("networkidle");

    await page.locator("#reader-file-input").setInputFiles({
      name: "notes.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("# Notes\n\nFirst readable paragraph.", "utf-8"),
    });

    const playPauseBtn = page.getByTestId("reader-play-pause");
    await playPauseBtn.click();

    // Must NOT stay silently stuck in Pause
    await expect(playPauseBtn).toContainText("Play");
    await expect(page.getByTestId("reader-sr-muted-banner")).toBeVisible();

    const overrideBtn = page.getByTestId("reader-override-sr-play");
    await expect(overrideBtn).toBeVisible();
    await overrideBtn.click();

    await expect(playPauseBtn).toContainText("Pause");
    await expect(page.getByTestId("reader-sr-muted-banner")).toHaveCount(0);

    await expect
      .poll(async () => {
        return page.evaluate(() =>
          ((window as unknown as { __spokenTexts?: string[] }).__spokenTexts ?? []).join(" ")
        );
      })
      .toContain("Heading 1: Notes");
  });

  test("zero mid-word clipping on TabBar primary labels and AI Vision mode buttons at 1280x800 and 640x480", async ({
    page,
  }) => {
    await skipOnboarding(page);

    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 640, height: 480 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/ai-vision");
      await page.waitForLoadState("networkidle");

      const navOverflow = await page.evaluate(() => {
        const items = Array.from(
          document.querySelectorAll<HTMLElement>('[data-primary-nav-item="true"] span:last-child')
        );
        return items.map((el) => ({
          text: el.textContent?.trim() ?? "",
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }));
      });

      expect(navOverflow).toHaveLength(4);
      for (const item of navOverflow) {
        expect(
          item.scrollWidth,
          `Nav label "${item.text}" clipped at ${viewport.width}x${viewport.height}`
        ).toBeLessThanOrEqual(item.clientWidth + 1);
      }

      const modeOverflow = await page.evaluate(() => {
        const labels = Array.from(
          document.querySelectorAll<HTMLElement>('[data-testid="vision-mode-list"] label span:nth-of-type(1)')
        );
        return labels.map((el) => ({
          text: el.textContent?.trim() ?? "",
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }));
      });

      expect(modeOverflow).toHaveLength(5);
      for (const mode of modeOverflow) {
        expect(
          mode.scrollWidth,
          `Vision mode "${mode.text}" clipped at ${viewport.width}x${viewport.height}`
        ).toBeLessThanOrEqual(mode.clientWidth + 1);
      }

      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(axe.violations).toEqual([]);
    }
  });

  test("VoiceFab never overlaps Home action cards at 1280x800 or 640x480", async ({
    page,
  }) => {
    await skipOnboarding(page);

    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 640, height: 480 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await page.waitForLoadState("networkidle");

      const fabBox = await page.getByTestId("voice-fab").boundingBox();
      expect(fabBox).not.toBeNull();
      expect(fabBox!.width).toBeGreaterThanOrEqual(48);
      expect(fabBox!.height).toBeGreaterThanOrEqual(48);

      const cards = page.locator('[data-testid^="home-action-"]');
      const count = await cards.count();
      expect(count).toBe(4);

      for (let i = 0; i < count; i++) {
        const cardBox = await cards.nth(i).boundingBox();
        expect(cardBox).not.toBeNull();
        expect(
          rectsOverlap(fabBox!, cardBox!),
          `VoiceFab overlapped card ${i} at ${viewport.width}x${viewport.height}`
        ).toBe(false);
      }

      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(axe.violations).toEqual([]);
    }
  });
});
