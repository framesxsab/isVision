export function SkipLinks() {
  return (
    <nav aria-label="Skip links" className="sr-only focus-within:not-sr-only">
      <a
        href="#main-content"
        onClick={(e) => {
          const main = document.getElementById("main-content");
          if (main) {
            e.preventDefault();
            main.focus();
            main.scrollIntoView({ block: "start" });
          }
        }}
        className="skip-link fixed top-2 left-2 z-[60] inline-flex items-center min-h-[44px] bg-primary-700 text-white px-4 py-2.5 rounded-lg text-base font-semibold shadow-lg focus:not-sr-only focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
      >
        Skip to main content
      </a>
    </nav>
  );
}
