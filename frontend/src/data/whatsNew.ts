import { useEffect, useSyncExternalStore } from "react";
import WHATS_NEW_SOURCE from "./whats-new.md?raw";

export interface WhatsNewItem {
  emoji: string;
  text: string;
  detail?: string;
  image?: WhatsNewImage;
}

export interface WhatsNewImage {
  src: string;
  alt: string;
}

export interface WhatsNewEntry {
  label: string;
  date: string;
  items: WhatsNewItem[];
}

export const INLINE_TOKEN = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
const IMAGE_LINE = /^!\[([^\]]*)\]\(([^)]+)\)$/;
const SEEN_KEY = "llu.whatsNew.seen";
const FRESH_DAYS = 30;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const listeners = new Set<() => void>();

export const WHATS_NEW_ENTRIES: WhatsNewEntry[] = parseWhatsNew(WHATS_NEW_SOURCE);
export const LATEST_FEATURE: WhatsNewItem | null = WHATS_NEW_ENTRIES[0]?.items[0] ?? null;
export const LATEST_FEATURE_HREF: string | null = LATEST_FEATURE ? firstLinkHref(LATEST_FEATURE) : null;

export function parseWhatsNew(source: string): WhatsNewEntry[] {
  const entries: WhatsNewEntry[] = [];
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith("## ")) {
      const label = line.slice(3).trim();
      entries.push({ label, date: isoDateOf(label), items: [] });
      continue;
    }
    const current = entries.at(-1);
    if (!current) {
      continue;
    }
    const lastItem = current.items.at(-1);
    if (lastItem && /^\s/.test(rawLine)) {
      const image = IMAGE_LINE.exec(line);
      if (image) {
        lastItem.image = { alt: image[1], src: image[2] };
      } else {
        lastItem.detail = line;
      }
      continue;
    }
    const space = line.indexOf(" ");
    if (space === -1) {
      current.items.push({ emoji: "", text: line });
    } else {
      current.items.push({ emoji: line.slice(0, space), text: line.slice(space + 1).trim() });
    }
  }
  entries.sort((a, b) => b.date.localeCompare(a.date));
  return entries;
}

export function firstLinkHref(item: WhatsNewItem): string | null {
  for (const line of [item.text, item.detail ?? ""]) {
    for (const match of line.matchAll(INLINE_TOKEN)) {
      if (match[3]) {
        return match[3];
      }
    }
  }
  return null;
}

export function plainText(text: string): string {
  return text.replace(INLINE_TOKEN, (_whole, code, label) => code ?? label);
}

export function isUnseen(latestDate: string | undefined, seenDate: string | null, today: Date): boolean {
  if (!latestDate || (seenDate !== null && seenDate >= latestDate)) {
    return false;
  }
  const ageDays = (today.getTime() - Date.parse(`${latestDate}T00:00:00Z`)) / 86_400_000;
  return ageDays <= FRESH_DAYS;
}

export function useWhatsNewUnseen(): boolean {
  const seen = useSyncExternalStore(subscribe, readSeenDate, () => null);
  return isUnseen(WHATS_NEW_ENTRIES[0]?.date, seen, new Date());
}

export function useMarkSeenOnLatestFeature(pathname: string): void {
  const unseen = useWhatsNewUnseen();
  const onLatestFeature =
    LATEST_FEATURE_HREF !== null &&
    (pathname === LATEST_FEATURE_HREF || pathname.startsWith(`${LATEST_FEATURE_HREF}/`));

  useEffect(() => {
    if (unseen && onLatestFeature) {
      markWhatsNewSeen();
    }
  }, [unseen, onLatestFeature]);
}

export function readSeenDate(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function markWhatsNewSeen(): void {
  const latest = WHATS_NEW_ENTRIES[0]?.date;
  if (!latest) {
    return;
  }
  try {
    localStorage.setItem(SEEN_KEY, latest);
  } catch {
    return;
  }
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isoDateOf(label: string): string {
  const match = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(label);
  const month = match ? MONTHS.indexOf(match[1]) + 1 : 0;
  if (!match || month === 0) {
    throw new Error(`What's New heading must read like "Dec 6, 2026": ${label}`);
  }
  return `${match[3]}-${String(month).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}
