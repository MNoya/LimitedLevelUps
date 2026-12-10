import { describe, expect, it } from "vitest";

import { EMPTY_BASICS, type DailySealedBuild, type DailySealedPool, type PoolCard } from "./dailySealed";
import { cardRates } from "./dailySealedBreakdown";

describe("cardRates", () => {
  it("rates each copy of a card by the decks that ran at least that many copies", () => {
    const pool = poolOf([card("Voyager"), card("Voyager"), card("Sisko")]);
    const builds = [build([0, 1, 2]), build([1, 2]), build([2])];

    const rates = cardRates(pool, builds);

    expect(rates.get(0)).toEqual({ played: 2, decks: 3 });
    expect(rates.get(1)).toEqual({ played: 1, decks: 3 });
    expect(rates.get(2)).toEqual({ played: 3, decks: 3 });
  });
});

const card = (name: string): PoolCard => ({
  name,
  cmc: 2,
  identity: "W",
  cost: "{1}{W}",
  image: "",
  back: null,
  rarity: "common",
  types: ["Creature"],
});

const poolOf = (cards: PoolCard[]): DailySealedPool => ({
  day: "2026-12-10",
  setCode: "TST",
  poolNumber: 1,
  format: "Sealed",
  cards,
  originalMain: [],
  originalBasics: null,
  colors: null,
  wins: 0,
  losses: 0,
  buildCount: 0,
});

let buildCount = 0;

const build = (main: number[]): DailySealedBuild => {
  buildCount += 1;
  return { buildKey: `build-${buildCount}`, main, basics: EMPTY_BASICS, colors: "W" };
};
