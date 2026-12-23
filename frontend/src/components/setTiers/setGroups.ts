import type { SetSummary } from "../../types/leaderboard";

export type SetGroup = [string, SetSummary[]];

export const setsByYear = (sets: SetSummary[]): SetGroup[] => {
  const oldestFirst = [...sets].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const years = new Map<string, SetSummary[]>();
  for (const set of oldestFirst) {
    const year = `'${set.startDate.slice(2, 4)}`;
    const yearSets = years.get(year);
    if (yearSets) {
      yearSets.push(set);
    } else {
      years.set(year, [set]);
    }
  }
  return [...years.entries()].reverse();
};
