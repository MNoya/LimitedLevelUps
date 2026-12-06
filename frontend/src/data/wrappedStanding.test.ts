import { describe, expect, it } from "vitest";

import { communityStanding } from "./wrapped";
import type { LeaderboardRow } from "../types/leaderboard";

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

    const results = cases.map(({ ahead }) => communityStanding([boardWithAhead(ahead)], "you")!.trophiesTop);

    expect(results).toEqual(cases.map(({ expected }) => expected));
  });
});

function boardWithAhead(ahead: number): LeaderboardRow[] {
  const rows: LeaderboardRow[] = [];
  for (let i = 0; i < 100; i++) {
    const slug = i === ahead ? "you" : `player-${i}`;
    rows.push({ slug, trophies: 100 - i, events: 30, wins: 10, losses: 10 } as LeaderboardRow);
  }
  return rows;
}
