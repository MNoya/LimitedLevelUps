import {
  basicColorOf,
  COLORS,
  isBasicIndex,
  isLand,
  mainColors,
  type Color,
  type DailySealedBuild,
  type DailySealedPool,
  type PoolCard,
} from "./dailySealed";
import { deckSlots, pairBallot, playedIndexes, slotCounts, type PairBallot } from "./dailySealedBallot";

export const PILE_CARD_LIMIT = 7;

export const groupBuilds = (pool: DailySealedPool, builds: DailySealedBuild[]): PairBallot[] => {
  const ballots = byColors(builds)
    .flatMap((sameColors) => cappedGroups(pool, sameColors, PILE_CARD_LIMIT))
    .map((group) => pairBallot(pool, groupColors(group), group));
  return ballots.sort((a, b) => b.builds.length - a.builds.length);
};

export interface Signature {
  plays: number[];
  skips: number[];
  headliners: number[];
}

export const signatureCards = (
  pool: DailySealedPool,
  group: DailySealedBuild[],
  siblings: DailySealedBuild[],
  splash: Color[] = [],
  limit = SIGNATURE_CARDS,
): Signature => {
  const inGroup = playedShares(pool, group);
  const inSiblings = playedShares(pool, siblings);
  const plays: { index: number; score: number }[] = [];
  const skips: { index: number; score: number }[] = [];
  const headliners: { index: number; score: number }[] = [];
  const fills: { index: number; score: number }[] = [];
  const groupColors = new Set(group.flatMap((build) => build.colors.toUpperCase().split("")));
  const inGroupColors = (index: number) =>
    [...pool.cards[index].identity].every((color) => groupColors.has(color.toUpperCase()));
  for (const index of new Set([...inGroup.keys(), ...inSiblings.keys()])) {
    if (isLand(pool.cards[index])) {
      continue;
    }
    const splashBonus = splash.some((color) => pool.cards[index].identity.includes(color)) ? SPLASH_BONUS : 0;
    const groupShare = inGroup.get(index) ?? 0;
    const score = groupShare - (inSiblings.get(index) ?? 0);
    if (groupShare >= EVERY_BUILD && score >= SIGNATURE_FILL_SCORE) {
      plays.push({ index, score: score + splashBonus });
    } else if (groupShare >= EVERY_BUILD) {
      fills.push({ index, score: rarityFirst(pool.cards[index], score + splashBonus) });
    } else if (groupShare === 0 && score <= -SIGNATURE_SKIP_SCORE && inGroupColors(index)) {
      skips.push({ index, score: -score });
    }
    if (groupShare >= EVERY_BUILD) {
      headliners.push({ index, score: RARITY_RANK[pool.cards[index].rarity] ?? 0 });
    }
  }
  const strongest = (scored: { index: number; score: number }[]) => {
    const ranked = scored.sort(
      (a, b) =>
        b.score - a.score ||
        (RARITY_RANK[pool.cards[b.index].rarity] ?? 0) - (RARITY_RANK[pool.cards[a.index].rarity] ?? 0) ||
        pool.cards[b.index].cmc - pool.cards[a.index].cmc,
    );
    const names = new Set<string>();
    const picked: number[] = [];
    for (const candidate of ranked) {
      if (picked.length === limit) {
        break;
      }
      const name = pool.cards[candidate.index].name;
      if (!names.has(name)) {
        names.add(name);
        picked.push(candidate.index);
      }
    }
    return picked;
  };
  const strongPlays = strongest(plays);
  const playedNames = new Set(strongPlays.map((index) => pool.cards[index].name));
  const extraFills = strongest(fills.filter((fill) => !playedNames.has(pool.cards[fill.index].name)));
  const shownPlays = strongPlays.length > 0 ? [...strongPlays, ...extraFills].slice(0, limit) : [];
  const shownSkips = shownPlays.length > 0 ? [] : strongest(skips);
  const fallback = shownPlays.length === 0 && shownSkips.length === 0;
  return { plays: shownPlays, skips: shownSkips, headliners: fallback ? strongest(headliners) : [] };
};

export const railCrops = (
  pool: DailySealedPool,
  group: DailySealedBuild[],
  siblings: DailySealedBuild[],
  splash: Color[],
): { indexes: number[]; skipping: boolean } => {
  const signature = signatureCards(pool, group, siblings, splash);
  if (signature.plays.length > 0) {
    return { indexes: signature.plays, skipping: false };
  }
  if (signature.skips.length > 0) {
    return { indexes: signature.skips, skipping: true };
  }
  return { indexes: signature.headliners, skipping: false };
};

const rarityFirst = (card: PoolCard, score: number) => (RARITY_RANK[card.rarity] ?? 0) * RARITY_WEIGHT + score;

const playedShares = (pool: DailySealedPool, builds: DailySealedBuild[]) => {
  const shares = new Map<number, number>();
  for (const build of builds) {
    for (const index of playedIndexes(pool, build)) {
      shares.set(index, (shares.get(index) ?? 0) + 1 / builds.length);
    }
  }
  return shares;
};

const SIGNATURE_CARDS = 3;
const RARITY_RANK: Record<string, number> = { mythic: 4, rare: 3, uncommon: 2, common: 1 };
const SIGNATURE_FILL_SCORE = 0.25;
const SIGNATURE_SKIP_SCORE = 0.5;
const SPLASH_BONUS = 0.1;
const RARITY_WEIGHT = 10;
const EVERY_BUILD = 0.999;

export const splashColors = (colors: string): Color[] => COLORS.filter((color) => colors.includes(color.toLowerCase()));

const byColors = (builds: DailySealedBuild[]): DailySealedBuild[][] => {
  const groups = new Map<string, DailySealedBuild[]>();
  for (const build of builds) {
    const splash = build.colors
      .split("")
      .filter((letter) => letter !== letter.toUpperCase())
      .sort()
      .join("");
    const key = `${mainColors(build.colors)}${splash}`;
    groups.set(key, [...(groups.get(key) ?? []), build]);
  }
  return [...groups.values()];
};

const cappedGroups = (pool: DailySealedPool, builds: DailySealedBuild[], limit: number): DailySealedBuild[][] =>
  pick(builds, agglomerate(pool, builds, limit)).flatMap((group) =>
    group.length > MAX_GROUP_BUILDS && limit > MIN_PILE_CARD_LIMIT ? cappedGroups(pool, group, limit - 1) : [group],
  );

const MAX_GROUP_BUILDS = 5;
const MIN_PILE_CARD_LIMIT = 2;

const agglomerate = (pool: DailySealedPool, builds: DailySealedBuild[], limit: number): number[][] => {
  const slotsBy = builds.map((build) => deckSlots(pool, build));
  const groups = range(builds.length).map((position) => [position]);
  for (;;) {
    let best: { worst: number; size: number; left: number; right: number } | null = null;
    for (let left = 0; left < groups.length; left++) {
      for (let right = left + 1; right < groups.length; right++) {
        const merged = [...groups[left], ...groups[right]];
        const worst = farthestFromShared(merged.map((position) => slotsBy[position]));
        const better = !best || worst < best.worst || (worst === best.worst && merged.length > best.size);
        if (worst <= limit && better) {
          best = { worst, size: merged.length, left, right };
        }
      }
    }
    if (!best) {
      return groups;
    }
    groups[best.left] = [...groups[best.left], ...groups[best.right]];
    groups.splice(best.right, 1);
  }
};

const farthestFromShared = (slotsBy: Set<number>[]) => {
  const counts = slotCounts(slotsBy);
  const shared = new Set([...counts.keys()].filter((slot) => counts.get(slot) === slotsBy.length));
  const sharedBasicColors = new Set([...shared].filter(isBasicIndex).map(basicColorOf));
  const counted = (slot: number) =>
    isBasicIndex(slot) ? !sharedBasicColors.has(basicColorOf(slot)) : !shared.has(slot);
  let farthest = 0;
  for (const slots of slotsBy) {
    let added = 0;
    for (const slot of slots) {
      added += counted(slot) ? 1 : 0;
    }
    farthest = Math.max(farthest, added);
  }
  return farthest;
};

const groupColors = (builds: DailySealedBuild[]) => {
  const main = mainColors([...new Set(builds.flatMap((build) => mainColors(build.colors).split("")))].join(""));
  const sharedSplash = COLORS.filter(
    (color) => !main.includes(color) && builds.every((build) => build.colors.includes(color.toLowerCase())),
  );
  return `${main}${sharedSplash.join("").toLowerCase()}`;
};

const pick = (builds: DailySealedBuild[], groups: number[][]) =>
  groups.map((group) => group.map((position) => builds[position]));

const range = (length: number) => Array.from({ length }, (_, position) => position);
