import { useSyncExternalStore } from "react";
import { readJson, writeJson } from "../lib/stored-json";
import type { SetTiers } from "./setTiers";

export const useBrowserSetTiers = () => useSyncExternalStore(browserSetTiers.subscribe, browserSetTiers.get);

class BrowserSetTiers {
  private listeners = new Set<() => void>();
  private current = readStored();

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  };

  get = () => this.current;

  update = (change: (tiers: SetTiers) => SetTiers) => {
    this.current = change(this.current);
    writeJson(STORAGE_KEY, this.current);
    this.listeners.forEach((notify) => notify());
  };

  clear = () => {
    if (this.current.order.length > 0) {
      this.update(() => EMPTY);
    }
  };
}

const STORAGE_KEY = "setTiersBrowserList";
const EMPTY: SetTiers = { scores: {}, order: [] };

const readStored = (): SetTiers => {
  const stored = readJson<Partial<SetTiers>>(STORAGE_KEY, {});
  return stored.scores && Array.isArray(stored.order) ? { scores: stored.scores, order: stored.order, steps: stored.steps } : EMPTY;
};

export const browserSetTiers = new BrowserSetTiers();
