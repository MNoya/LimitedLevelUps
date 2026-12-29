import { describe, expect, it } from "vitest";
import type { SetSummary } from "../types/leaderboard";
import { tierOfAverage, type Ballot } from "./setPoll";
import { communityGaps, rankSets, type CommunityGap, type RankedSet, type RankingRow } from "./setTierRanking";
import type { SetTiers } from "./setTiers";
import type { Steps } from "./tierSteps";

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

describe("communityGaps", () => {
  const others = { A: 6, B: 6, C: 6, D: 6 };

  it("names the sets at least 2 tiers apart, the ones the player likes more first and then the widest", () => {
    const own = { ...others, KTK: 10, LCI: 1, DSK: 6, FIN: 8, NEO: 10 };

    const gaps = communityGaps(ownTiers(own), rankedSets());

    expect(gapLabels(gaps)).toEqual(["KTK S C", "NEO S B", "LCI F C", "DSK B S"]);
  });

  it("counts a + or - as a third of a tier", () => {
    const own = { ...others, KTK: 8, LCI: 8, DSK: 6, FIN: 6, NEO: 10 };
    const steps: Steps = { KTK: 1, LCI: -1, DSK: 1, FIN: -1, NEO: 0 };

    const gaps = communityGaps(ownTiers(own, steps), rankedSets());

    expect(gapLabels(gaps)).toEqual(["KTK A+ C", "NEO S B", "FIN B– S"]);
  });

  it("waits until 8 sets are ranked, not counting Didn't Play", () => {
    const own = ownTiers({ A: 6, B: 6, C: 6, D: 6, E: 6, F: 6, KTK: 10, NEO: 0 });

    expect(communityGaps(own, rankedSets())).toEqual([]);
  });
});

const codes = (entries: { set: SetSummary }[]) => entries.map(({ set }) => set.code);

const ownTiers = (scores: Ballot, steps?: Steps): SetTiers => ({ scores, order: Object.keys(scores), steps });

const gapLabels = (gaps: CommunityGap[]) =>
  gaps.map(({ entry, ownLabel, community }) => `${entry.set.code} ${ownLabel} ${community.label}`);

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

const rankedSets = (): RankedSet[] => [
  averaging("KTK", 4.2),
  averaging("LCI", 4.9),
  averaging("DSK", 8.3),
  averaging("FIN", 8.1),
  averaging("NEO", 5.5),
];

const averaging = (code: string, average: number): RankedSet => ({
  set: { code, name: code, startDate: "2020-01-01", endDate: "2020-01-01", isActive: false },
  votes: 9,
  average,
  tierHistogram: [],
});
