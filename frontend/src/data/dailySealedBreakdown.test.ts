import { describe, expect, it } from "vitest";

import {
  EMPTY_BASICS,
  MIN_BUILDS_TO_OPEN_VOTE,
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
  it("opens voting on today's pool once the delay passes and enough builds are saved, closing it at turnover", () => {
    const beforeOpen = new Date("2026-12-01T13:30:00Z");
    const afterOpen = new Date("2026-12-01T14:30:00Z");
    const enough = MIN_BUILDS_TO_OPEN_VOTE;

    const phases = [
      votePhase("2026-12-01", enough, beforeOpen),
      votePhase("2026-12-01", enough - 1, afterOpen),
      votePhase("2026-12-01", enough, afterOpen),
      votePhase("2026-11-30", enough, afterOpen),
    ];

    expect(phases).toEqual(["building", "building", "voting", "closed"]);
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
