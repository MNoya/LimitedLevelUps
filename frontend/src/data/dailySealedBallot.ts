import {
  BASIC_SLOT,
  COLORS,
  EMPTY_BASICS,
  type Basics,
  type DailySealedBuild,
  type DailySealedPool,
} from "./dailySealed";
import { copiesRun, copyRanks } from "./dailySealedBreakdown";

export interface PairBallot {
  pair: string;
  builds: DailySealedBuild[];
  playedCounts: Map<number, number>;
}

export const pairBallot = (pool: DailySealedPool, pair: string, builds: DailySealedBuild[]): PairBallot => {
  const slotsBy = builds.map((build) => deckSlots(pool, build));
  const playedCounts = slotCounts(slotsBy);
  const ownCount = (slots: Set<number>) => [...slots].filter((slot) => playedCounts.get(slot) !== builds.length).length;
  const order = builds.map((build, position) => ({ build, own: ownCount(slotsBy[position]) }));
  order.sort((a, b) => a.own - b.own);
  return { pair, builds: order.map((entry) => entry.build), playedCounts };
};

export const playedIndexes = (pool: DailySealedPool, build: DailySealedBuild): Set<number> => {
  const ranks = copyRanks(pool);
  const copies = copiesRun(pool, build.main);
  const indexes = new Set<number>();
  for (const [index, card] of pool.cards.entries()) {
    if ((copies.get(card.name) ?? 0) >= ranks[index]) {
      indexes.add(index);
    }
  }
  return indexes;
};

export const deckSlots = (pool: DailySealedPool, build: DailySealedBuild): Set<number> => {
  const slots = playedIndexes(pool, build);
  for (const [colorIndex, color] of COLORS.entries()) {
    for (let copy = 0; copy < (build.basics[color] ?? 0); copy++) {
      slots.add(-1 - colorIndex * BASIC_SLOT - copy);
    }
  }
  return slots;
};

export const slotCounts = (slotsBy: Set<number>[]) => {
  const counts = new Map<number, number>();
  for (const slots of slotsBy) {
    for (const slot of slots) {
      counts.set(slot, (counts.get(slot) ?? 0) + 1);
    }
  }
  return counts;
};

export const basicsInEvery = (builds: DailySealedBuild[]): Basics => {
  const shared = { ...EMPTY_BASICS };
  for (const color of COLORS) {
    shared[color] = Math.min(...builds.map((build) => build.basics[color] ?? 0));
  }
  return shared;
};

export const basicsBeyond = (basics: Basics, shared: Basics): Basics => {
  const extra = { ...EMPTY_BASICS };
  for (const color of COLORS) {
    extra[color] = (basics[color] ?? 0) - shared[color];
  }
  return extra;
};
