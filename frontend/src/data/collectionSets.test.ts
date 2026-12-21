import { expect, test } from "vitest";
import { completion, draftSetsOnly } from "./collectionSets";
import type { CollectionSet } from "./trackerApi";

test("only sets with an Arena draft format count as draft sets", () => {
  const sets = ["TRK", "M21", "MH1", "MSC", "SPG", "YFRA"].map(emptySet);

  const draftSets = draftSetsOnly(sets, ["TRK", "FRA"]);

  expect(draftSets.map((set) => set.code)).toEqual(["TRK", "M21"]);
});

test("playsets count copies out of four and singles count cards held", () => {
  const tallies = [{ cards: 2, held: 1, copies: 3 }, undefined, { cards: 1, held: 1, copies: 4 }];

  expect(completion(tallies, "playsets")).toEqual({ owned: 7, total: 12, percent: 58.3 });
  expect(completion(tallies, "singles")).toEqual({ owned: 2, total: 3, percent: 66.6 });
});

const emptySet = (code: string): CollectionSet => ({ code, name: code, releasedAt: null, rarities: {}, colors: {} });
