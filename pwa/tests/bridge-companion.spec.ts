import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      "isvisible-settings",
      JSON.stringify({ state: { onboardingComplete: true }, version: 0 })
    );
  });
}

test.describe("Local OS Companion Bridge UI & Accessibility", () => {
  test.beforeEach(async ({ page }) => {
    await skipOnboarding(page);
  });

  test("renders companion bridge panel in initial disconnected state with a11y compliance", async ({ page }) => {
    await page.goto("/tactile-output");
    await page.waitForLoadState("networkidle");

    const bridgeSection = page.getByTestId("local-companion-bridge");
    await expect(bridgeSection).toBeVisible();

    const heading = page.getByRole("heading", { name: "Local OS Bridge (BRLTTY / Companion)" });
    await expect(heading).toBeVisible();

    const badge = page.getByTestId("bridge-status-badge");
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText("Not Connected");

    const desc = page.getByTestId("bridge-status-desc");
    await expect(desc).toBeVisible();
    await expect(desc).toHaveText("Local OS companion is disabled.");

    const connectBtn = page.getByTestId("connect-companion-btn");
    await expect(connectBtn).toBeVisible();
    await expect(connectBtn).toBeEnabled();

    // Axe a11y validation on the bridge section
    const a11yResults = await new AxeBuilder({ page })
      .include('[data-testid="local-companion-bridge"]')
      .analyze();
    expect(a11yResults.violations).toEqual([]);
  });

  test("supports pairing flow and transitions to ready state when authenticated", async ({ page }) => {
    // Inject a mock WebSocket server implementation into the browser context
    await page.addInitScript(() => {
      class MockBridgeWebSocket extends EventTarget {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSING = 2;
        static CLOSED = 3;

        url: string;
        readyState = MockBridgeWebSocket.CONNECTING;
        onopen: ((e: any) => void) | null = null;
        onclose: ((e: any) => void) | null = null;
        onmessage: ((e: any) => void) | null = null;
        onerror: ((e: any) => void) | null = null;

        constructor(url: string) {
          super();
          this.url = url;
          setTimeout(() => {
            this.readyState = MockBridgeWebSocket.OPEN;
            if (this.onopen) this.onopen({} as any);
          }, 50);
        }

        send(data: string) {
          const msg = JSON.parse(data);
          if (msg.type === "hello") {
            setTimeout(() => {
              if (this.onmessage) {
                this.onmessage({
                  data: JSON.stringify({
                    protocol: "isvision-bridge",
                    version: "1.0",
                    type: "hello_ack",
                    sessionId: "sess_pw_test",
                    authRequired: true,
                    capabilities: {
                      braille: true,
                      tactileFrames: true,
                      brltty: true,
                      serial: false,
                      mock: false,
                      cellCount: 40,
                      dotCount: 8,
                      deviceName: "BRLTTY Focus 40",
                      supportsText: true,
                      supportsFrames: true,
                    },
                  }),
                });
              }
            }, 50);
          } else if (msg.type === "authenticate") {
            setTimeout(() => {
              if (this.onmessage) {
                this.onmessage({
                  data: JSON.stringify({
                    protocol: "isvision-bridge",
                    version: "1.0",
                    type: "auth_ack",
                    status: "authenticated",
                    capabilities: {
                      braille: true,
                      tactileFrames: true,
                      brltty: true,
                      serial: false,
                      mock: false,
                      cellCount: 40,
                      dotCount: 8,
                      deviceName: "BRLTTY Focus 40",
                      supportsText: true,
                      supportsFrames: true,
                    },
                  }),
                });
              }
            }, 50);
          }
        }

        close() {
          this.readyState = MockBridgeWebSocket.CLOSED;
          if (this.onclose) this.onclose({ code: 1000, reason: "Normal closure" } as any);
        }
      }

      // Replace window.WebSocket with our mock
      (window as any).WebSocket = MockBridgeWebSocket;
    });

    await page.goto("/tactile-output");
    await page.waitForLoadState("networkidle");

    // Click connect
    await page.getByTestId("connect-companion-btn").click();

    // Should transition to pairing panel
    const pairingPanel = page.getByTestId("bridge-pairing-panel");
    await expect(pairingPanel).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("bridge-status-badge")).toHaveText("Pairing Required");

    // Fill pairing token
    const tokenInput = page.getByTestId("bridge-token-input");
    await tokenInput.fill("test-auth-token-1234");

    // Confirm pairing
    const confirmBtn = page.getByTestId("confirm-pairing-btn");
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();

    // Should transition to ready state
    const deviceInfo = page.getByTestId("bridge-device-info");
    await expect(deviceInfo).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("bridge-status-badge")).toHaveText("Connected — BRLTTY");

    // Verify verified device specs displayed
    await expect(page.getByText("BRLTTY Focus 40")).toBeVisible();
    await expect(page.getByText("40 cells")).toBeVisible();
    await expect(page.getByText("8 dots")).toBeVisible();

    // Test send to display and clear buttons
    const sendBtn = page.getByTestId("send-to-companion-btn");
    await expect(sendBtn).toBeVisible();
    await sendBtn.click();

    const clearBtn = page.getByTestId("clear-companion-display-btn");
    await expect(clearBtn).toBeVisible();
    await clearBtn.click();

    // Disconnect
    const disconnectBtn = page.getByTestId("disconnect-companion-btn");
    await disconnectBtn.click();
    await expect(page.getByTestId("bridge-status-badge")).toHaveText("Disconnected");

    // Final axe check on ready / disconnected panel
    const a11yResults = await new AxeBuilder({ page })
      .include('[data-testid="local-companion-bridge"]')
      .analyze();
    expect(a11yResults.violations).toEqual([]);
  });
});
