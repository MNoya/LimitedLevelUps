import HISTORY from "./setHistory.json";
import { TIERS } from "./setPoll";
import { MIN_VOTES, type RankingRow } from "./setTierRanking";
import type { CommunityVotes } from "./setTiersDevState";

export const withDevVotes = (rows: RankingRow[], votes: CommunityVotes): RankingRow[] => {
  if (votes === "real") {
    return rows;
  }
  if (votes === "few") {
    const few = FEW_VOTES.map(([code, count]) => ({ ...fakeRow(code), votes: count }));
    return [...rows.filter((row) => row.votes >= MIN_VOTES), ...few];
  }
  const voted = new Set(rows.filter((row) => row.votes >= MIN_VOTES).map((row) => row.set_code));
  const fakes = HISTORY.filter((set) => !voted.has(set.code)).map((set) => fakeRow(set.code));
  return [...rows.filter((row) => voted.has(row.set_code)), ...fakes];
};

const FEW_VOTES: [string, number][] = [
  ["MH2", 4],
  ["ROE", 4],
  ["ISD", 3],
  ["TSP", 3],
  ["RAV", 3],
  ["DKA", 2],
  ["VMA", 2],
  ["ZEN", 2],
  ["INV", 1],
  ["CNS", 1],
  ["USG", 1],
  ["M14", 1],
];

const fakeRow = (code: string): RankingRow => {
  const random = randomFrom(code);
  const favorite = random() * (TIERS.length - 1);
  const counts = TIERS.map((_, index) =>
    Math.round(20 * Math.exp(-((index - favorite) ** 2) / 1.6) * (0.6 + random())),
  );
  let votes = 0;
  let total = 0;
  counts.forEach((count, index) => {
    votes += count;
    total += count * TIERS[index].score;
  });
  const [tier_s, tier_a, tier_b, tier_c, tier_d, tier_f] = counts;
  return { set_code: code, votes, average: total / votes, tier_s, tier_a, tier_b, tier_c, tier_d, tier_f };
};

const randomFrom = (code: string) => {
  let seed = 7;
  for (const letter of code) {
    seed = (seed * 31 + letter.charCodeAt(0)) >>> 0;
  }
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
};
