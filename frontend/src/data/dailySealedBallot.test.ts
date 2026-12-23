import { expect, it } from "vitest";

import { COLORS, EMPTY_BASICS, type Basics, type DailySealedBuild } from "./dailySealed";
import { basicsBeyond, basicsInEvery } from "./dailySealedBallot";

it("splits each build's basics into the ones every build runs and its own extras, losing none", () => {
  const builds = [build({ B: 5, R: 5, G: 5 }), build({ B: 6, R: 5, G: 5 }), build({ B: 3, R: 6, G: 7, U: 1 })];

  const shared = basicsInEvery(builds);
  const extras = builds.map((each) => basicsBeyond(each.basics, shared));

  expect(shared).toEqual({ ...EMPTY_BASICS, B: 3, R: 5, G: 5 });
  expect(extras[0]).toEqual({ ...EMPTY_BASICS, B: 2 });
  for (const [index, extra] of extras.entries()) {
    for (const color of COLORS) {
      expect(shared[color] + extra[color]).toBe(builds[index].basics[color]);
    }
  }
});

const build = (basics: Partial<Basics>): DailySealedBuild => ({
  buildKey: JSON.stringify(basics),
  main: [],
  basics: { ...EMPTY_BASICS, ...basics },
  colors: "BRG",
});
