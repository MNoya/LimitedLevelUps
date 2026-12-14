import type { ReactNode } from "react";
import type { PageTitle } from "../data/pageTitles";

type PageLoader = () => Promise<unknown>;

export interface RegisteredPage {
  path: RegExp;
  load: PageLoader;
  title?: PageTitle;
  phoneHeader?: (pathname: string) => ReactNode;
  siteHeaderOnlyOnPortraitPhone?: boolean;
}

const PAGES: RegisteredPage[] = [];

export function registerPage(page: RegisteredPage): void {
  PAGES.push(page);
}

export function registeredTitleFor(pathname: string): PageTitle | undefined {
  for (const page of PAGES) {
    if (page.title && page.path.test(pathname)) {
      return page.title;
    }
  }
  return undefined;
}

export function registeredPhoneHeaderFor(pathname: string): ReactNode {
  for (const page of PAGES) {
    if (page.phoneHeader && page.path.test(pathname)) {
      return page.phoneHeader(pathname);
    }
  }
  return null;
}

export function registeredSiteHeaderOnlyOnPortraitPhone(pathname: string): boolean {
  for (const page of PAGES) {
    if (page.path.test(pathname)) {
      return !!page.siteHeaderOnlyOnPortraitPhone;
    }
  }
  return false;
}

const INTENT_EVENTS = ["pointerover", "focusin", "touchstart"] as const;

export function startPagePreloadOnIntent(): () => void {
  const requested = new Set<PageLoader>();
  const onIntent = (event: Event) => {
    const anchor = (event.target as Element | null)?.closest?.("a[href^='/']");
    if (!anchor) {
      return;
    }
    const pathname = new URL(anchor.getAttribute("href") ?? "", window.location.origin).pathname;
    for (const { path, load } of PAGES) {
      if (path.test(pathname) && !requested.has(load)) {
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
