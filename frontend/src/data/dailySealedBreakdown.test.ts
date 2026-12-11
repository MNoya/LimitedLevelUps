import { describe, expect, it } from "vitest";

import {
  EMPTY_BASICS,
  votePhase,
  type DailySealedBuild,
  type DailySealedPool,
  type PoolCard,
} from "./dailySealed";
import { cardRates } from "./dailySealedBreakdown";

describe("cardRates", () => {
  it("rates each copy of a card by the decks that ran at least that many copies", () => {
    const pool = poolOf([spell("Voyager"), spell("Voyager"), spell("Sisko")]);
    const builds = [build([0, 1, 2]), build([1, 2]), build([2])];

    const rates = cardRates(pool, builds);

    expect(rates.get(0)).toEqual({ played: 2, decks: 3 });
    expect(rates.get(1)).toEqual({ played: 1, decks: 3 });
    expect(rates.get(2)).toEqual({ played: 3, decks: 3 });
  });
});

describe("votePhase", () => {
  it("opens voting on a pool the day after it and closes it the day after that", () => {
    const today = "2026-12-01";

    const phases = ["2026-12-01", "2026-11-30", "2026-11-29"].map((day) => votePhase(day, today));

    expect(phases).toEqual(["building", "voting", "closed"]);
  });
});

const build = (main: number[]): DailySealedBuild => ({
  buildKey: main.join(","),
  main,
  basics: EMPTY_BASICS,
  colors: "W",
});

const poolOf = (cards: PoolCard[]): DailySealedPool => ({
  day: "2026-12-01",
  setCode: "TRK",
  poolNumber: 1,
  format: "Sealed",
  cards,
  originalMain: [],
  originalBasics: null,
  colors: null,
  wins: 0,
  losses: 0,
  buildCount: 0,
  voteCount: 0,
});

const spell = (name: string): PoolCard => ({
  name,
  cmc: 2,
  identity: "W",
  cost: "{1}{W}",
  image: "",
  back: null,
  rarity: "common",
  types: ["Creature"],
});
