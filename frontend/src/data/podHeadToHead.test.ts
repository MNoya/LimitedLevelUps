import { describe, expect, it } from "vitest";

import { headToHead, mostPlayedOpponents } from "./podHeadToHead";
import type { PodPlayerMatchRow } from "../types/leaderboard";

describe("mostPlayedOpponents", () => {
  it("counts each opponent's record from the player's side, most played first", () => {
    const rows = [
      match("finkel", "lsv", 1),
      match("lsv", "finkel", 2),
      match("finkel", "lsv", 3),
      match("hump", "finkel", 4),
      match(null, "finkel", 5, "juza"),
      match("lsv", "hump", 6),
    ];

    const opponents = mostPlayedOpponents(rows, "finkel");

    expect(opponents.map((o) => [o.key, o.wins, o.losses])).toEqual([
      ["lsv", 2, 1],
      ["hump", 0, 1],
      ["guest:juza", 0, 1],
    ]);
  });
});

describe("headToHead", () => {
  it("keeps only matches between the two players, newest first", () => {
    const rows = [match("finkel", "lsv", 1), match("finkel", "hump", 2), match("lsv", "finkel", 3)];

    const record = headToHead(rows, "lsv", "finkel");

    expect([record.wins, record.losses]).toEqual([1, 1]);
    expect(record.matches.map((m) => m.round)).toEqual([3, 1]);
  });
});

function match(winner: string | null, loser: string, round: number, guestName = "guest"): PodPlayerMatchRow {
  return {
    eventId: "pod",
    eventTime: "2026-06-01T18:00:00+00:00",
    round,
    pairingIndex: 0,
    winnerName: winner ?? guestName,
    winnerSlug: winner,
    winnerDisplayName: winner,
    winnerAvatarUrl: null,
    loserName: loser,
    loserSlug: loser,
    loserDisplayName: loser,
    loserAvatarUrl: null,
  };
}
