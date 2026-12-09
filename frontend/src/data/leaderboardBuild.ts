import type { LeaderboardRow } from "../types/leaderboard";
import { podPoints, scoreFromGroups, type GroupTotals } from "./scoring";
import { mergeSelfReportedTrophies, type SelfReportedTrophyTally } from "./selfReported";
import type { ScoringLabPlayer } from "./scoringLab";

type ViewRow = Record<string, unknown>;

export interface BoardSources {
  leaderboard: ViewRow[];
  breakdown: ViewRow[];
  pod: ViewRow[];
  selfReported: ViewRow[];
}

export interface BoardSource {
  view: string;
  columns: string;
  order: string[];
}

export const BOARD_SOURCES: Record<keyof BoardSources, BoardSource> = {
  leaderboard: {
    view: "public_leaderboard",
    columns: "slug,display_name,avatar_url,trophies,events,wins,losses,last_calculated_at",
    order: ["slug"],
  },
  breakdown: {
    view: "public_player_format_breakdown",
    columns: "slug,format_label,events,wins,losses,trophies,weighted_trophies",
    order: ["slug", "format_label"],
  },
  pod: { view: "public_pod_scoring", columns: "*", order: ["slug"] },
  selfReported: {
    view: "public_self_reported_events",
    columns: "slug,display_name,avatar_url,is_trophy",
    order: ["slug", "reported_at"],
  },
};

export function buildLeaderboard(setCode: string, sources: BoardSources): LeaderboardRow[] {
  const groupsBySlug = groupBreakdownBySlug(sources.breakdown);

  const bySlug = new Map<string, LeaderboardRow>();
  for (const raw of sources.leaderboard) {
    const r = raw as Record<string, unknown>;
    const slug = r.slug as string;
    bySlug.set(slug, {
      setCode,
      slug,
      displayName: r.display_name as string,
      avatarUrl: (r.avatar_url ?? null) as string | null,
      rank: 0,
      score: scoreFromGroups(groupsBySlug.get(slug) ?? []),
      trophies: (r.trophies as number) ?? 0,
      events: (r.events as number) ?? 0,
      wins: (r.wins as number) ?? 0,
      losses: (r.losses as number) ?? 0,
      lastCalculatedAt: (r.last_calculated_at as string) ?? new Date(0).toISOString(),
    });
  }

  // Pod points and counts: add to existing rows, or admit pod-only players as entrants. Opted-out
  // players stay in the pod standings but never rejoin the overall board on pod points.
  for (const raw of sources.pod) {
    const r = raw as Record<string, unknown>;
    if (r.leaderboard_opt_in === false) continue;
    const podTrophies = (r.trophies as number) ?? 0;
    const podEvents = (r.events as number) ?? 0;
    const podWins = (r.wins as number) ?? 0;
    const podLosses = (r.losses as number) ?? 0;
    const bonus = podPoints(podTrophies, (r.two_win_finishes as number) ?? 0, (r.one_win_finishes as number) ?? 0);
    const slug = r.slug as string;
    const existing = bySlug.get(slug);
    if (existing) {
      existing.score = Math.round((existing.score + bonus) * 100) / 100;
      existing.trophies += podTrophies;
      existing.events += podEvents;
      existing.wins += podWins;
      existing.losses += podLosses;
    } else if (bonus > 0) {
      bySlug.set(slug, {
        setCode,
        slug,
        displayName: (r.display_name as string) ?? slug,
        avatarUrl: (r.avatar_url ?? null) as string | null,
        rank: 0,
        score: bonus,
        trophies: podTrophies,
        events: podEvents,
        wins: podWins,
        losses: podLosses,
        lastCalculatedAt: new Date(0).toISOString(),
      });
    }
  }

  // Self-reported trophies (paper/MTGO runs logged via /trophy). Zero score: they lift the trophy
  // count only, and a self-report-only player enters the board the way pod-only players do.
  const tallyBySlug = new Map<string, SelfReportedTrophyTally>();
  for (const raw of sources.selfReported) {
    const r = raw as Record<string, unknown>;
    if (r.is_trophy !== true) continue;
    const slug = r.slug as string;
    const existing = tallyBySlug.get(slug);
    if (existing) {
      existing.trophies += 1;
    } else {
      tallyBySlug.set(slug, {
        slug,
        displayName: (r.display_name as string) ?? slug,
        avatarUrl: (r.avatar_url ?? null) as string | null,
        trophies: 1,
      });
    }
  }

  return mergeSelfReportedTrophies([...bySlug.values()], [...tallyBySlug.values()], setCode);
}

export const buildScoringLabPlayers = (sources: Omit<BoardSources, "selfReported">): ScoringLabPlayer[] => {
  const groupsBySlug = groupBreakdownBySlug(sources.breakdown);
  const bySlug = new Map<string, ScoringLabPlayer>();
  for (const raw of sources.leaderboard) {
    const r = raw as Record<string, unknown>;
    const slug = r.slug as string;
    bySlug.set(slug, {
      slug,
      displayName: r.display_name as string,
      avatarUrl: (r.avatar_url ?? null) as string | null,
      groups: groupsBySlug.get(slug) ?? [],
      podPoints: 0,
    });
  }
  for (const raw of sources.pod) {
    const r = raw as Record<string, unknown>;
    if (r.leaderboard_opt_in === false) continue;
    const bonus = podPoints(
      (r.trophies as number) ?? 0,
      (r.two_win_finishes as number) ?? 0,
      (r.one_win_finishes as number) ?? 0,
    );
    const slug = r.slug as string;
    const existing = bySlug.get(slug);
    if (existing) {
      existing.podPoints = bonus;
    } else if (bonus > 0) {
      bySlug.set(slug, {
        slug,
        displayName: (r.display_name as string) ?? slug,
        avatarUrl: (r.avatar_url ?? null) as string | null,
        groups: [],
        podPoints: bonus,
      });
    }
  }
  return [...bySlug.values()];
};

const groupBreakdownBySlug = (breakdown: ViewRow[]): Map<string, GroupTotals[]> => {
  const groupsBySlug = new Map<string, GroupTotals[]>();
  for (const raw of breakdown) {
    const r = raw as Record<string, unknown>;
    const slug = r.slug as string;
    const list = groupsBySlug.get(slug) ?? [];
    list.push({
      label: r.format_label as string,
      events: (r.events as number) ?? 0,
      wins: (r.wins as number) ?? 0,
      losses: (r.losses as number) ?? 0,
      trophies: (r.trophies as number) ?? 0,
      weightedTrophies: r.weighted_trophies as number | undefined,
    });
    groupsBySlug.set(slug, list);
  }
  return groupsBySlug;
};
