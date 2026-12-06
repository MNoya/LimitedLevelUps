import { describe, expect, it } from "vitest";

import { communityStanding, type YearTotal } from "./wrapped";

describe("communityStanding", () => {
  it("rounds each Top percent down to the 1, 2, 5, 10 tiers and then to tens", () => {
    const cases = [
      { ahead: 0, expected: 1 },
      { ahead: 2, expected: 2 },
      { ahead: 5, expected: 5 },
      { ahead: 8, expected: 5 },
      { ahead: 12, expected: 10 },
      { ahead: 36, expected: 30 },
    ];

    const results = cases.map(({ ahead }) => communityStanding(totalsWithAhead(ahead), "you")!.trophiesTop);

    expect(results).toEqual(cases.map(({ expected }) => expected));
  });
});

function totalsWithAhead(ahead: number): Map<string, YearTotal> {
  const totals = new Map<string, YearTotal>();
  for (let i = 0; i < 100; i++) {
    const slug = i === ahead ? "you" : `player-${i}`;
    totals.set(slug, { trophies: 100 - i, events: 30, wins: 10, losses: 10, ratedTrophies: 100 - i, ratedEvents: 30 });
  }
  return totals;
}
