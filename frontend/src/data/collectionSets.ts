import type { CollectionColor, CollectionRarity, CollectionSet, CollectionTally } from "./trackerApi";

export const COLLECTION_COLORS: CollectionColor[] = ["W", "U", "B", "R", "G", "M", "C"];
export const COLLECTION_RARITIES: CollectionRarity[] = ["common", "uncommon", "rare", "mythic"];

const OTHER_DRAFT_SETS = ["XLN", "RIX", "M19", "GRN", "RNA", "M20", "M21", "AKR", "KLR"];

export const PLAYSET = 4;

export type CountMode = "playsets" | "singles";

export interface Completion {
  owned: number;
  total: number;
  percent: number;
}

export function draftSetsOnly(sets: CollectionSet[], leaderboardCodes: string[]): CollectionSet[] {
  const draftCodes = new Set([...OTHER_DRAFT_SETS, ...leaderboardCodes]);
  return sets.filter((set) => draftCodes.has(set.code));
}

export function completion(tallies: Array<CollectionTally | undefined>, mode: CountMode): Completion {
  let owned = 0;
  let total = 0;
  for (const tally of tallies) {
    if (!tally) {
      continue;
    }
    owned += mode === "playsets" ? tally.copies : tally.held;
    total += mode === "playsets" ? tally.cards * PLAYSET : tally.cards;
  }
  return { owned, total, percent: total === 0 ? 0 : Math.floor((owned / total) * 1000) / 10 };
}

export function setCompletion(set: CollectionSet, mode: CountMode): Completion {
  return completion(Object.values(set.rarities), mode);
}
