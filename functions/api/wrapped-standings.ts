import {
  BOARD_SOURCES,
  buildLeaderboard,
  type BoardSource,
  type BoardSources,
} from "../../frontend/src/data/leaderboardBuild";
import { FIRST_WRAPPED_YEAR, WRAPPED_YEAR, seasonSetsOf, standingsOf } from "../../frontend/src/data/wrapped";
import type { LeaderboardRow } from "../../frontend/src/types/leaderboard";
import { SET_ROWS_QUERY, restRows, toSetSummary, type SetRow } from "../_shared/public-data";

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
];

interface StoredBoards {
  builtAt: number;
  boards: Record<string, CompactRow[]>;
}

const REBUILD_AFTER_MS = 4 * 60 * 60 * 1000;
const BUILD_MARKER_SECONDS = 120;
const BUILD_WAIT_ATTEMPTS = 10;
const VIEW_CACHE_SECONDS = 60;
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
  const stored = await storedBoards(context, year);
  if (!stored) {
    return new Response("Upstream error", { status: 502 });
  }
  const boards = codes.map((code) => (Object.hasOwn(stored.boards, code) ? stored.boards[code] : []).map(expandRow));
  const result = standingsOf(boards, codes, slug);
  return new Response(JSON.stringify(result), {
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=600",
    },
  });
};

const storedBoards = async (
  context: EventContext<Env, string, unknown>,
  year: number,
): Promise<StoredBoards | null> => {
  const kv = context.env.CARD_STATS;
  const key = `wrapped-boards:${year}`;
  const markerKey = `${key}:building`;
  const [cached, building] = kv
    ? await Promise.all([kv.get<StoredBoards>(key, "json"), kv.get(markerKey)])
    : [null, null];
  const rebuild = async () => {
    if (kv) {
      await kv.put(markerKey, "1", { expirationTtl: BUILD_MARKER_SECONDS });
    }
    const built = await buildBoards(year);
    if (built && kv) {
      await kv.put(key, JSON.stringify(built));
    }
    return built;
  };
  if (!cached) {
    return building && kv ? awaitOtherBuild(kv, key) : rebuild();
  }
  if (!building && Date.now() - cached.builtAt > REBUILD_AFTER_MS) {
    context.waitUntil(rebuild().catch(() => null));
  }
  return cached;
};

const awaitOtherBuild = async (kv: KVNamespace, key: string): Promise<StoredBoards | null> => {
  for (let attempt = 0; attempt < BUILD_WAIT_ATTEMPTS; attempt++) {
    await new Promise((done) => setTimeout(done, 1000));
    const built = await kv.get<StoredBoards>(key, "json");
    if (built) {
      return built;
    }
  }
  return null;
};

const buildBoards = async (year: number): Promise<StoredBoards | null> => {
  const sets = await restRows<SetRow>(SET_ROWS_QUERY, VIEW_CACHE_SECONDS);
  if (!sets) {
    return null;
  }
  const codes = seasonSetsOf(sets.map(toSetSummary), year).map((set) => set.code);
  const built = await Promise.all(codes.map(buildBoard));
  if (built.some((board) => board === null)) {
    return null;
  }
  const boards: Record<string, CompactRow[]> = {};
  codes.forEach((code, i) => {
    boards[code] = built[i]!.map(compactRow);
  });
  return { builtAt: Date.now(), boards };
};

const buildBoard = async (setCode: string): Promise<LeaderboardRow[] | null> => {
  const sourceRows = ({ view, columns, order }: BoardSource) =>
    pagedViewRows(`${view}?select=${columns}&set_code=eq.${encodeURIComponent(setCode)}&order=${order.join(",")}`);
  const [leaderboard, breakdown, pod, selfReported] = await Promise.all([
    sourceRows(BOARD_SOURCES.leaderboard),
    sourceRows(BOARD_SOURCES.breakdown),
    sourceRows(BOARD_SOURCES.pod),
    sourceRows(BOARD_SOURCES.selfReported),
  ]);
  if (!leaderboard || !breakdown || !pod || !selfReported) {
    return null;
  }
  const sources: BoardSources = { leaderboard, breakdown, pod, selfReported };
  return buildLeaderboard(setCode, sources);
};

const pagedViewRows = async (query: string): Promise<Record<string, unknown>[] | null> => {
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += PAGE_ROWS) {
    const page = await restRows<Record<string, unknown>>(
      `${query}&limit=${PAGE_ROWS}&offset=${offset}`,
      VIEW_CACHE_SECONDS,
    );
    if (!page) {
      return null;
    }
    rows.push(...page);
    if (page.length < PAGE_ROWS) {
      return rows;
    }
  }
};

const PAGE_ROWS = 1000;

const compactRow = (row: LeaderboardRow): CompactRow => [
  row.slug,
  row.rank,
  row.score,
  row.trophies,
  row.events,
  row.wins,
  row.losses,
];

const expandRow = ([slug, rank, score, trophies, events, wins, losses]: CompactRow): LeaderboardRow => ({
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
