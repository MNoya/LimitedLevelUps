import { describe, expect, it } from "vitest";
import type { SetSummary } from "../types/leaderboard";
import { tierOfAverage } from "./setPoll";
import { rankSets, type RankingRow } from "./setTierRanking";

describe("rankSets", () => {
  it("never shows a custom code, however many votes it has", () => {
    const { ranked, pending } = rankSets([voted("CHAOS", 50), voted("MYSET", 1), voted("FIN", 9)], ARENA);

    expect(codes(ranked)).toEqual(["FIN"]);
    expect(codes(pending)).toEqual([]);
  });

  it("holds back real sets with fewer than 5 votes", () => {
    const { ranked, pending } = rankSets([voted("FIN", 5), voted("MIR", 4)], ARENA);

    expect(codes(ranked)).toEqual(["FIN"]);
    expect(codes(pending)).toEqual(["MIR"]);
  });
});

it("gives a community average the tier of the number people see", () => {
  const averages = [8.4, 7.96, 7.94, 6.5, 4.96, 3.4, 2, 1.8];

  expect(averages.map((average) => tierOfAverage(average).label)).toEqual(["S", "S", "A", "A", "B", "D", "D", "F"]);
});

const codes = (entries: { set: SetSummary }[]) => entries.map(({ set }) => set.code);

const voted = (set_code: string, votes: number): RankingRow => ({
  set_code,
  votes,
  average: 8,
  tier_s: 0,
  tier_a: votes,
  tier_b: 0,
  tier_c: 0,
  tier_d: 0,
  tier_f: 0,
});

const ARENA: SetSummary[] = [
  { code: "FIN", name: "Final Fantasy", startDate: "2025-06-10", endDate: "2025-07-28", isActive: false },
];
