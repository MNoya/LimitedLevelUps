import {
  FIRST_WRAPPED_YEAR,
  WRAPPED_YEAR,
  boardTotals,
  standingsOf,
  type YearTotal,
} from "../../frontend/src/data/wrapped";
import type { LeaderboardRow } from "../../frontend/src/types/leaderboard";

interface Env {
  CARD_STATS?: KVNamespace;
}

type CompactRow = [
  slug: string,
  rank: number,
  score: number,
  trophies: number,
  events: number,
  wins: number,
  losses: number,
  ratedTrophies?: number,
  ratedEvents?: number,
];

type CompactTotal = [
  trophies: number,
  events: number,
  wins: number,
  losses: number,
];

interface StoredBoards {
  builtAt: number;
  boards: Record<string, CompactRow[]>;
  totals?: Record<string, CompactTotal>;
}

const YEAR_PATTERN = /^\d{4}$/;

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const params = new URL(context.request.url).searchParams;
  const rawYear = params.get("year") ?? "";
  const year = YEAR_PATTERN.test(rawYear) ? Number(rawYear) : WRAPPED_YEAR;
  if (year < FIRST_WRAPPED_YEAR || year > WRAPPED_YEAR) {
    return new Response("Unknown year", { status: 400 });
  }
  const slug = (params.get("player") ?? "").toLowerCase();
  const codes = (params.get("sets") ?? "").split(",").filter(Boolean);
  if (!slug) {
    return new Response("Missing player", { status: 400 });
  }
  const stored = await context.env.CARD_STATS?.get<StoredBoards>(
    `wrapped-boards:${year}`,
    "json",
  );
  if (!stored) {
    return new Response("Standings not built yet", { status: 404 });
  }
  const boards = codes.map((code) =>
    (Object.hasOwn(stored.boards, code) ? stored.boards[code] : []).map(
      expandRow,
    ),
  );
  const totals = stored.totals
    ? expandTotals(stored.totals)
    : boardTotals(
        Object.values(stored.boards).map((board) => board.map(expandRow)),
      );
  return new Response(
    JSON.stringify(standingsOf(boards, codes, slug, totals)),
    {
      headers: {
        "content-type": "application/json",
        "cache-control": "public, max-age=600",
      },
    },
  );
};

const expandRow = ([
  slug,
  rank,
  score,
  trophies,
  events,
  wins,
  losses,
]: CompactRow): LeaderboardRow => ({
  setCode: "",
  slug,
  displayName: slug,
  avatarUrl: null,
  rank,
  score,
  trophies,
  events,
  wins,
  losses,
  lastCalculatedAt: "",
});

const expandTotals = (
  totals: Record<string, CompactTotal>,
): Map<string, YearTotal> => {
  const expanded = new Map<string, YearTotal>();
  for (const [slug, compact] of Object.entries(totals)) {
    const [trophies, events, wins, losses, ratedTrophies, ratedEvents] =
      compact;
    expanded.set(slug, {
      trophies,
      events,
      wins,
      losses,
      ratedTrophies: ratedTrophies ?? trophies,
      ratedEvents: ratedEvents ?? events,
    });
  }
  return expanded;
};
