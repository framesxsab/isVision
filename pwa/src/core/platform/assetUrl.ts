/**
 * Subpath-safe URL resolution for public/ static assets and React Router basename.
 *
 * Defaults to "/" (preserving Tauri custom-protocol, local Vite preview, and
 * Playwright behavior) and normalizes subpath deployments such as "/isVision/"
 * without producing double slashes.
 */

export function normalizeBaseUrl(baseUrl?: string): string {
  const raw = (baseUrl ?? import.meta.env.BASE_URL ?? "/").trim();
  if (!raw || raw === "/") {
    return "/";
  }
  const stripped = raw.replace(/^\/+/, "").replace(/\/+$/, "");
  return stripped ? `/${stripped}/` : "/";
}

export function resolvePublicAssetUrl(relativePath: string, baseUrl?: string): string {
  const base = normalizeBaseUrl(baseUrl);
  const cleanedPath = relativePath.replace(/^\/+/, "");
  return cleanedPath ? `${base}${cleanedPath}` : base;
}

export function getRouterBasename(baseUrl?: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  return normalized === "/" ? "/" : normalized.slice(0, -1);
}
