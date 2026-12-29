import { describe, expect, it } from "vitest";
import type { SetSummary } from "../types/leaderboard";
import { TIERS } from "./setPoll";
import {
  changedRows,
  clearSet,
  joinTier,
  placeSet,
  scoreSet,
  setSteps,
  setsInTier,
  splitTier,
  type SetTiers,
} from "./setTiers";
import { dropSpot, isMarker, markerFromCode, plainSpot, rowWithMarkers, stepsWithMarkerAt } from "./tierSteps";

const [S, A] = TIERS;

describe("splitting a tier", () => {
  it("starts with every set in the plain part and leaves the grades alone", () => {
    const split = splitTier(listed(), S);

    expect(shown(split)).toBe("+ S RAV TSP FIN –");
    expect(split.scores).toEqual(listed().scores);
  });

  it("moves many sets at once with a marker, which can't cross the other one", () => {
    const split = splitTier(listed(), S);

    expect(shown(withMarker(split, "S:0", 2))).toBe("+ RAV S TSP FIN –");
    expect(shown(withMarker(split, "S:-1", 3))).toBe("+ S RAV – TSP FIN");
    expect(shown(withMarker(split, "S:-1", 0))).toBe("+ S – RAV TSP FIN");
  });

  it("puts a dropped set in the part it lands in, and a tapped or voted one in the plain part", () => {
    const split = withMarker(withMarker(splitTier(listed(), S), "S:0", 2), "S:-1", 4);
    const row = rowOf(split);
    const first = dropSpot(row, "NEO", 0);
    const tapped = plainSpot(row, "NEO");

    expect(shown(split)).toBe("+ RAV S TSP – FIN");
    expect(shown(placeSet(split, "NEO", 10, first.before, first.after, first.step))).toBe("+ NEO RAV S TSP – FIN");
    expect(shown(placeSet(split, "NEO", 10, tapped.before, tapped.after, tapped.step))).toBe("+ RAV S TSP NEO – FIN");
    expect(shown(scoreSet(split, "NEO", 10))).toBe("+ RAV S TSP NEO – FIN");
  });

  it("forgets the part of a set that leaves the tier", () => {
    const split = withMarker(splitTier(listed(), S), "S:-1", 3);

    expect(placeSet(split, "FIN", A.score, null, null).steps).toEqual({ RAV: 0, TSP: -1 });
    expect(clearSet(split, "FIN").steps).toEqual({ RAV: 0, TSP: -1 });
  });

  it("keeps the order on screen when the tier is joined again", () => {
    const split = setSteps(splitTier(listed(), S), { FIN: 1, RAV: -1 });
    const joined = joinTier(split, S);

    expect(shown(split)).toBe("+ FIN S TSP – RAV");
    expect(shown(joined)).toBe("FIN TSP RAV");
    expect(setsInTier(joined, A)).toEqual(["NEO"]);
  });
});

describe("saving steps", () => {
  it("saves a set whose only change is its step, and clears it after joining", () => {
    const split = splitTier(listed(), S);
    const moved = setSteps(split, { FIN: 1 });

    expect(changedRows(moved, split)).toEqual([{ set_code: "FIN", score: 10, position: 3, step: 1 }]);
    expect(changedRows(joinTier(split, S), split).map((row) => row.step)).toEqual([null, null, null]);
  });

  it("never sends the field for a list without a split tier", () => {
    expect(changedRows(scoreSet(listed(), "NEO", 10), listed())[0]).not.toHaveProperty("step");
  });
});

const listed = (): SetTiers => ({ scores: { RAV: 10, TSP: 10, NEO: 8, FIN: 10 }, order: ["RAV", "TSP", "NEO", "FIN"] });

const rowOf = (tiers: SetTiers) => rowWithMarkers(S, setsInTier(tiers, S).map(summary), tiers.steps);

const shown = (tiers: SetTiers) =>
  rowOf(tiers)
    .map((entry) => (isMarker(entry) ? { 1: "+", 0: "S", [-1]: "–" }[entry.step] : entry.code))
    .join(" ");

const withMarker = (tiers: SetTiers, code: string, index: number) =>
  setSteps(tiers, stepsWithMarkerAt(rowOf(tiers), markerFromCode(code)!, index));

const summary = (code: string): SetSummary => ({
  code,
  name: code,
  startDate: "2020-01-01",
  endDate: "2020-01-01",
  isActive: false,
});
