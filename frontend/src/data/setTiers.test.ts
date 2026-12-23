import { expect, it } from "vitest";
import { scoreSet, withBrowserTiers } from "./setTiers";

it("adds the browser list to the account without changing what the account already ranked", () => {
  const account = { scores: { FIN: 10, SPM: 1 }, order: ["FIN", "SPM"] };
  const browser = { scores: { SPM: 8, NEO: 6 }, order: ["SPM", "NEO"] };

  const merged = withBrowserTiers(account, browser);

  expect(merged.scores).toEqual({ FIN: 10, SPM: 1, NEO: 6 });
  expect(merged.order).toEqual(["FIN", "SPM", "NEO"]);
});

it("keeps a set's place in the list when it is voted into the tier it already has", () => {
  const tiers = { scores: { FIN: 10, NEO: 10 }, order: ["FIN", "NEO"] };

  expect(scoreSet(tiers, "FIN", 10)).toBe(tiers);
  expect(scoreSet(tiers, "FIN", 8).order).toEqual(["NEO", "FIN"]);
});
