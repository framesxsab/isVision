export function getNextRovingIndex(
  key: string,
  currentIndex: number,
  count: number
): number | null {
  if (count <= 0) return null;
  const safeIndex = ((currentIndex % count) + count) % count;

  switch (key) {
    case "ArrowRight":
      return (safeIndex + 1) % count;
    case "ArrowLeft":
      return (safeIndex - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export function resolveOnboardingFastPath(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/reader";
  }
  const pathOnly = rawNext.split("?")[0]?.split("#")[0] ?? "";
  if (pathOnly === "/" || pathOnly === "/onboarding") {
    return "/reader";
  }
  return rawNext;
}
