import { useQuery } from "@tanstack/react-query";
import type { SetSummary } from "../types/leaderboard";
import { nonArenaSet, realSetCodes } from "./setHistory";
import { SKIP_TIER, TIERS, tierOfAverage, tierOfVote, type Ballot, type Tier } from "./setPoll";
import type { SetTiers } from "./setTiers";
import { SET_TIER_RANKING_QUERY } from "./setTiersMeta";
import { supabase } from "./supabase";
import { STEPS, stepLabel, stepOf } from "./tierSteps";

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

export interface CommunityGap {
  entry: RankedSet;
  own: Tier;
  ownLabel: string;
  community: Tier;
}

export const hasEnoughToCompare = (ownScores: Ballot): boolean =>
  Object.values(ownScores).filter((score) => score !== SKIP_TIER.score).length >= MIN_SETS_TO_COMPARE;

export const communityGaps = ({ scores, steps }: SetTiers, ranked: RankedSet[]): CommunityGap[] => {
  if (!hasEnoughToCompare(scores)) {
    return [];
  }
  const gaps = [];
  for (const entry of ranked) {
    const score = scores[entry.set.code];
    if (score === undefined || score === SKIP_TIER.score) {
      continue;
    }
    const own = tierOfVote(score);
    const community = tierOfAverage(entry.average);
    const step = stepOf(entry.set.code, steps);
    const tiersAbove = TIERS.indexOf(community) - TIERS.indexOf(own) + step / STEPS.length;
    if (Math.abs(tiersAbove) >= MIN_TIERS_APART) {
      gaps.push({
        entry,
        own,
        ownLabel: stepLabel(own.label, step),
        community,
        likedMore: tiersAbove > 0,
        tiersApart: Math.abs(tiersAbove),
        pointsApart: Math.abs(score - entry.average),
      });
    }
  }
  gaps.sort(
    (a, b) =>
      Number(b.likedMore) - Number(a.likedMore) || b.tiersApart - a.tiersApart || b.pointsApart - a.pointsApart,
  );
  return gaps.slice(0, MOST_GAPS_SHOWN);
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
const MIN_SETS_TO_COMPARE = 8;
const MIN_TIERS_APART = 2;
const MOST_GAPS_SHOWN = 12;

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
