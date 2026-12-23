import { useQuery } from "@tanstack/react-query";
import type { SetSummary } from "../types/leaderboard";
import { nonArenaSet, realSetCodes } from "./setHistory";
import { SKIP_TIER, tierOfAverage } from "./setPoll";
import type { SetTiers } from "./setTiers";
import { SET_TIER_RANKING_QUERY } from "./setTiersMeta";
import { supabase } from "./supabase";

export interface RankedSet {
  set: SetSummary;
  votes: number;
  average: number;
  tierHistogram: number[];
}

export interface PendingSet {
  set: SetSummary;
  votes: number;
}

export interface CommunityRanking {
  ranked: RankedSet[];
  pending: PendingSet[];
}

export const useSetTierRanking = (arenaSets: SetSummary[] | null) =>
  useQuery({
    queryKey: [SET_TIER_RANKING_QUERY],
    queryFn: () => fetchRankingRows(realSetCodes(arenaSets!)),
    enabled: arenaSets !== null,
    staleTime: 60_000,
  });

export const rankSets = (rows: RankingRow[], arenaSets: SetSummary[]): CommunityRanking => {
  const arenaByCode = new Map(arenaSets.map((set) => [set.code, set]));
  const unvoted = new Map(arenaByCode);
  const ranked: RankedSet[] = [];
  const pending: PendingSet[] = [];
  for (const row of rows) {
    const set = arenaByCode.get(row.set_code) ?? nonArenaSet(row.set_code);
    unvoted.delete(row.set_code);
    if (set.custom) {
      continue;
    }
    if (row.votes < MIN_VOTES) {
      pending.push({ set, votes: row.votes });
      continue;
    }
    const tierHistogram = [row.tier_s, row.tier_a, row.tier_b, row.tier_c, row.tier_d, row.tier_f];
    ranked.push({ set, votes: row.votes, average: row.average, tierHistogram });
  }
  for (const set of unvoted.values()) {
    pending.push({ set, votes: 0 });
  }
  ranked.sort((a, b) => b.average - a.average || b.votes - a.votes);
  pending.sort((a, b) => b.votes - a.votes || b.set.startDate.localeCompare(a.set.startDate));
  return { ranked, pending };
};

export const communityTiers = (ranked: RankedSet[], pending: PendingSet[]): SetTiers => {
  const scores: Record<string, number> = {};
  for (const { set, average } of ranked) {
    scores[set.code] = tierOfAverage(average).score;
  }
  for (const { set } of pending) {
    scores[set.code] = SKIP_TIER.score;
  }
  return { scores, order: [...ranked, ...pending].map(({ set }) => set.code) };
};

export const MIN_VOTES = 5;

export interface RankingRow {
  set_code: string;
  votes: number;
  average: number;
  tier_s: number;
  tier_a: number;
  tier_b: number;
  tier_c: number;
  tier_d: number;
  tier_f: number;
}

const fetchRankingRows = async (codes: string[]): Promise<RankingRow[]> => {
  if (!supabase) {
    return [];
  }
  const { data, error } = await supabase
    .from("public_set_tier_ranking")
    .select("set_code,votes,average,tier_s,tier_a,tier_b,tier_c,tier_d,tier_f")
    .in("set_code", codes);
  if (error) throw error;
  return (data ?? []) as RankingRow[];
};
