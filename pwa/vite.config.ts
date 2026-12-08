/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";
import { webcrypto } from "node:crypto";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";

function normalizeBasePath(raw?: string): string {
  const trimmed = (raw ?? "/").trim();
  if (!trimmed || trimmed === "/") return "/";
  const stripped = trimmed.replace(/^\/+/, "").replace(/\/+$/, "");
  return stripped ? `/${stripped}/` : "/";
}

const basePath = normalizeBasePath(process.env.VITE_BASE_PATH);
const withBase = (relativePath: string): string =>
  `${basePath}${relativePath.replace(/^\/+/, "")}`;

// Read package.json version at config-time — safe because vite.config.ts runs
// in Node, not in the browser.
const pkg = JSON.parse(readFileSync(path.resolve(__dirname, "package.json"), "utf-8"));

function gitShortHash(): string {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf-8" }).trim();
  } catch {
    return "";
  }
}

Object.defineProperty(globalThis, "crypto", {
  value: webcrypto,
  configurable: true,
});

export default defineConfig({
  base: basePath,
  define: {
    __BUILD_VERSION__: JSON.stringify(pkg.version as string),
    __BUILD_TIMESTAMP__: JSON.stringify(new Date().toISOString()),
    __BUILD_COMMIT__: JSON.stringify(gitShortHash()),
  },
  server: {
    proxy: {
      "/api": process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8787",
    },
  },
  plugins: [
    // Vite's dev server injects inline <script> blocks for HMR and React Fast
    // Refresh. They would be blocked by the production CSP (which has no
    // 'unsafe-inline' and no nonce/hash). Strip the meta CSP in dev only —
    // the production build keeps it, and Cloudflare adds frame-ancestors via
    // _headers.
    {
      name: "csp-dev-strip",
      apply: "serve",
      transformIndexHtml(html) {
        return html.replace(
          /\s*<meta http-equiv="Content-Security-Policy"[^>]*>\s*/,
          "\n    ",
        );
      },
    },
    react(),
    VitePWA({
      base: basePath,
      scope: basePath,
      registerType: "prompt",
      includeAssets: ["icons/*.svg", "sounds/*.mp3"],
      manifest: {
        name: "isVisible — Accessibility Platform",
        short_name: "isVisible",
        description:
          "Touch, hear, and navigate the visual world. Built for blind and visually impaired users.",
        theme_color: "#1e1b4b",
        background_color: "#0f0d1a",
        display: "standalone",
        orientation: "portrait",
        scope: basePath,
        start_url: basePath,
        icons: [
          {
            src: withBase("icons/icon.svg"),
            sizes: "any",
            type: "image/svg+xml",
          },
          {
            src: withBase("icons/icon.svg"),
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable",
          },
        ],
        categories: ["accessibility", "education", "productivity"],
        related_applications: [],
        prefer_related_applications: false,
        shortcuts: [
          {
            name: "Accessible Reader",
            short_name: "Reader",
            url: withBase("reader"),
            description: "Read and navigate structured documents",
          },
          {
            name: "Tactile Lab",
            short_name: "Tactile",
            url: withBase("tactile-output"),
            description: "Braille translation and tactile output",
          },
          {
            name: "AI Vision",
            short_name: "Vision",
            url: withBase("ai-vision"),
            description: "Camera-based scene description",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,mp3}"],
        // Keep large WASM/OCR/PDF runtimes out of the install-time precache and
        // cache them on first use instead. Exclude 404.html SPA fallback.
        globIgnores: ["**/liblouis/**", "**/ocr/**", "**/pdf/**", "404.html"],
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\/(?:liblouis|tables)\//.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "liblouis-assets-v1",
              expiration: { maxEntries: 64, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/ocr\//.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "ocr-assets-v1",
              expiration: { maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/pdf\//.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "pdf-assets-v1",
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
    {
      name: "github-pages-spa-404",
      apply: "build",
      closeBundle() {
        if (basePath === "/") return;
        const distDir = path.resolve(__dirname, "dist");
        const indexPath = path.join(distDir, "index.html");
        const fallbackPath = path.join(distDir, "404.html");
        if (existsSync(indexPath)) {
          copyFileSync(indexPath, fallbackPath);
        }
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov"],
      exclude: ["tests/**", "**/*.test.ts", "**/*.stories.tsx"],
    },
  },
});
