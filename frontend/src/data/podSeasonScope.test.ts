import { describe, expect, it } from "vitest";

import { aggregateSeasonCards, type PodCardStatRow } from "./podCards";
import { parseSeasonScope, toggleSeasonScope } from "./podSeasons";

const SEASONS = ["TRK", "HOB", "FRA"];

describe("combining Peasant Cube seasons", () => {
  it("adds a season to the selection and falls back to every season when none or all are picked", () => {
    const trk = toggleSeasonScope(null, "TRK", SEASONS);

    const trkAndHob = toggleSeasonScope(trk, "HOB", SEASONS);
    const backToNone = toggleSeasonScope(toggleSeasonScope(trkAndHob, "HOB", SEASONS), "TRK", SEASONS);
    const everySeason = toggleSeasonScope(trkAndHob, "FRA", SEASONS);

    expect(trkAndHob).toEqual(["TRK", "HOB"]);
    expect(backToNone).toBeNull();
    expect(everySeason).toBeNull();
  });

  it("reads a comma list from the URL and drops seasons the board never played", () => {
    const scope = parseSeasonScope("HOB,XYZ,TRK", SEASONS);

    expect(scope).toEqual(["TRK", "HOB"]);
  });

  it("sums each card's raw counts across the picked seasons before computing its rates", () => {
    const rows = [
      row("TRK", { pick_count: 2, pick_sum: 4, game_count: 4, game_wins: 1 }),
      row("HOB", { pick_count: 2, pick_sum: 8, game_count: 6, game_wins: 5 }),
      row("FRA", { pick_count: 10, pick_sum: 10, game_count: 10, game_wins: 0 }),
    ];

    const [card] = aggregateSeasonCards(rows, ["TRK", "HOB"]);

    expect(card.picked).toBe(4);
    expect(card.ata).toBe(3);
    expect(card.winRate).toBe(0.6);
  });
});

const row = (season: string, counts: Partial<PodCardStatRow>): PodCardStatRow => ({
  set_code: "PEASANT",
  season,
  card_name: "Lightning Bolt",
  card_set: null,
  colors: "R",
  rarity: "common",
  cmc: 1,
  type_line: "Instant",
  seen_count: 0,
  last_seen_sum: 0,
  saw_count: 0,
  pick_count: 0,
  pick_sum: 0,
  maindeck_count: 0,
  drafts: 0,
  game_count: 0,
  game_wins: 0,
  ...counts,
});
