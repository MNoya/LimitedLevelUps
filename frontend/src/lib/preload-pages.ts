const PAGE_LOADERS: Array<[RegExp, () => Promise<unknown>]> = [
  [/^\/player\//, () => import("../pages/PlayerPage")],
  [/^\/tier-list(\/|$)/, () => import("../pages/TierListPage")],
  [/^\/pods(\/|$)/, () => import("../pages/PodDraftsPage")],
  [/^\/daily-sealed(\/|$)/, () => import("../pages/DailySealedPage")],
  [/^\/wrapped(\/|$)/, () => import("../pages/WrappedPage")],
  [/^\/episodes(\/|$)/, () => import("../pages/EpisodesPage")],
  [/^\/tools(\/|$)/, () => import("../pages/ToolsPage")],
  [/^\/p0p1(\/|$)/, () => import("../pages/P0P1Page")],
  [/^\/community$/, () => import("../pages/CommunityPage")],
];

const INTENT_EVENTS = ["pointerover", "focusin", "touchstart"] as const;

export function startPagePreloadOnIntent(): () => void {
  const requested = new Set<() => Promise<unknown>>();
  const onIntent = (event: Event) => {
    const anchor = (event.target as Element | null)?.closest?.("a[href^='/']");
    if (!anchor) {
      return;
    }
    const pathname = new URL(anchor.getAttribute("href") ?? "", window.location.origin).pathname;
    for (const [pattern, load] of PAGE_LOADERS) {
      if (pattern.test(pathname) && !requested.has(load)) {
        requested.add(load);
        load().catch(() => requested.delete(load));
      }
    }
  };
  for (const name of INTENT_EVENTS) {
    document.addEventListener(name, onIntent, { passive: true });
  }
  return () => {
    for (const name of INTENT_EVENTS) {
      document.removeEventListener(name, onIntent);
    }
  };
}
