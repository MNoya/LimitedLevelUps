// Real-Supabase fetchers. Mirror of mockApi.ts function signatures — the hook
// layer picks one or the other via api.ts based on `useSupabase` (VITE_DATA_MODE).
//
// Each function reads from a curated public_* view (frontend-spec.md → Data
// contract). The adapter converts snake_case rows to camelCase. The anon key
// only has SELECT on these views; base tables stay locked under RLS.

import { takeEmbeddedSetRows } from "./embeddedSetRows";
import { fetchFirstJson } from "./fetchFirstJson";
import { servesEdgeCachedReads, supabase } from "./supabase";
import {
  adaptDraftEvent,
  adaptFormatBreakdown,
  adaptLeaderboardRow,
  adaptPodPlayerMatch,
  adaptSelfReportedEvent,
  adaptSet,
} from "./adapter";
import { adaptDbEpisode, type DbEpisodeRow, type Episode } from "./episodes";
import { setReviewMentionKey, type SetReviewMentions, type TranscriptSegment } from "./transcript";
import type { TranscriptIndex } from "./transcriptStatus";
import type { PodCardStatRow } from "./podCards";
import { scoresPodPoints, type PodArchetypeRow } from "./podArchetypes";
import type { PodCardDeckRow, PodDeckCardRow } from "./podCardDecks";
import {
  aggregate,
  boxesForEvent,
  computeScore,
  groupTotalsFromBreakdown,
  lcqDraft2Earnings,
  POD_TROPHY_WINS,
  podPoints,
  scoreFromGroups,
  type GroupTotals,
  type ScoringStatRow,
} from "./scoring";
import { buildLeaderboard, buildScoringLabPlayers, BOARD_SOURCES, type BoardSource } from "./leaderboardBuild";
import type { ScoringLabPlayer } from "./scoringLab";
import { boardTotals, standingsOf, type WrappedStandings } from "./wrapped";
import { aggregatePodStandings } from "./podSeasons";
import { podBoardWindowFor, type PodBoardWindow } from "./podFormats";
import { cubeBoardCode, CUBE_VARIANTS } from "./cubeVariants";
import { baseSetCode, colorsOf, CUBE_BASE, eventDate, isCubeCode, isCubeSeasonCode, isSoup } from "./utils";
import { formatsForBucket } from "./format-buckets";
import { SPECIAL_CHAMPIONSHIP_EVENT_IDS, specialChampionshipLinks } from "./specialChampionships";
import { IDENTITY_VIEWS } from "./constants";
import { FORMAT_LABEL_GROUPS, FORMAT_RAW_GROUPS, MULTI, OTHER } from "./filters";
import type {
  ColorsLeaderboardRow,
  ColorsSummary,
  CubeSeason,
  LeaderboardRow,
  LifetimeEventStats,
  PlayerDraftEvent,
  PlayerFormatBreakdown,
  PlayerIdentity,
  PlayerProfile,
  PodDraftArtifact,
  PodEventMatchRow,
  PodEventParticipantRow,
  PodChampionshipLinksRow,
  PodChampionshipRsvpRow,
  PodChampionshipSeedRow,
  PodEventReplayRow,
  PodEventSummary,
  PodLeaderboardRow,
  PodPlayerMatchRow,
  PodSeasonResultRow,
  PodCalendarDayRow,
  PodSetCode,
  RecentTrophy,
  SelfReportedEvent,
  SetPlayed,
  SetSummary,
  TrophyLeaderboardRow,
} from "../types/leaderboard";

function client() {
  if (!supabase) throw new Error("Supabase client is not configured");
  return supabase;
}

const PAGE_ROWS = 1000;

// Walks the pages of a read wider than Supabase's per-response row cap
async function pagedRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_ROWS) break;
  }
  return rows;
}

async function inChunks<T>(
  values: string[],
  size: number,
  query: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const chunks: string[][] = [];
  for (let start = 0; start < values.length; start += size) {
    chunks.push(values.slice(start, start + size));
  }
  const results = await Promise.all(chunks.map((chunk) => query(chunk)));
  const rows: T[] = [];
  for (const { data, error } of results) {
    if (error) throw error;
    rows.push(...(data ?? []));
  }
  return rows;
}

const ARENA_DIRECT_FORMAT = "ArenaDirect_Sealed";
const LCQ_DRAFT_2_FORMATS = formatsForBucket("LCQ Draft 2");

// A CUBE season (set_code "CUBE-SOS") is windowed cube data exposed through
// dedicated views that mirror the lifetime ones row-for-row. The per-event view
// carries the same columns plus the player's display name/avatar, so the color
// and trophy boards work off set_code alone.
const eventsViewFor = (setCode: string): string =>
  isCubeSeasonCode(setCode) ? "public_cube_season_events" : "public_player_draft_events";

export async function fetchDbEpisodes(): Promise<Episode[]> {
  const { data, error } = await client()
    .from("public_episodes")
    .select(DB_EPISODE_COLUMNS)
    .order("published_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => adaptDbEpisode(r as unknown as DbEpisodeRow));
}

export async function fetchRecentDbEpisodes(limit = 8): Promise<Episode[]> {
  const { data, error } = await client()
    .from("public_episodes")
    .select(DB_EPISODE_COLUMNS)
    .order("published_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((r) => adaptDbEpisode(r as unknown as DbEpisodeRow));
}

const DB_EPISODE_COLUMNS =
  "guid, kind, number, title, link, image, published_at, duration_seconds, audio_url, youtube_id, category, set_code, set_name, set_released_at, has_transcript";

export async function fetchEpisodeTranscript(youtubeId: string): Promise<TranscriptSegment[] | null> {
  const [row] = await edgeRowsOrDirect(`/api/transcript/${youtubeId}`, () => fetchTranscriptRows(youtubeId));
  return row?.segments ?? null;
}

type TranscriptRow = { segments: TranscriptSegment[] };

async function fetchTranscriptRows(youtubeId: string): Promise<TranscriptRow[]> {
  const { data, error } = await client()
    .from("public_episode_transcripts")
    .select("segments")
    .eq("youtube_id", youtubeId);
  if (error) {
    throw error;
  }
  return data as TranscriptRow[];
}

export async function fetchSetReviewMentions(setCode: string): Promise<SetReviewMentions> {
  const rows = await edgeRowsOrDirect(`/api/set-review-mentions/${setCode}`, () => fetchSetReviewMentionRows(setCode));
  const mentions: SetReviewMentions = new Map();
  for (const row of rows) {
    const mention = { youtubeId: row.youtube_id, title: row.title, segmentIndex: row.segment_index, t: row.t };
    mentions.set(setReviewMentionKey(row.card_name), mention);
  }
  return mentions;
}

type SetReviewMentionRow = { card_name: string; youtube_id: string; title: string; segment_index: number; t: number };

async function fetchSetReviewMentionRows(setCode: string): Promise<SetReviewMentionRow[]> {
  const { data, error } = await client()
    .from("public_set_review_card_mentions")
    .select("card_name, youtube_id, title, segment_index, t")
    .eq("set_code", setCode);
  if (error) {
    throw error;
  }
  return (data ?? []) as SetReviewMentionRow[];
}

async function edgeRowsOrDirect<T>(path: string, fetchDirect: () => Promise<T[]>): Promise<T[]> {
  if (!servesEdgeCachedReads) {
    return fetchDirect();
  }
  try {
    return await fetchFirstJson<T[]>([path]);
  } catch {
    return fetchDirect();
  }
}

export async function fetchTranscriptIndex(): Promise<TranscriptIndex> {
  const { data, error } = await client()
    .from("public_episode_transcripts")
    .select("youtube_id, source, word_count, sections, subsections");
  if (error) {
    throw error;
  }
  const index: TranscriptIndex = new Map();
  const rows = (data ?? []) as {
    youtube_id: string;
    source: string;
    word_count: number;
    sections: number;
    subsections: number;
  }[];
  for (const row of rows) {
    index.set(row.youtube_id, {
      source: row.source,
      wordCount: row.word_count,
      sections: row.sections,
      subsections: row.subsections,
    });
  }
  return index;
}

export async function fetchCubeSeasons(): Promise<CubeSeason[]> {
  const { data, error } = await client()
    .from("public_cube_seasons")
    .select("*")
    .order("start_date", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((raw) => {
    const r = raw as Record<string, unknown>;
    return {
      setCode: r.set_code as string,
      kind: r.kind as "season" | "variant",
      label: r.label as string,
      name: (r.name as string | null) ?? null,
      startDate: r.start_date as string,
      firstEvent: r.first_event as string,
      lastEvent: r.last_event as string,
      events: (r.events as number) ?? 0,
      players: (r.players as number) ?? 0,
    };
  });
}

export async function fetchPlayerPodMatches(slug: string): Promise<PodPlayerMatchRow[]> {
  const rows = await pagedRows<Record<string, unknown>>((from, to) =>
    client()
      .from("public_pod_player_matches")
      .select("*")
      .or(`winner_slug.eq.${slug},loser_slug.eq.${slug}`)
      .order("event_id")
      .order("round")
      .order("pairing_index")
      .range(from, to),
  );
  return rows.map(adaptPodPlayerMatch);
}

export async function fetchPodCalendar(): Promise<PodCalendarDayRow[]> {
  const { data, error } = await client()
    .from("public_pod_calendar")
    .select("day, entries, band")
    .order("day", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((raw) => {
    const r = raw as Record<string, unknown>;
    return {
      day: r.day as string,
      entries: (r.entries as PodCalendarDayRow["entries"] | null) ?? [],
      band: (r.band as PodCalendarDayRow["band"]) ?? null,
    };
  });
}

export async function fetchPodCardStats(boardCode: string): Promise<PodCardStatRow[]> {
  return pagedRows<PodCardStatRow>((from, to) =>
    client().from("public_pod_card_stats").select("*").eq("set_code", boardCode).range(from, to),
  );
}

export async function fetchPodCardDecks(boardCode: string, cardName: string): Promise<PodCardDeckRow[]> {
  const { data, error } = await client()
    .from("public_pod_card_decks")
    .select("*")
    .eq("set_code", boardCode)
    .eq("card_name", cardName);
  if (error) throw error;
  return (data ?? []) as PodCardDeckRow[];
}

export async function fetchPodDeckCards(eventIds: string[]): Promise<PodDeckCardRow[]> {
  if (eventIds.length === 0) return [];
  return pagedRows<PodDeckCardRow>((from, to) =>
    client()
      .from("public_pod_card_decks")
      .select("event_id,seat,card_name,card_set")
      .in("event_id", eventIds)
      .eq("maindecked", true)
      .order("event_id")
      .range(from, to),
  );
}

export async function fetchPodArchetypes(boardCode: string): Promise<PodArchetypeRow[]> {
  const { data, error } = await client().from("public_pod_archetype_stats").select("*").eq("set_code", boardCode);
  if (error) throw error;
  return (data ?? []).map((r) => r as unknown as PodArchetypeRow);
}

export async function fetchAllPodArchetypes(): Promise<PodArchetypeRow[]> {
  return pagedRows<PodArchetypeRow>((from, to) =>
    client()
      .from("public_pod_archetype_stats")
      .select("*")
      .order("event_id")
      .order("deck_colors")
      .range(from, to)
      .returns<PodArchetypeRow[]>(),
  );
}

// ─── public_sets ───────────────────────────────────────────────────────────

export async function fetchSets(): Promise<SetSummary[]> {
  const embeddedRows = servesEdgeCachedReads ? takeEmbeddedSetRows() : null;
  const rows = embeddedRows ?? (await edgeRowsOrDirect("/api/sets", fetchSetRows));
  return rows.map(adaptSet);
}

async function fetchSetRows(): Promise<Record<string, unknown>[]> {
  const { data, error } = await client().from("public_sets").select("*").order("start_date", { ascending: false });
  if (error) {
    throw error;
  }
  return data ?? [];
}

export async function fetchFormatColorsLeaderboard(
  setCode: string,
  format: string,
  archetypes: string | string[],
): Promise<ColorsLeaderboardRow[]> {
  if (format === "Pod") {
    const arch = Array.isArray(archetypes) ? archetypes[0] : archetypes;
    return fetchPodColorsLeaderboard(setCode, arch, null);
  }
  const archs = Array.isArray(archetypes) ? archetypes : [archetypes];
  if (archs.length === 0) return [];
  const bucketLabel = archs.length === 1 ? archs[0] : archs.join(",");
  return aggregateColorsFromEvents(setCode, bucketLabel, bucketOf(archs), format);
}

export async function fetchAvailableFormats(setCode: string): Promise<string[]> {
  if (isCubeSeasonCode(setCode)) {
    const { data, error } = await client()
      .from("public_cube_season_breakdown")
      .select("format_label")
      .eq("set_code", setCode);
    if (error) throw error;
    return Array.from(new Set((data ?? []).map((r) => (r as { format_label: string }).format_label)));
  }
  const [breakdown, pod, direct] = await Promise.all([
    client().from("public_player_format_breakdown").select("format_label").eq("set_code", setCode),
    client().from("public_player_pod_stats").select("set_code", { count: "exact", head: true }).eq("set_code", setCode),
    client()
      .from("public_player_draft_events")
      .select("set_code", { count: "exact", head: true })
      .eq("set_code", setCode)
      .eq("format", ARENA_DIRECT_FORMAT),
  ]);
  if (breakdown.error) throw breakdown.error;
  if (pod.error) throw pod.error;
  if (direct.error) throw direct.error;
  const labels = new Set((breakdown.data ?? []).map((r) => (r as { format_label: string }).format_label));
  if ((pod.count ?? 0) > 0) labels.add("Pod");
  // Arena Direct buckets under the Sealed format_label, so surface it as its own
  // option only when the set actually has Direct events.
  if ((direct.count ?? 0) > 0) labels.add("Direct");
  return Array.from(labels);
}

// ─── public_leaderboard ────────────────────────────────────────────────────

export async function fetchWrappedStandings(slug: string, year: number, setCodes: string[]): Promise<WrappedStandings> {
  if (servesEdgeCachedReads) {
    const params = new URLSearchParams({ year: String(year), player: slug, sets: setCodes.join(",") });
    const resp = await fetch(`/api/wrapped-standings?${params}`);
    if (resp.status === 404) {
      return { finishes: [], standing: null };
    }
    if (!resp.ok) {
      throw new Error(`Wrapped standings failed: ${resp.status}`);
    }
    return (await resp.json()) as WrappedStandings;
  }
  const boards = await Promise.all(setCodes.map(fetchLeaderboard));
  return standingsOf(boards, setCodes, slug, boardTotals(boards));
}

export async function fetchLeaderboard(setCode: string): Promise<LeaderboardRow[]> {
  if (isCubeSeasonCode(setCode)) return fetchCubeSeasonLeaderboard(setCode);
  const podWindow = podBoardWindowFor(setCode);
  if (podWindow) return fetchPodBoardLeaderboard(setCode, podWindow);
  const [leaderboard, breakdown, pod, selfReported] = await Promise.all([
    boardSourceRows(setCode, BOARD_SOURCES.leaderboard),
    boardSourceRows(setCode, BOARD_SOURCES.breakdown),
    boardSourceRows(setCode, BOARD_SOURCES.pod),
    boardSourceRows(setCode, BOARD_SOURCES.selfReported),
  ]);
  return buildLeaderboard(setCode, { leaderboard, breakdown, pod, selfReported });
}

export const fetchScoringLabPlayers = async (setCode: string): Promise<ScoringLabPlayer[]> => {
  const [leaderboard, breakdown, pod] = await Promise.all([
    boardSourceRows(setCode, BOARD_SOURCES.leaderboard),
    boardSourceRows(setCode, BOARD_SOURCES.breakdown),
    boardSourceRows(setCode, BOARD_SOURCES.pod),
  ]);
  return buildScoringLabPlayers({ leaderboard, breakdown, pod });
};

const boardSourceRows = (setCode: string, { view, columns, order }: BoardSource) =>
  pagedRows<Record<string, unknown>>((from, to) => {
    let query = client().from(view).select(columns).eq("set_code", setCode);
    for (const column of order) {
      query = query.order(column);
    }
    return query.range(from, to) as unknown as PromiseLike<{
      data: Record<string, unknown>[] | null;
      error: unknown;
    }>;
  });

// MTGO flashback board: self-reported results aggregated per player. These sets have no scored
// data, so the standing is the trophy tally; non-trophy decks are carried but don't lift the rank.
export async function fetchTrophyLeaderboard(setCode: string): Promise<TrophyLeaderboardRow[]> {
  const { data, error } = await client()
    .from("public_self_reported_events")
    .select("*")
    .eq("set_code", setCode)
    .order("reported_at", { ascending: false });
  if (error) throw error;

  const bySlug = new Map<string, TrophyLeaderboardRow>();
  for (const raw of data ?? []) {
    const r = raw as Record<string, unknown>;
    const slug = r.slug as string;
    const deck = adaptSelfReportedEvent(r);
    const existing = bySlug.get(slug);
    if (existing) {
      existing.trophies += deck.isTrophy ? 1 : 0;
      existing.deckCount += 1;
      existing.decks.push(deck);
    } else {
      bySlug.set(slug, {
        setCode,
        slug,
        displayName: (r.display_name as string) ?? slug,
        avatarUrl: (r.avatar_url ?? null) as string | null,
        rank: 0,
        trophies: deck.isTrophy ? 1 : 0,
        deckCount: 1,
        decks: [deck],
      });
    }
  }

  return [...bySlug.values()]
    .sort(
      (a, b) =>
        b.trophies - a.trophies ||
        b.deckCount - a.deckCount ||
        b.decks[0].reportedAt.localeCompare(a.decks[0].reportedAt),
    )
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// Stats refresh globally, so a cube board's "Last updated" is the CUBE set's own
// timestamp (the cube views carry no per-row calculation time).
async function cubeUpdatedAt(): Promise<string> {
  const { data, error } = await client()
    .from("public_leaderboard")
    .select("last_calculated_at")
    .eq("set_code", CUBE_BASE)
    .limit(1);
  if (error) throw error;
  return (data?.[0] as { last_calculated_at?: string } | undefined)?.last_calculated_at ?? new Date(0).toISOString();
}

// A cube season scores like the lifetime board — group every breakdown row per
// slug, aggregate (confidence is aggregate) — but reads the windowed season view
// and carries no pod points (seasons are 17lands-cube only).
async function fetchCubeSeasonLeaderboard(setCode: string): Promise<LeaderboardRow[]> {
  const { rows, lastCalculatedAt } = await fetchCubeBoardBreakdown(setCode);
  return rankCubeBoardRows(setCode, rows, lastCalculatedAt);
}

async function fetchCubeBoardBreakdown(
  setCode: string,
): Promise<{ rows: Array<Record<string, unknown>>; lastCalculatedAt: string }> {
  const [breakdown, lastCalculatedAt] = await Promise.all([
    client().from("public_cube_season_breakdown").select("*").eq("set_code", setCode),
    cubeUpdatedAt(),
  ]);
  if (breakdown.error) throw breakdown.error;
  return { rows: (breakdown.data ?? []) as Array<Record<string, unknown>>, lastCalculatedAt };
}

// Opted-out players keep their cube rows on their own profile and drop off every board, like the Leaderboard
function rankedOnCubeBoard(row: Record<string, unknown>): boolean {
  return row.leaderboard_opt_in !== false;
}

function rankCubeBoardRows(
  setCode: string,
  breakdownRows: Array<Record<string, unknown>>,
  lastCalculatedAt: string,
): LeaderboardRow[] {
  interface Agg {
    displayName: string;
    avatarUrl: string | null;
    groups: GroupTotals[];
    trophies: number;
    events: number;
    wins: number;
    losses: number;
  }
  const bySlug = new Map<string, Agg>();
  for (const raw of breakdownRows) {
    const r = raw as Record<string, unknown>;
    if (!rankedOnCubeBoard(r)) continue;
    const slug = r.slug as string;
    let agg = bySlug.get(slug);
    if (!agg) {
      agg = {
        displayName: (r.display_name as string) ?? slug,
        avatarUrl: (r.avatar_url ?? null) as string | null,
        groups: [],
        trophies: 0,
        events: 0,
        wins: 0,
        losses: 0,
      };
      bySlug.set(slug, agg);
    }
    const events = (r.events as number) ?? 0;
    const wins = (r.wins as number) ?? 0;
    const losses = (r.losses as number) ?? 0;
    const trophies = (r.trophies as number) ?? 0;
    agg.groups.push({ label: r.format_label as string, events, wins, losses, trophies });
    agg.events += events;
    agg.wins += wins;
    agg.losses += losses;
    agg.trophies += trophies;
  }

  return [...bySlug.entries()]
    .map(([slug, agg]) => ({
      setCode,
      slug,
      displayName: agg.displayName,
      avatarUrl: agg.avatarUrl,
      rank: 0,
      score: scoreFromGroups(agg.groups),
      trophies: agg.trophies,
      events: agg.events,
      wins: agg.wins,
      losses: agg.losses,
      lastCalculatedAt,
    }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.displayName.localeCompare(b.displayName)))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// ─── per-format leaderboard ────────────────────────────────────────────────
// No dedicated view yet — we client-side join public_player_format_breakdown
// (filtered to format_label, sorted by score_contribution) with the leaderboard
// rows for displayName / avatarUrl / lastCalculatedAt. Players without any
// events in this format simply don't appear.

export async function fetchFormatLeaderboard(setCode: string, format: string): Promise<LeaderboardRow[]> {
  if (format === "Pod") {
    const { data, error } = await client().from("public_pod_scoring").select("*").eq("set_code", setCode);
    if (error) throw error;
    return (data ?? [])
      .map((raw) => {
        const r = raw as Record<string, unknown>;
        const trophies = (r.trophies as number) ?? 0;
        const twoWins = (r.two_win_finishes as number) ?? 0;
        const oneWins = (r.one_win_finishes as number) ?? 0;
        return {
          setCode,
          slug: r.slug as string,
          displayName: (r.display_name as string) ?? (r.slug as string),
          avatarUrl: (r.avatar_url ?? null) as string | null,
          rank: 0,
          score: podPoints(trophies, twoWins, oneWins),
          trophies,
          events: (r.events as number) ?? 0,
          wins: (r.wins as number) ?? 0,
          losses: (r.losses as number) ?? 0,
          lastCalculatedAt: new Date(0).toISOString(),
        } as LeaderboardRow;
      })
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.displayName.localeCompare(b.displayName)))
      .map((r, i) => ({ ...r, rank: i + 1 }));
  }
  if (format === "Direct") return fetchDirectLeaderboard(setCode);
  if (isCubeSeasonCode(setCode)) return fetchCubeSeasonFormatLeaderboard(setCode, format);
  const labels = FORMAT_LABEL_GROUPS[format] ?? [format];
  const [breakdown, leaderboard] = await Promise.all([
    client().from("public_player_format_breakdown").select("*").eq("set_code", setCode).in("format_label", labels),
    client()
      .from("public_leaderboard")
      .select("slug, display_name, avatar_url, last_calculated_at")
      .eq("set_code", setCode),
  ]);
  if (breakdown.error) throw breakdown.error;
  if (leaderboard.error) throw leaderboard.error;

  const info = new Map(
    (leaderboard.data ?? []).map((r) => [(r as Record<string, unknown>).slug as string, r as Record<string, unknown>]),
  );

  const groupsBySlug = new Map<string, GroupTotals[]>();
  const totalsBySlug = new Map<string, { trophies: number; events: number; wins: number; losses: number }>();
  for (const raw of breakdown.data ?? []) {
    const r = raw as Record<string, unknown>;
    const slug = r.slug as string;
    const events = (r.events as number) ?? 0;
    if (events <= 0 || !info.has(slug)) continue;
    const label = r.format_label as string;
    const wins = (r.wins as number) ?? 0;
    const losses = (r.losses as number) ?? 0;
    const trophies = (r.trophies as number) ?? 0;

    const list = groupsBySlug.get(slug) ?? [];
    list.push({
      label,
      events,
      wins,
      losses,
      trophies,
      weightedTrophies: r.weighted_trophies as number | undefined,
    });
    groupsBySlug.set(slug, list);

    const t = totalsBySlug.get(slug) ?? { trophies: 0, events: 0, wins: 0, losses: 0 };
    t.trophies += trophies;
    t.events += events;
    t.wins += wins;
    t.losses += losses;
    totalsBySlug.set(slug, t);
  }

  const rows: LeaderboardRow[] = [];
  for (const [slug, t] of totalsBySlug) {
    const inf = info.get(slug)!;
    rows.push({
      setCode,
      slug,
      displayName: inf.display_name as string,
      avatarUrl: (inf.avatar_url ?? null) as string | null,
      rank: 0,
      score: scoreFromGroups(groupsBySlug.get(slug) ?? []),
      trophies: t.trophies,
      events: t.events,
      wins: t.wins,
      losses: t.losses,
      lastCalculatedAt: inf.last_calculated_at as string,
    });
  }

  if (format === "LCQ") {
    const earningsBySlug = await fetchLcqEarningsBySlug(setCode);
    for (const row of rows) {
      row.earnings = earningsBySlug.get(row.slug) ?? 0;
    }
  }

  return rows.sort((a, b) => b.score - a.score).map((r, i) => ({ ...r, rank: i + 1 }));
}

// Cube-season format board: same windowed breakdown view, filtered to the
// requested label group and scored per slug.
async function fetchCubeSeasonFormatLeaderboard(setCode: string, format: string): Promise<LeaderboardRow[]> {
  const labels = FORMAT_LABEL_GROUPS[format] ?? [format];
  const [resp, lastCalculatedAt] = await Promise.all([
    client().from("public_cube_season_breakdown").select("*").eq("set_code", setCode).in("format_label", labels),
    cubeUpdatedAt(),
  ]);
  if (resp.error) throw resp.error;
  const data = resp.data;

  interface Agg {
    displayName: string;
    avatarUrl: string | null;
    groups: GroupTotals[];
    trophies: number;
    events: number;
    wins: number;
    losses: number;
  }
  const bySlug = new Map<string, Agg>();
  for (const raw of data ?? []) {
    const r = raw as Record<string, unknown>;
    const events = (r.events as number) ?? 0;
    if (events <= 0 || !rankedOnCubeBoard(r)) continue;
    const slug = r.slug as string;
    let agg = bySlug.get(slug);
    if (!agg) {
      agg = {
        displayName: (r.display_name as string) ?? slug,
        avatarUrl: (r.avatar_url ?? null) as string | null,
        groups: [],
        trophies: 0,
        events: 0,
        wins: 0,
        losses: 0,
      };
      bySlug.set(slug, agg);
    }
    const wins = (r.wins as number) ?? 0;
    const losses = (r.losses as number) ?? 0;
    const trophies = (r.trophies as number) ?? 0;
    agg.groups.push({ label: r.format_label as string, events, wins, losses, trophies });
    agg.events += events;
    agg.wins += wins;
    agg.losses += losses;
    agg.trophies += trophies;
  }

  return [...bySlug.entries()]
    .map(([slug, agg]) => ({
      setCode,
      slug,
      displayName: agg.displayName,
      avatarUrl: agg.avatarUrl,
      rank: 0,
      score: scoreFromGroups(agg.groups),
      trophies: agg.trophies,
      events: agg.events,
      wins: agg.wins,
      losses: agg.losses,
      lastCalculatedAt,
    }))
    .sort((a, b) => b.score - a.score)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// LCQ Draft 2 cash needs per-event win counts (a 5-win and a 6-win event pay
// differently), which the aggregated breakdown view can't distinguish.
async function fetchLcqEarningsBySlug(setCode: string): Promise<Map<string, number>> {
  const { data, error } = await client()
    .from("public_player_draft_events")
    .select("slug, wins")
    .eq("set_code", setCode)
    .in("format", LCQ_DRAFT_2_FORMATS);
  if (error) throw error;
  const bySlug = new Map<string, number>();
  for (const raw of (data ?? []) as Array<{ slug: string; wins: number | null }>) {
    const payout = lcqDraft2Earnings(raw.wins ?? 0);
    if (payout > 0) bySlug.set(raw.slug, (bySlug.get(raw.slug) ?? 0) + payout);
  }
  return bySlug;
}

// Arena Direct board: boxes won per the era rules in scoring.boxesForEvent,
// aggregated from the raw event log and ranked boxes-first like the bot's board.
async function fetchDirectLeaderboard(setCode: string): Promise<LeaderboardRow[]> {
  const events: Array<Record<string, unknown>> = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client()
      .from("public_player_draft_events")
      .select("slug, wins, losses, is_trophy, finished_at")
      .eq("set_code", setCode)
      .eq("format", ARENA_DIRECT_FORMAT)
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const batch = (data ?? []) as Array<Record<string, unknown>>;
    events.push(...batch);
    if (batch.length < pageSize) break;
  }

  const meta = await client()
    .from("public_leaderboard")
    .select("slug, display_name, avatar_url, last_calculated_at")
    .eq("set_code", setCode);
  if (meta.error) throw meta.error;
  const metaBySlug = new Map<string, Record<string, unknown>>();
  for (const m of (meta.data ?? []) as Array<Record<string, unknown>>) {
    metaBySlug.set(m.slug as string, m);
  }

  interface Agg {
    boxes: number;
    trophies: number;
    events: number;
    wins: number;
    losses: number;
    lastFinishedAt: string;
  }
  const perSlug = new Map<string, Agg>();
  for (const raw of events) {
    const slug = raw.slug as string;
    let agg = perSlug.get(slug);
    if (!agg) {
      agg = { boxes: 0, trophies: 0, events: 0, wins: 0, losses: 0, lastFinishedAt: "" };
      perSlug.set(slug, agg);
    }
    const wins = (raw.wins as number) ?? 0;
    const finishedAt = (raw.finished_at as string) ?? "";
    agg.events += 1;
    agg.wins += wins;
    agg.losses += (raw.losses as number) ?? 0;
    if (raw.is_trophy) agg.trophies += 1;
    agg.boxes += boxesForEvent(setCode, wins, finishedAt || null, Boolean(raw.is_trophy));
    if (finishedAt > agg.lastFinishedAt) agg.lastFinishedAt = finishedAt;
  }

  const rows: LeaderboardRow[] = [];
  for (const [slug, agg] of perSlug) {
    if (agg.events === 0) continue;
    const m = metaBySlug.get(slug);
    rows.push({
      setCode,
      slug,
      displayName: (m?.display_name as string) ?? slug,
      avatarUrl: (m?.avatar_url as string | null) ?? null,
      rank: 0,
      score: 0,
      boxes: agg.boxes,
      trophies: agg.trophies,
      events: agg.events,
      wins: agg.wins,
      losses: agg.losses,
      lastCalculatedAt:
        agg.lastFinishedAt || ((m?.last_calculated_at as string | undefined) ?? new Date(0).toISOString()),
    });
  }

  return rows
    .sort((a, b) => {
      if (b.boxes !== a.boxes) return (b.boxes ?? 0) - (a.boxes ?? 0);
      if (b.trophies !== a.trophies) return b.trophies - a.trophies;
      const wpA = a.wins / Math.max(1, a.wins + a.losses);
      const wpB = b.wins / Math.max(1, b.wins + b.losses);
      if (wpB !== wpA) return wpB - wpA;
      return a.slug.localeCompare(b.slug);
    })
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// Per-color archetype tallies come pre-aggregated from public_colors_summary
// (~20 rows), not from a client-side pass over every draft event. The view owns
// the overlapping tally — each deck counts toward its main-color archetype and,
// when it qualifies as Soup, toward MULTI — and the cube vs non-cube Soup rule.
export async function fetchColorsSummary(setCode: string): Promise<ColorsSummary[]> {
  const { data, error } = await client()
    .from("public_colors_summary")
    .select("colors, trophies, events, players")
    .eq("set_code", setCode);
  if (error) throw error;
  return (data ?? [])
    .map((raw) => {
      const r = raw as Record<string, unknown>;
      return {
        setCode,
        colors: r.colors as string,
        trophies: (r.trophies as number) ?? 0,
        events: (r.events as number) ?? 0,
        players: (r.players as number) ?? 0,
      };
    })
    .sort((a, b) => b.trophies - a.trophies);
}

export async function fetchColorsLeaderboard(setCode: string, colors: string): Promise<ColorsLeaderboardRow[]> {
  return aggregateColorsFromEvents(setCode, colors, bucketOf([colors]), null);
}

export async function fetchOtherColorsLeaderboard(
  setCode: string,
  otherCombos: string[],
  formatFilter?: string,
): Promise<ColorsLeaderboardRow[]> {
  if (otherCombos.length === 0) return [];
  if (formatFilter === "Pod") {
    return fetchPodColorsLeaderboard(setCode, OTHER, otherCombos);
  }
  return aggregateColorsFromEvents(setCode, OTHER, bucketOf(otherCombos), formatFilter);
}

// A chip is one colour bucket: named main-colour combos, and Soup (MULTI) by the colour-count rule.
// public_color_events derives both, so the board reads its own slice instead of the whole set.
interface ColorBucket {
  combos: string[];
  includeMulti: boolean;
}

function bucketOf(chips: string[]): ColorBucket {
  return { combos: chips.filter((c) => c !== MULTI), includeMulti: chips.includes(MULTI) };
}

function inBucket(row: Record<string, unknown>, bucket: ColorBucket): boolean {
  if (bucket.includeMulti && row.is_multi === true) {
    return true;
  }
  return bucket.combos.includes((row.main_colors as string) ?? "");
}

async function aggregateColorsFromEvents(
  setCode: string,
  bucketLabel: string,
  bucket: ColorBucket,
  formatFilter: string | null | undefined,
): Promise<ColorsLeaderboardRow[]> {
  if (formatFilter === "Pod") {
    return fetchPodColorsLeaderboard(setCode, bucketLabel, null);
  }
  const formatGroup = formatFilter ? (FORMAT_RAW_GROUPS[formatFilter] ?? [formatFilter]) : null;
  const formatAllowed = formatGroup ? new Set(formatGroup) : null;

  const season = isCubeSeasonCode(setCode);
  const baseColumns = "slug, format, wins, losses, is_trophy, finished_at, main_colors, is_multi";
  const eventColumns = season ? `${baseColumns}, display_name, avatar_url` : baseColumns;
  let query = client().from("public_color_events").select(eventColumns).eq("set_code", setCode);
  // Every bucket narrows server-side so no request scans the whole board
  if (bucket.includeMulti && bucket.combos.length > 0) {
    query = query.or(`is_multi.eq.true,main_colors.in.(${bucket.combos.join(",")})`);
  } else if (bucket.includeMulti) {
    query = query.eq("is_multi", true);
  } else if (bucket.combos.length > 0) {
    query = query.in("main_colors", bucket.combos);
  }
  const { data, error } = await query;
  if (error) throw error;
  const allEvents = (data ?? []) as unknown as Array<Record<string, unknown>>;

  // Season views carry the player's name/avatar per row; lifetime boards join
  // the leaderboard view for that meta (it has no CUBE-<season> rows).
  const metaBySlug = new Map<string, Record<string, unknown>>();
  if (season) {
    for (const e of allEvents) {
      const slug = e.slug as string;
      if (!metaBySlug.has(slug)) {
        metaBySlug.set(slug, { slug, display_name: e.display_name, avatar_url: e.avatar_url });
      }
    }
  } else {
    const metaResp = await client()
      .from("public_leaderboard")
      .select("slug, display_name, avatar_url, last_calculated_at")
      .eq("set_code", setCode);
    if (metaResp.error) throw metaResp.error;
    for (const m of (metaResp.data ?? []) as Array<Record<string, unknown>>) {
      metaBySlug.set(m.slug as string, m);
    }
  }

  interface PlayerAgg {
    formatRows: ScoringStatRow[];
    events: number;
    trophies: number;
    wins: number;
    losses: number;
    boxes: number;
    earnings: number;
    lastFinishedAt: string;
  }
  const perSlug = new Map<string, PlayerAgg>();

  for (const raw of allEvents) {
    if (!inBucket(raw, bucket)) continue;

    const slug = raw.slug as string;
    const fmt = (raw.format as string) ?? "";
    if (formatAllowed && !formatAllowed.has(fmt)) continue;
    const wins = (raw.wins as number) ?? 0;
    const losses = (raw.losses as number) ?? 0;
    const isTrophy = Boolean(raw.is_trophy);
    const finishedAt = (raw.finished_at as string) ?? "";

    let agg = perSlug.get(slug);
    if (!agg) {
      agg = { formatRows: [], events: 0, trophies: 0, wins: 0, losses: 0, boxes: 0, earnings: 0, lastFinishedAt: "" };
      perSlug.set(slug, agg);
    }
    agg.events += 1;
    agg.wins += wins;
    agg.losses += losses;
    if (isTrophy) agg.trophies += 1;
    if (fmt === ARENA_DIRECT_FORMAT) agg.boxes += boxesForEvent(setCode, wins, finishedAt || null, isTrophy);
    if (LCQ_DRAFT_2_FORMATS.includes(fmt)) agg.earnings += lcqDraft2Earnings(wins);
    agg.formatRows.push({ format: fmt, wins, losses, trophies: isTrophy ? 1 : 0, events: 1 });
    if (finishedAt > agg.lastFinishedAt) agg.lastFinishedAt = finishedAt;
  }

  const rows: ColorsLeaderboardRow[] = [];
  for (const [slug, agg] of perSlug) {
    if (agg.events === 0) continue;
    const meta = metaBySlug.get(slug);
    rows.push({
      setCode,
      colors: bucketLabel,
      slug,
      displayName: (meta?.display_name as string) ?? slug,
      avatarUrl: (meta?.avatar_url as string | null) ?? null,
      rank: 0,
      score: computeScore(agg.formatRows),
      trophies: agg.trophies,
      events: agg.events,
      wins: agg.wins,
      losses: agg.losses,
      boxes: agg.boxes,
      earnings: agg.earnings,
      lastCalculatedAt:
        agg.lastFinishedAt || ((meta?.last_calculated_at as string | undefined) ?? new Date(0).toISOString()),
    });
  }

  return rows
    .sort((a, b) => {
      if (formatFilter === "Direct" && a.boxes !== b.boxes) return (b.boxes ?? 0) - (a.boxes ?? 0);
      if (b.score !== a.score) return b.score - a.score;
      const wpA = a.wins / Math.max(1, a.wins + a.losses);
      const wpB = b.wins / Math.max(1, b.wins + b.losses);
      if (wpB !== wpA) return wpB - wpA;
      return a.slug.localeCompare(b.slug);
    })
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

// ─── public_player_format_breakdown + public_player composite ──────────────

// A cube board is its own resume. The CUBE set holds every cube Arena has run, so collapsing a board
// to it would answer an Arena Cube profile with Powered Cube drafts. Rank comes from the board the
// visitor came from, and a self-reported trophy names no cube, so no board claims one.
async function fetchCubeBoardPlayerProfile(slug: string, setCode: string): Promise<PlayerProfile | null> {
  const { rows, lastCalculatedAt } = await fetchCubeBoardBreakdown(setCode);
  const mine = rows.filter((r) => r.slug === slug);
  if (mine.length === 0) {
    return null;
  }
  const standing = rankCubeBoardRows(setCode, rows, lastCalculatedAt).find((r) => r.slug === slug);

  const breakdown: PlayerFormatBreakdown[] = mine.map((r) => ({
    setCode,
    slug,
    formatLabel: r.format_label as string,
    events: (r.events as number) ?? 0,
    wins: (r.wins as number) ?? 0,
    losses: (r.losses as number) ?? 0,
    trophies: (r.trophies as number) ?? 0,
    scoreContribution: 0,
  }));
  const agg = aggregate(groupTotalsFromBreakdown(breakdown));
  for (const b of breakdown) {
    b.scoreContribution = Math.round((agg.contributionByLabel.get(b.formatLabel) ?? 0) * 100) / 100;
  }

  const sum = (pick: (b: PlayerFormatBreakdown) => number) => breakdown.reduce((t, b) => t + pick(b), 0);
  return {
    slug,
    displayName: standing?.displayName ?? (mine[0].display_name as string) ?? slug,
    avatarUrl: standing?.avatarUrl ?? ((mine[0].avatar_url ?? null) as string | null),
    setCode,
    rank: standing?.rank ?? 0,
    score: standing?.score ?? 0,
    trophies: sum((b) => b.trophies),
    events: sum((b) => b.events),
    wins: sum((b) => b.wins),
    losses: sum((b) => b.losses),
    linked17lands: true,
    lastCalculatedAt,
    formatBreakdown: breakdown,
    selfReportedEvents: [],
  };
}

export async function fetchPlayerProfile(slug: string, setCode: string): Promise<PlayerProfile | null> {
  if (isCubeSeasonCode(setCode)) {
    return fetchCubeBoardPlayerProfile(slug, setCode);
  }
  const podWindow = podBoardWindowFor(setCode);
  if (podWindow) {
    return fetchPodBoardPlayerProfile(slug, setCode, podWindow);
  }
  setCode = baseSetCode(setCode);
  const [headlineResp, breakdownResp, podResp, trophiesResp] = await Promise.all([
    client().from("public_player").select("*").eq("set_code", setCode).eq("slug", slug).maybeSingle(),
    client().from("public_player_format_breakdown").select("*").eq("set_code", setCode).eq("slug", slug),
    client().from("public_pod_scoring").select("*").eq("set_code", setCode).eq("slug", slug).maybeSingle(),
    client()
      .from("public_self_reported_events")
      .select("*")
      .eq("set_code", setCode)
      .eq("slug", slug)
      .order("reported_at", { ascending: false }),
  ]);
  if (headlineResp.error) throw headlineResp.error;
  if (breakdownResp.error) throw breakdownResp.error;
  if (podResp.error) throw podResp.error;
  if (trophiesResp.error) throw trophiesResp.error;
  const trophyRows = (trophiesResp.data ?? []) as Record<string, unknown>[];
  if (!headlineResp.data && !podResp.data && trophyRows.length === 0) return null;

  let headline: LeaderboardRow;
  if (headlineResp.data) {
    headline = adaptLeaderboardRow(headlineResp.data as Record<string, unknown>);
  } else if (podResp.data) {
    headline = podOnlyHeadline(slug, setCode, podResp.data as Record<string, unknown>);
  } else {
    headline = trophyOnlyHeadline(slug, setCode, trophyRows[0]);
  }
  const podRow = podResp.data ? podBreakdownRow(setCode, slug, podResp.data as Record<string, unknown>) : null;
  const breakdown = scoredBreakdown(
    (breakdownResp.data ?? []).map((r) => adaptFormatBreakdown(r as Record<string, unknown>)),
    podRow,
  );
  const podTrophies = podRow?.trophies ?? 0;
  const podEvents = podRow?.events ?? 0;
  const podWins = podRow?.wins ?? 0;
  const podLosses = podRow?.losses ?? 0;
  // podOnlyHeadline already carries the pod totals, so only fold pods in on top of the 17lands row
  const foldPods = Boolean(headlineResp.data);
  const board = await fetchLeaderboard(setCode);
  const inBoard = board.find((r) => r.slug === slug);
  return {
    slug: headline.slug,
    displayName: headline.displayName,
    avatarUrl: headline.avatarUrl,
    setCode: headline.setCode,
    rank: inBoard?.rank ?? 0,
    score: inBoard?.score ?? 0,
    trophies: headline.trophies + podTrophies,
    events: headline.events + (foldPods ? podEvents : 0),
    wins: headline.wins + (foldPods ? podWins : 0),
    losses: headline.losses + (foldPods ? podLosses : 0),
    linked17lands: Boolean(headlineResp.data),
    lastCalculatedAt: headline.lastCalculatedAt || undefined,
    formatBreakdown: breakdown,
    selfReportedEvents: trophyRows.map((r) => adaptSelfReportedEvent(r)),
  };
}

function scoredBreakdown(breakdown: PlayerFormatBreakdown[], podRow: PlayerFormatBreakdown | null) {
  const agg = aggregate(groupTotalsFromBreakdown(breakdown));
  for (const b of breakdown) {
    b.scoreContribution = Math.round((agg.contributionByLabel.get(b.formatLabel) ?? 0) * 100) / 100;
  }
  if (podRow && podRow.scoreContribution > 0) {
    breakdown.push(podRow);
  }
  return breakdown;
}

function podBreakdownRow(setCode: string, slug: string, row: Record<string, unknown>): PlayerFormatBreakdown {
  const trophies = (row.trophies as number) ?? 0;
  const twoWins = (row.two_win_finishes as number) ?? 0;
  const oneWins = (row.one_win_finishes as number) ?? 0;
  return {
    setCode,
    slug,
    formatLabel: "Pod",
    events: (row.events as number) ?? 0,
    wins: (row.wins as number) ?? 0,
    losses: (row.losses as number) ?? 0,
    trophies,
    twoWins,
    oneWins,
    scoreContribution: podPoints(trophies, twoWins, oneWins),
  };
}

async function fetchPodBoardLeaderboard(code: string, window: PodBoardWindow): Promise<LeaderboardRow[]> {
  const standings = aggregatePodStandings(await fetchPodBoardResults(window)) ?? [];
  return standings.map((r) => ({
    setCode: code,
    slug: r.slug,
    displayName: r.displayName,
    avatarUrl: r.avatarUrl,
    rank: r.rank,
    score: r.points ?? 0,
    trophies: r.trophies,
    events: r.events,
    wins: r.wins,
    losses: r.losses,
    lastCalculatedAt: r.lastFinishedAt ?? new Date(0).toISOString(),
  }));
}

async function fetchPodBoardPlayerProfile(
  slug: string,
  code: string,
  window: PodBoardWindow,
): Promise<PlayerProfile | null> {
  const results = await fetchPodBoardResults(window);
  const standing = aggregatePodStandings(results)?.find((r) => r.slug === slug);
  if (!standing) {
    return null;
  }
  let twoWins = 0;
  let oneWins = 0;
  for (const r of results) {
    if (r.slug !== slug) continue;
    if (r.wins === 2) twoWins += 1;
    if (r.wins === 1) oneWins += 1;
  }
  const podRow: PlayerFormatBreakdown = {
    setCode: code,
    slug,
    formatLabel: "Pod",
    events: standing.events,
    wins: standing.wins,
    losses: standing.losses,
    trophies: standing.trophies,
    twoWins,
    oneWins,
    scoreContribution: standing.points ?? 0,
  };
  return {
    slug,
    displayName: standing.displayName,
    avatarUrl: standing.avatarUrl,
    setCode: code,
    rank: standing.rank,
    score: standing.points ?? 0,
    trophies: standing.trophies,
    events: standing.events,
    wins: standing.wins,
    losses: standing.losses,
    linked17lands: false,
    lastCalculatedAt: standing.lastFinishedAt ?? undefined,
    formatBreakdown: [podRow],
    selfReportedEvents: [],
  };
}

export async function fetchPodSetResults(setCode: string): Promise<PodSeasonResultRow[]> {
  return fetchPodBoardResults({ board: setCode });
}

async function fetchPodBoardResults(window: PodBoardWindow): Promise<PodSeasonResultRow[]> {
  let query = client()
    .from("public_pod_draft_events")
    .select(POD_RESULT_EVENT_COLUMNS)
    .eq("set_code", window.board)
    .neq("kind", "mock");
  if (window.season) {
    const span = await seasonSpan(window.season);
    if (!span) {
      return [];
    }
    query = query.gte("event_date", span.startDate).lte("event_date", span.endDate);
  }
  const { data, error } = await query;
  if (error) throw error;
  return podResultsForEvents(data ?? []);
}

async function fetchPodBoardDraftEvents(slug: string, window: PodBoardWindow): Promise<PlayerDraftEvent[]> {
  const [eventsResp, span] = await Promise.all([
    client()
      .from("public_player_draft_events")
      .select(DRAFT_EVENT_COLUMNS)
      .eq("slug", slug)
      .eq("set_code", window.board)
      .or(PLAYED_EVENTS_FILTER)
      .order("finished_at", { ascending: false, nullsFirst: false }),
    window.season ? seasonSpan(window.season) : Promise.resolve(null),
  ]);
  if (eventsResp.error) throw eventsResp.error;
  const events = (eventsResp.data ?? []).map((r) => adaptDraftEvent(r as unknown as Record<string, unknown>));
  if (!window.season) {
    return events;
  }
  if (!span) {
    return [];
  }
  return events.filter((e) => {
    const date = easternDate(eventDate(e));
    return date >= span.startDate && date <= span.endDate;
  });
}

async function seasonSpan(code: string): Promise<{ startDate: string; endDate: string } | null> {
  const { data, error } = await client()
    .from("public_sets")
    .select("start_date, end_date")
    .eq("code", code)
    .maybeSingle();
  if (error) throw error;
  const row = data as { start_date: string; end_date: string | null } | null;
  return row?.end_date ? { startDate: row.start_date, endDate: row.end_date } : null;
}

function easternDate(iso: string): string {
  if (!iso) {
    return "";
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(iso));
}

// ─── Lifetime (set-agnostic) profile ──────────────────────────────────────

export async function fetchLifetimeProfile(slug: string): Promise<PlayerProfile | null> {
  const cubeBoards = CUBE_VARIANTS.map((v) => cubeBoardCode(v.slug));
  const [headlineResp, podResp, trophiesResp, cubeResp] = await Promise.all([
    client().from("public_player").select("*").eq("slug", slug),
    client().from("public_pod_scoring").select("*").eq("slug", slug),
    client()
      .from("public_self_reported_events")
      .select("*")
      .eq("slug", slug)
      .order("reported_at", { ascending: false }),
    client().from("public_cube_season_breakdown").select("*").eq("slug", slug).in("set_code", cubeBoards),
  ]);
  if (headlineResp.error) throw headlineResp.error;
  if (podResp.error) throw podResp.error;
  if (trophiesResp.error) throw trophiesResp.error;
  if (cubeResp.error) throw cubeResp.error;

  const headlineRows = (headlineResp.data ?? []) as Record<string, unknown>[];
  const podRows = (podResp.data ?? []) as Record<string, unknown>[];
  const trophyRows = (trophiesResp.data ?? []) as Record<string, unknown>[];
  if (headlineRows.length === 0 && podRows.length === 0 && trophyRows.length === 0) return null;

  const num = (r: Record<string, unknown>, k: string) => (r[k] as number) ?? 0;
  const bySet = new Map<string, SetPlayed>();
  const bump = (code: string, f: (c: SetPlayed) => SetPlayed) => {
    if (!code) return;
    const cur = bySet.get(code) ?? { setCode: code, events: 0, wins: 0, losses: 0, trophies: 0 };
    bySet.set(code, f(cur));
  };

  let events = 0;
  let wins = 0;
  let losses = 0;
  let trophies17 = 0;
  let lastCalculatedAt = "";
  for (const r of headlineRows) {
    const e = num(r, "events");
    const w = num(r, "wins");
    const l = num(r, "losses");
    const t = num(r, "trophies");
    events += e;
    wins += w;
    losses += l;
    trophies17 += t;
    const calc = (r.last_calculated_at as string) ?? "";
    if (calc > lastCalculatedAt) lastCalculatedAt = calc;
    if (r.set_code === CUBE_BASE) continue;
    bump(r.set_code as string, (c) => ({
      ...c,
      events: c.events + e,
      wins: c.wins + w,
      losses: c.losses + l,
      trophies: c.trophies + t,
    }));
  }
  for (const r of (cubeResp.data ?? []) as Record<string, unknown>[]) {
    const e = num(r, "events");
    const w = num(r, "wins");
    const l = num(r, "losses");
    const t = num(r, "trophies");
    bump(r.set_code as string, (c) => ({
      ...c,
      events: c.events + e,
      wins: c.wins + w,
      losses: c.losses + l,
      trophies: c.trophies + t,
    }));
  }
  let podTrophies = 0;
  for (const r of podRows) {
    const e = num(r, "events");
    const w = num(r, "wins");
    const l = num(r, "losses");
    const t = num(r, "trophies");
    events += e;
    wins += w;
    losses += l;
    podTrophies += t;
    bump(r.set_code as string, (c) => ({
      ...c,
      events: c.events + e,
      wins: c.wins + w,
      losses: c.losses + l,
      trophies: c.trophies + t,
    }));
  }
  for (const r of trophyRows) {
    if ((r.is_trophy as boolean) ?? true) {
      bump((r.set_code as string) || "", (c) => ({ ...c, trophies: c.trophies + 1 }));
    }
  }

  const setsPlayed = [...bySet.values()].sort((a, b) => b.trophies - a.trophies || b.events - a.events);
  const identity = headlineRows[0] ?? podRows[0] ?? trophyRows[0];
  return {
    slug,
    displayName: (identity.display_name as string) ?? slug,
    avatarUrl: (identity.avatar_url as string | null) ?? null,
    setCode: "",
    rank: 0,
    score: 0,
    trophies: trophies17 + podTrophies,
    events,
    wins,
    losses,
    linked17lands: headlineRows.length > 0,
    lastCalculatedAt: lastCalculatedAt || undefined,
    formatBreakdown: [],
    selfReportedEvents: trophyRows.map((r) => adaptSelfReportedEvent(r)),
    lifetime: true,
    setsPlayed,
  };
}

function podOnlyHeadline(slug: string, setCode: string, pod: Record<string, unknown>): LeaderboardRow {
  return {
    setCode,
    slug,
    displayName: (pod.display_name as string | null) ?? slug,
    avatarUrl: (pod.avatar_url as string | null) ?? null,
    rank: 0,
    score: 0,
    trophies: 0,
    events: (pod.events as number) ?? 0,
    wins: (pod.wins as number) ?? 0,
    losses: (pod.losses as number) ?? 0,
    lastCalculatedAt: "",
  };
}

// A player whose only footprint is self-reported trophies — no 17lands stats, no pods. Their
// profile still renders so the trophy-case band has a home.
function trophyOnlyHeadline(slug: string, setCode: string, trophy: Record<string, unknown>): LeaderboardRow {
  return {
    setCode,
    slug,
    displayName: (trophy.display_name as string | null) ?? slug,
    avatarUrl: (trophy.avatar_url as string | null) ?? null,
    rank: 0,
    score: 0,
    trophies: 0,
    events: 0,
    wins: 0,
    losses: 0,
    lastCalculatedAt: "",
  };
}

// ─── public_player (identity, set-independent) ─────────────────────────────

// The logged-in user carries only their Discord id; the player slug lives in the DB.
// discord_id is already embedded in the public avatar_url, so match on it to recover
// the slug. Players on a default Discord avatar have a null avatar_url and won't resolve.
export async function fetchPlayerSlugByDiscordId(discordId: string): Promise<string | null> {
  const own = await client().from("public_my_player").select("slug").limit(1).maybeSingle();
  if (!own.error && own.data) {
    return (own.data as { slug: string }).slug;
  }
  const { data, error } = await client()
    .from("public_player")
    .select("slug")
    .ilike("avatar_url", `%/avatars/${discordId}/%`)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as { slug?: string } | null)?.slug ?? null;
}

export async function fetchPlayerIdentity(slug: string): Promise<PlayerIdentity | null> {
  for (const view of IDENTITY_VIEWS) {
    const { data, error } = await client()
      .from(view)
      .select("slug, display_name, avatar_url")
      .eq("slug", slug)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (data) {
      const row = data as Record<string, unknown>;
      return {
        slug: row.slug as string,
        displayName: row.display_name as string,
        avatarUrl: (row.avatar_url as string | null) ?? null,
      };
    }
  }
  return null;
}

// ─── public_player_draft_events ────────────────────────────────────────────

const DRAFT_EVENT_COLUMNS =
  "slug, set_code, event_id, format, expansion, wins, losses, is_trophy, colors, started_at, finished_at, seventeenlands_event_id, external_url, event_name, pod_event_slug, end_rank";

const PLAYED_EVENTS_FILTER = "format.neq.PodDraft,wins.gt.0,losses.gt.0";

export async function fetchPlayerDraftEvents(slug: string, setCode: string): Promise<PlayerDraftEvent[]> {
  const podWindow = podBoardWindowFor(setCode);
  if (podWindow) return fetchPodBoardDraftEvents(slug, podWindow);
  const { data, error } = await client()
    .from(eventsViewFor(setCode))
    .select(DRAFT_EVENT_COLUMNS)
    .eq("slug", slug)
    .eq("set_code", setCode)
    .or(PLAYED_EVENTS_FILTER)
    .order("finished_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data ?? []).map((r) => adaptDraftEvent(r as unknown as Record<string, unknown>));
}

export const LIFETIME_EVENTS_PAGE = 100;

function lifetimeColorPattern(colorsFilter: string): string | null {
  if (colorsFilter === "ALL") return null;
  if (colorsFilter === MULTI) return "^[WUBRG]{3,}";
  return `^${colorsFilter}[a-z]*$`;
}

export async function fetchLifetimeDraftEvents(
  slug: string,
  offset = 0,
  limit = LIFETIME_EVENTS_PAGE,
  formatFilter = "ALL",
  colorsFilter = "ALL",
  seasonStart?: string,
  seasonEndExclusive?: string,
): Promise<PlayerDraftEvent[]> {
  let query = client()
    .from("public_player_draft_events")
    .select(DRAFT_EVENT_COLUMNS)
    .eq("slug", slug)
    .or(PLAYED_EVENTS_FILTER);
  if (formatFilter !== "ALL") {
    const raw = FORMAT_RAW_GROUPS[formatFilter];
    query = raw && raw.length > 0 ? query.in("format", raw) : query.ilike("format", `%${formatFilter}%`);
  }
  const colorPattern = lifetimeColorPattern(colorsFilter);
  if (colorPattern) {
    query = query.filter("colors", "match", colorPattern);
  }
  if (seasonStart) {
    query = query.gte("finished_at", seasonStart);
  }
  if (seasonEndExclusive) {
    query = query.lt("finished_at", seasonEndExclusive);
  }
  const { data, error } = await query
    .order("finished_at", { ascending: false, nullsFirst: false })
    .order("event_id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) throw error;
  return (data ?? []).map((r) => adaptDraftEvent(r as unknown as Record<string, unknown>));
}

export async function fetchSelfReportedEventsBetween(
  slug: string,
  start: string,
  endExclusive: string,
): Promise<SelfReportedEvent[]> {
  const { data, error } = await client()
    .from("public_self_reported_events")
    .select("*")
    .eq("slug", slug)
    .gte("reported_at", start)
    .lt("reported_at", endExclusive);
  if (error) throw error;
  return (data ?? []).map((r) => adaptSelfReportedEvent(r));
}

export async function fetchLifetimeStats(
  slug: string,
  formatFilter = "ALL",
  colorsFilter = "ALL",
  seasonStart?: string,
  seasonEndExclusive?: string,
): Promise<LifetimeEventStats> {
  const raw = formatFilter !== "ALL" ? FORMAT_RAW_GROUPS[formatFilter] : undefined;
  const { data, error } = await client().rpc("public_lifetime_event_stats", {
    p_slug: slug,
    p_formats: raw && raw.length > 0 ? raw : null,
    p_format_like: formatFilter !== "ALL" && !(raw && raw.length > 0) ? formatFilter : null,
    p_color_pattern: lifetimeColorPattern(colorsFilter),
    p_start: seasonStart ?? null,
    p_end_exclusive: seasonEndExclusive ?? null,
  });
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as LifetimeEventStats | undefined;
  return row ?? { events: 0, wins: 0, losses: 0, trophies: 0 };
}

// ─── public_recent_trophies ────────────────────────────────────────────────

// Both public_recent_trophies and public_cube_season_events carry these; selecting
// them by name keeps the wider season-events row from shipping unused columns.
const RECENT_TROPHY_COLUMNS =
  "set_code, slug, display_name, avatar_url, format, colors, wins, losses, finished_at, seventeenlands_event_id, end_rank";

export async function fetchRecentTrophies(setCode: string, limit = 8): Promise<RecentTrophy[]> {
  // public_recent_trophies is already is_trophy-only; the season events view is
  // the full event log, so it needs the explicit trophy filter.
  let query = client()
    .from(isCubeSeasonCode(setCode) ? "public_cube_season_events" : "public_recent_trophies")
    .select(RECENT_TROPHY_COLUMNS)
    .eq("set_code", setCode);
  if (isCubeSeasonCode(setCode)) query = query.eq("is_trophy", true);
  const { data, error } = await query.order("finished_at", { ascending: false, nullsFirst: false }).limit(limit);
  if (error) throw error;
  return (data ?? []).map((r) => adaptRecentTrophy(r as Record<string, unknown>));
}

// Server-side format filter so the sidebar can rebuild Top Colors and Recent
// Trophies from a single dataset when the user picks a format. LCQ has compound
// raw labels; other formats substring-match (mirrors matchesFormatFilter).
export async function fetchFormatRecentTrophies(setCode: string, format: string): Promise<RecentTrophy[]> {
  if (format === "Pod") return fetchPodRecentTrophies(setCode);
  if (format === "LCQ") return fetchLcqRecentTrophiesAndWins(setCode);
  return fetchTrophyPool(setCode, format);
}

// Full trophy pool of a set, so the sidebar can rebuild Top Colors and Recent
// Trophies client-side when the rank filter is active.
export async function fetchAllRecentTrophies(setCode: string): Promise<RecentTrophy[]> {
  return fetchTrophyPool(setCode);
}

async function fetchTrophyPool(setCode: string, format?: string): Promise<RecentTrophy[]> {
  const group = format ? FORMAT_RAW_GROUPS[format] : null;
  const season = isCubeSeasonCode(setCode);
  const view = season ? "public_cube_season_events" : "public_recent_trophies";

  const all: RecentTrophy[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let q = client()
      .from(view)
      .select(RECENT_TROPHY_COLUMNS)
      .eq("set_code", setCode)
      .order("finished_at", { ascending: false, nullsFirst: false })
      .range(from, from + pageSize - 1);
    if (season) q = q.eq("is_trophy", true);
    if (format) q = group ? q.in("format", group) : q.ilike("format", `%${format}%`);
    const { data, error } = await q;
    if (error) throw error;
    const batch = (data ?? []) as Array<Record<string, unknown>>;
    for (const row of batch) all.push(adaptRecentTrophy(row));
    if (batch.length < pageSize) break;
  }
  return all;
}

function adaptRecentTrophy(row: Record<string, unknown>): RecentTrophy {
  return {
    setCode: row.set_code as string,
    slug: row.slug as string,
    displayName: row.display_name as string,
    avatarUrl: (row.avatar_url ?? null) as string | null,
    seventeenlandsEventId: (row.seventeenlands_event_id ?? null) as string | null,
    format: row.format as string,
    colors: row.colors as string,
    wins: row.wins as number,
    losses: row.losses as number,
    finishedAt: row.finished_at as string,
    isTrophy: true,
    endRank: (row.end_rank ?? null) as string | null,
  };
}

// Day 1 trophies plus finished Day 2 runs — Day 2 pays cash without
// necessarily minting a trophy, and in-progress runs stay hidden.
async function fetchLcqRecentTrophiesAndWins(setCode: string): Promise<RecentTrophy[]> {
  const group = FORMAT_RAW_GROUPS.LCQ;
  const [trophiesResp, d2Resp, metaResp] = await Promise.all([
    client().from("public_recent_trophies").select("*").eq("set_code", setCode).in("format", group),
    client()
      .from("public_player_draft_events")
      .select("slug, seventeenlands_event_id, format, colors, wins, losses, finished_at, is_trophy")
      .eq("set_code", setCode)
      .in("format", LCQ_DRAFT_2_FORMATS),
    client().from("public_leaderboard").select("slug, display_name, avatar_url").eq("set_code", setCode),
  ]);
  if (trophiesResp.error) throw trophiesResp.error;
  if (d2Resp.error) throw d2Resp.error;
  if (metaResp.error) throw metaResp.error;

  const metaBySlug = new Map<string, Record<string, unknown>>();
  for (const m of (metaResp.data ?? []) as Array<Record<string, unknown>>) {
    metaBySlug.set(m.slug as string, m);
  }

  const rows = ((trophiesResp.data ?? []) as Array<Record<string, unknown>>).map(adaptRecentTrophy);
  const seen = new Set(rows.map((r) => r.seventeenlandsEventId).filter(Boolean));
  for (const raw of (d2Resp.data ?? []) as Array<Record<string, unknown>>) {
    const eventId = (raw.seventeenlands_event_id ?? null) as string | null;
    if (eventId && seen.has(eventId)) continue;
    const isTrophy = Boolean(raw.is_trophy);
    const losses = (raw.losses as number) ?? 0;
    if (!isTrophy && losses < 2) continue;
    const slug = raw.slug as string;
    const m = metaBySlug.get(slug);
    rows.push({
      setCode,
      slug,
      displayName: (m?.display_name as string) ?? slug,
      avatarUrl: (m?.avatar_url as string | null) ?? null,
      seventeenlandsEventId: eventId,
      format: raw.format as string,
      colors: (raw.colors as string) ?? "",
      wins: (raw.wins as number) ?? 0,
      losses,
      finishedAt: (raw.finished_at as string) ?? "",
      isTrophy,
    });
  }
  return rows.sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : a.finishedAt > b.finishedAt ? -1 : 0));
}

export async function fetchPodEvents(setCode: string): Promise<PodEventSummary[]> {
  const { data, error } = await client()
    .from("public_pod_draft_events")
    .select("*")
    .eq("set_code", setCode)
    .order("event_time", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => adaptPodEvent(r as Record<string, unknown>));
}

export async function fetchAllPodEvents(): Promise<PodEventSummary[]> {
  const rows = await pagedRows<Record<string, unknown>>((from, to) =>
    client()
      .from("public_pod_draft_events")
      .select("*")
      .order("event_time", { ascending: false })
      .order("event_id")
      .range(from, to),
  );
  return rows.map((r) => adaptPodEvent(r));
}

export async function fetchFormatBreakdowns(setCode: string, slugs: string[]): Promise<PlayerFormatBreakdown[]> {
  if (slugs.length === 0) {
    return [];
  }
  const [breakdownResp, podResp] = await Promise.all([
    client().from("public_player_format_breakdown").select("*").eq("set_code", setCode).in("slug", slugs),
    client().from("public_pod_scoring").select("*").eq("set_code", setCode).in("slug", slugs),
  ]);
  if (breakdownResp.error) throw breakdownResp.error;
  if (podResp.error) throw podResp.error;
  const rows = (breakdownResp.data ?? []).map((r) => adaptFormatBreakdown(r as Record<string, unknown>));
  const podRows = (podResp.data ?? []) as Record<string, unknown>[];
  return slugs.flatMap((slug) => {
    const podRow = podRows.find((row) => row.slug === slug);
    return scoredBreakdown(
      rows.filter((row) => row.slug === slug),
      podRow ? podBreakdownRow(setCode, slug, podRow) : null,
    );
  });
}

export async function fetchPlayersDraftEvents(setCode: string, slugs: string[]): Promise<PlayerDraftEvent[]> {
  if (slugs.length === 0) {
    return [];
  }
  const rows = await pagedRows<Record<string, unknown>>((from, to) =>
    client()
      .from(eventsViewFor(setCode))
      .select(DRAFT_EVENT_COLUMNS)
      .eq("set_code", setCode)
      .in("slug", slugs)
      .range(from, to),
  );
  return rows.map((row) => adaptDraftEvent(row));
}

export async function fetchChampionshipEvents(): Promise<PodEventSummary[]> {
  const { data, error } = await client()
    .from("public_pod_draft_events")
    .select("*")
    .or(`name.ilike.%championship%,event_id.in.(${specialChampionshipIds})`)
    .order("event_time", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => adaptPodEvent(r as Record<string, unknown>));
}

const specialChampionshipIds = [...SPECIAL_CHAMPIONSHIP_EVENT_IDS].join(",");

export async function fetchChampionshipSeeds(setCode: string): Promise<PodChampionshipSeedRow[]> {
  const { data, error } = await client()
    .from("public_pod_championship_seeds")
    .select("*")
    .eq("set_code", setCode)
    .order("rank");
  if (error) throw error;
  return (data ?? []).map((r) => adaptChampionshipSeed(r as Record<string, unknown>));
}

export async function fetchChampionshipLinks(): Promise<PodChampionshipLinksRow[]> {
  const { data, error } = await client().from("public_pod_championships").select("*");
  if (error) throw error;
  const championships = (data ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    return {
      eventId: row.event_id as string,
      setCode: row.set_code as string,
      threadId: (row.thread_id ?? null) as string | null,
      vodUrl: (row.vod_url ?? null) as string | null,
    };
  });
  return [...championships, ...specialChampionshipLinks()];
}

export async function fetchChampionshipRsvps(eventId: string): Promise<PodChampionshipRsvpRow[]> {
  const { data, error } = await client().from("public_pod_championship_rsvps").select("*").eq("event_id", eventId);
  if (error) throw error;
  return (data ?? []).map((r) => adaptChampionshipRsvp(r as Record<string, unknown>));
}

export async function fetchPodEventParticipants(eventId: string): Promise<PodEventParticipantRow[]> {
  const { data, error } = await client()
    .from("public_pod_draft_event_participants")
    .select("*")
    .eq("event_id", eventId);
  if (error) throw error;
  return (data ?? []).map((r) => adaptPodEventParticipant(r as Record<string, unknown>));
}

export async function fetchPodEventsParticipants(eventIds: string[]): Promise<PodEventParticipantRow[]> {
  if (eventIds.length === 0) {
    return [];
  }
  const rows = await inChunks(eventIds, 50, (chunk) =>
    client().from("public_pod_draft_event_participants").select("*").in("event_id", chunk),
  );
  return rows.map((r) => adaptPodEventParticipant(r as Record<string, unknown>));
}

export async function fetchPodDraftArtifact(eventId: string): Promise<PodDraftArtifact | null> {
  const { data, error } = await client()
    .from("public_pod_draft_log")
    .select("draft_log")
    .eq("event_id", eventId)
    .limit(1);
  if (error) throw error;
  return (data?.[0]?.draft_log ?? null) as PodDraftArtifact | null;
}

export async function fetchPodEventBySlug(slug: string): Promise<PodEventSummary | null> {
  const { data, error } = await client().from("public_pod_draft_events").select("*").eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return adaptPodEvent(data as Record<string, unknown>);
}

export async function fetchPodEventMatches(eventId: string): Promise<PodEventMatchRow[]> {
  const { data, error } = await client()
    .from("public_pod_draft_event_matches")
    .select("*")
    .eq("event_id", eventId)
    .order("round", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => adaptPodEventMatch(r as Record<string, unknown>));
}

export async function fetchPodEventsBySlugs(slugs: string[]): Promise<PodEventSummary[]> {
  if (slugs.length === 0) {
    return [];
  }
  const rows = await inChunks(slugs, 100, (chunk) =>
    client().from("public_pod_draft_events").select("*").in("slug", chunk),
  );
  return rows.map((r) => adaptPodEvent(r as Record<string, unknown>));
}

export async function fetchPodEventIdsOfPlayer(slug: string): Promise<string[]> {
  const { data, error } = await client()
    .from("public_pod_draft_event_participants")
    .select("event_id")
    .eq("player_slug", slug);
  if (error) throw error;
  return (data ?? []).map((row) => row.event_id as string);
}

export async function fetchPodEventsByIds(eventIds: string[]): Promise<PodEventSummary[]> {
  if (eventIds.length === 0) {
    return [];
  }
  const rows = await inChunks(eventIds, 50, (chunk) =>
    client().from("public_pod_draft_events").select("*").in("event_id", chunk),
  );
  return rows.map((r) => adaptPodEvent(r as Record<string, unknown>));
}

export async function fetchPodEventsMatches(eventIds: string[]): Promise<PodEventMatchRow[]> {
  if (eventIds.length === 0) {
    return [];
  }
  const rows = await inChunks(eventIds, 30, (chunk) =>
    client().from("public_pod_draft_event_matches").select("*").in("event_id", chunk),
  );
  return rows.map((r) => adaptPodEventMatch(r as Record<string, unknown>));
}

export async function fetchPodEventReplays(eventId: string): Promise<PodEventReplayRow[]> {
  const { data, error } = await client()
    .from("public_pod_draft_replays")
    .select("*")
    .eq("event_id", eventId)
    .order("game_time", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((r) => adaptPodEventReplay(r as Record<string, unknown>));
}

interface PodParticipantParsed {
  eventId: string;
  finishedAt: string;
  slug: string | null;
  displayName: string;
  avatarUrl: string | null;
  deckColors: string | null;
  scoresPoints: boolean;
  wins: number;
  losses: number;
}

function parseRecord(record: string | null | undefined): { wins: number; losses: number } {
  const [w, l] = (record ?? "").split("-");
  return { wins: parseInt(w || "0", 10) || 0, losses: parseInt(l || "0", 10) || 0 };
}

async function fetchPodParticipantsForSet(setCode: string): Promise<PodParticipantParsed[]> {
  const eventsResp = await client()
    .from("public_pod_draft_events")
    .select("*")
    .eq("set_code", setCode);
  if (eventsResp.error) throw eventsResp.error;
  const eventById = new Map<string, PodEventSummary>();
  for (const row of eventsResp.data ?? []) {
    const event = adaptPodEvent(row as Record<string, unknown>);
    if (event.kind !== "mock" && event.isFinalized) {
      eventById.set(event.eventId, event);
    }
  }
  if (eventById.size === 0) return [];

  const participants = await podParticipantsForEvents(Array.from(eventById.keys()));
  return participants
    .filter((r) => r.record != null)
    .map((r) => {
      const slug = (r.player_slug as string | null) ?? null;
      const event = eventById.get(r.event_id as string);
      return {
        eventId: r.event_id as string,
        finishedAt: event?.eventTime ?? "",
        scoresPoints: event ? scoresPodPoints(event) : false,
        slug,
        displayName: (r.player_display_name as string | null) ?? slug ?? "",
        avatarUrl: (r.avatar_url as string | null) ?? null,
        deckColors: (r.deck_colors as string | null) ?? null,
        ...parseRecord(r.record as string | null),
      };
    });
}

async function fetchPodRecentTrophies(setCode: string): Promise<RecentTrophy[]> {
  const parts = await fetchPodParticipantsForSet(setCode);
  return parts
    .filter((p) => p.wins >= POD_TROPHY_WINS && p.slug)
    .map((p) => ({
      setCode,
      slug: p.slug!,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl,
      seventeenlandsEventId: null,
      format: "PodDraft",
      colors: p.deckColors ?? "",
      wins: p.wins,
      losses: p.losses,
      finishedAt: p.finishedAt,
    }))
    .sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : a.finishedAt > b.finishedAt ? -1 : 0));
}

async function fetchPodColorsLeaderboard(
  setCode: string,
  colorsFilter: string,
  otherCombos: string[] | null,
): Promise<ColorsLeaderboardRow[]> {
  const parts = await fetchPodParticipantsForSet(setCode);
  const cube = isCubeCode(setCode);
  const otherSet = otherCombos ? new Set(otherCombos) : null;
  const colorMatches = (deckColors: string | null): boolean => {
    if (!deckColors) return false;
    if (colorsFilter === MULTI) return isSoup(deckColors, cube);
    if (colorsFilter === OTHER) {
      if (isSoup(deckColors, cube)) return false;
      return otherSet ? otherSet.has(colorsOf(deckColors)) : false;
    }
    return colorsOf(deckColors) === colorsFilter;
  };

  interface Agg {
    displayName: string;
    avatarUrl: string | null;
    events: number;
    wins: number;
    losses: number;
    trophies: number;
    lastFinishedAt: string;
  }
  const perSlug = new Map<string, Agg>();
  for (const p of parts) {
    if (!p.slug || !p.scoresPoints || !colorMatches(p.deckColors)) continue;
    let agg = perSlug.get(p.slug);
    if (!agg) {
      agg = {
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        events: 0,
        wins: 0,
        losses: 0,
        trophies: 0,
        lastFinishedAt: "",
      };
      perSlug.set(p.slug, agg);
    }
    agg.events += 1;
    agg.wins += p.wins;
    agg.losses += p.losses;
    if (p.wins >= POD_TROPHY_WINS) agg.trophies += 1;
    if (p.finishedAt > agg.lastFinishedAt) agg.lastFinishedAt = p.finishedAt;
  }

  return Array.from(perSlug.entries())
    .map(([slug, a]) => ({
      setCode,
      colors: colorsFilter,
      slug,
      displayName: a.displayName,
      avatarUrl: a.avatarUrl,
      rank: 0,
      score: 0,
      trophies: a.trophies,
      events: a.events,
      wins: a.wins,
      losses: a.losses,
      lastCalculatedAt: a.lastFinishedAt || new Date(0).toISOString(),
    }))
    .sort((a, b) => {
      if (b.trophies !== a.trophies) return b.trophies - a.trophies;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.slug.localeCompare(b.slug);
    })
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export async function fetchPodLeaderboard(setCode: string): Promise<PodLeaderboardRow[]> {
  const { data, error } = await client().from("public_player_pod_stats").select("*").eq("set_code", setCode);
  if (error) throw error;
  return (data ?? [])
    .map((r) => adaptPodLeaderboardRow(r as Record<string, unknown>))
    .sort((a, b) => {
      if (b.trophies !== a.trophies) return b.trophies - a.trophies;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.events - b.events;
    })
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export async function fetchPodSeasonResults(
  startDate: string,
  endDate: string,
  seasonCode: string,
): Promise<PodSeasonResultRow[]> {
  const rows = await podSeasonRows(startDate, endDate, seasonCode, POD_RESULT_EVENT_COLUMNS);
  return podResultsForEvents(rows);
}

const POD_RESULT_EVENT_COLUMNS = "event_id, set_code, event_time, kind";
const POD_RESULT_PARTICIPANT_COLUMNS =
  "event_id, player_slug, player_display_name, avatar_url, record, placement, deck_colors";

// The whole history in two ordered range-paged reads run in parallel, so the pods page holds every scope
// client-side and never chains an events read into a per-event participants read
export async function fetchAllPodResults(): Promise<PodSeasonResultRow[]> {
  const [eventRows, participants] = await Promise.all([
    pagedRows<Record<string, unknown>>((from, to) =>
      client().from("public_pod_draft_events").select(POD_RESULT_EVENT_COLUMNS).order("event_id").range(from, to),
    ),
    pagedRows<Record<string, unknown>>((from, to) =>
      client()
        .from("public_pod_draft_event_participants")
        .select(POD_RESULT_PARTICIPANT_COLUMNS)
        .order("event_id")
        .order("display_name")
        .order("draftmancer_name")
        .order("seat_index")
        .range(from, to),
    ),
  ]);
  return mapParticipantsToResults(participants, eventMapFromRows(eventRows));
}

// The window and the season's own set are separate scans, so a pod in both is returned once
async function podSeasonRows(
  startDate: string,
  endDate: string,
  seasonCode: string,
  columns: string,
): Promise<unknown[]> {
  const windowed = client()
    .from("public_pod_draft_events")
    .select(columns)
    .neq("kind", "mock")
    .gte("event_date", startDate)
    .lte("event_date", endDate);
  const ownSet = client().from("public_pod_draft_events").select(columns).eq("set_code", seasonCode);
  const [windowedResp, ownSetResp] = await Promise.all([windowed, ownSet]);
  if (windowedResp.error) throw windowedResp.error;
  if (ownSetResp.error) throw ownSetResp.error;
  const byId = new Map<string, unknown>();
  for (const row of [...(windowedResp.data ?? []), ...(ownSetResp.data ?? [])] as unknown[]) {
    byId.set((row as { event_id: string }).event_id, row);
  }
  return Array.from(byId.values());
}

// Mock drafts are dropped: they play no rounds, so they carry no record to rank or score
async function podResultsForEvents(rows: unknown[]): Promise<PodSeasonResultRow[]> {
  const eventById = eventMapFromRows(rows);
  if (eventById.size === 0) return [];
  const participants = await podParticipantsForEvents(Array.from(eventById.keys()));
  return mapParticipantsToResults(participants, eventById);
}

function eventMapFromRows(rows: unknown[]): Map<string, { setCode: string; eventTime: string }> {
  const eventById = new Map<string, { setCode: string; eventTime: string }>();
  for (const raw of rows) {
    const row = raw as { event_id: string; set_code: string; event_time: string; kind: string };
    if (row.kind === "mock") continue;
    eventById.set(row.event_id, { setCode: row.set_code, eventTime: row.event_time });
  }
  return eventById;
}

function mapParticipantsToResults(
  participants: Record<string, unknown>[],
  eventById: Map<string, { setCode: string; eventTime: string }>,
): PodSeasonResultRow[] {
  const results: PodSeasonResultRow[] = [];
  for (const r of participants) {
    const slug = (r.player_slug as string | null) ?? null;
    const event = eventById.get(r.event_id as string);
    if (!slug || !event || r.record == null) continue;
    results.push({
      eventId: r.event_id as string,
      setCode: event.setCode,
      eventTime: event.eventTime,
      slug,
      displayName: (r.player_display_name as string | null) ?? slug,
      avatarUrl: (r.avatar_url as string | null) ?? null,
      placement: (r.placement as number | null) ?? null,
      deckColors: (r.deck_colors as string | null) ?? null,
      ...parseRecord(r.record as string | null),
    });
  }
  return results;
}

// Chunked so a whole-history read stays under the per-response row cap without paging an unordered view
const PARTICIPANT_EVENT_CHUNK = 50;

async function podParticipantsForEvents(eventIds: string[]): Promise<Record<string, unknown>[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < eventIds.length; i += PARTICIPANT_EVENT_CHUNK) {
    chunks.push(eventIds.slice(i, i + PARTICIPANT_EVENT_CHUNK));
  }
  const responses = await Promise.all(
    chunks.map((ids) =>
      client().from("public_pod_draft_event_participants").select(POD_RESULT_PARTICIPANT_COLUMNS).in("event_id", ids),
    ),
  );
  const participants: Record<string, unknown>[] = [];
  for (const { data, error } of responses) {
    if (error) throw error;
    participants.push(...((data ?? []) as Record<string, unknown>[]));
  }
  return participants;
}

export async function fetchPodSetCodes(): Promise<PodSetCode[]> {
  const { data, error } = await client()
    .from("public_pod_draft_events")
    .select("set_code, format_label, kind, event_date");
  if (error) throw error;
  const byCode = new Map<string, { label: string | null; events: number; mocks: number; lastEvent: string }>();
  for (const r of data ?? []) {
    const row = r as { set_code: string; format_label: string | null; kind: string; event_date: string };
    const entry = byCode.get(row.set_code) ?? { label: null, events: 0, mocks: 0, lastEvent: "" };
    entry.label = entry.label ?? row.format_label ?? null;
    if (row.kind === "mock") {
      entry.mocks += 1;
    } else {
      entry.events += 1;
      if (row.event_date > entry.lastEvent) entry.lastEvent = row.event_date;
    }
    byCode.set(row.set_code, entry);
  }
  return Array.from(byCode, ([code, entry]) => ({ code, ...entry }));
}

function adaptPodEvent(row: Record<string, unknown>): PodEventSummary {
  return {
    eventId: row.event_id as string,
    slug: row.slug as string,
    name: row.name as string,
    setCode: row.set_code as string,
    kind: row.kind === "mock" ? "mock" : "tournament",
    eventDate: row.event_date as string,
    eventTime: row.event_time as string,
    formatLabel: (row.format_label ?? null) as string | null,
    totalRounds: (row.total_rounds ?? 0) as number,
    championPlayerSlug: (row.champion_player_slug ?? null) as string | null,
    championDisplayName: (row.champion_display_name ?? null) as string | null,
    championAvatarUrl: (row.champion_avatar_url ?? null) as string | null,
    championDeckColors: (row.champion_deck_colors ?? null) as string | null,
    championRecord: (row.champion_record ?? null) as string | null,
    participantCount: (row.participant_count ?? 0) as number,
    isFinalized: (row.is_finalized ?? false) as boolean,
    ordinal: (row.ordinal ?? null) as number | null,
    tableIndex: (row.table_index ?? 1) as number,
    isTeamDraft: (row.is_team_draft ?? false) as boolean,
    closedDecklist: (row.closed_decklist ?? false) as boolean,
    scoresPoints: (row.scores_points ?? true) as boolean,
  };
}

function adaptPodEventParticipant(row: Record<string, unknown>): PodEventParticipantRow {
  return {
    eventId: row.event_id as string,
    displayName: row.display_name as string,
    draftmancerName: (row.draftmancer_name ?? null) as string | null,
    seatIndex: (row.seat_index ?? null) as number | null,
    placement: (row.placement ?? null) as number | null,
    record: (row.record ?? null) as string | null,
    deckColors: (row.deck_colors ?? null) as string | null,
    deckScreenshotUrl: (row.deck_screenshot_url ?? null) as string | null,
    deckScreenshotCaption: (row.deck_screenshot_caption ?? null) as string | null,
    playerSlug: (row.player_slug ?? null) as string | null,
    playerDisplayName: (row.player_display_name ?? null) as string | null,
    avatarUrl: (row.avatar_url ?? null) as string | null,
  };
}

function adaptChampionshipSeed(row: Record<string, unknown>): PodChampionshipSeedRow {
  return {
    eventId: row.event_id as string,
    setCode: row.set_code as string,
    eventTime: row.event_time as string,
    rank: row.rank as number,
    displayName: row.display_name as string,
    playerSlug: (row.player_slug ?? null) as string | null,
    avatarUrl: (row.avatar_url ?? null) as string | null,
    score: Number(row.score ?? 0),
    trophies: (row.trophies ?? null) as number | null,
    wildcard: (row.wildcard ?? false) as boolean,
    frozenAt: row.frozen_at as string,
  };
}

function adaptChampionshipRsvp(row: Record<string, unknown>): PodChampionshipRsvpRow {
  return {
    eventId: row.event_id as string,
    displayName: row.display_name as string,
    playerSlug: (row.player_slug ?? null) as string | null,
    avatarUrl: (row.avatar_url ?? null) as string | null,
    rsvp: row.rsvp as PodChampionshipRsvpRow["rsvp"],
    confirmed: (row.confirmed ?? false) as boolean,
    answeredAt: row.answered_at as string,
  };
}

function adaptPodEventMatch(row: Record<string, unknown>): PodEventMatchRow {
  return {
    eventId: row.event_id as string,
    eventName: row.event_name as string,
    round: row.round as number,
    playerAName: row.player_a_name as string,
    playerBName: row.player_b_name as string,
    winnerName: (row.winner_name ?? null) as string | null,
    score: (row.score ?? null) as string | null,
    reportedAt: (row.reported_at ?? null) as string | null,
  };
}

function adaptPodEventReplay(row: Record<string, unknown>): PodEventReplayRow {
  return {
    eventId: row.event_id as string,
    eventName: row.event_name as string,
    eventDate: row.event_date as string,
    setCode: row.set_code as string,
    playerId: row.player_id as string,
    playerSlug: row.player_slug as string,
    playerDisplayName: row.player_display_name as string,
    gameId: row.game_id as string,
    link: row.link as string,
    gameTime: row.game_time as string,
    won: row.won as boolean,
    turns: (row.turns ?? null) as number | null,
    onPlay: (row.on_play ?? null) as boolean | null,
    inferredRound: (row.inferred_round ?? null) as number | null,
  };
}

function adaptPodLeaderboardRow(row: Record<string, unknown>): PodLeaderboardRow {
  return {
    setCode: row.set_code as string,
    rank: 0,
    slug: row.slug as string,
    displayName: row.display_name as string,
    avatarUrl: (row.avatar_url ?? null) as string | null,
    events: (row.events ?? 0) as number,
    wins: (row.wins ?? 0) as number,
    losses: (row.losses ?? 0) as number,
    trophies: (row.trophies ?? 0) as number,
    lastFinishedAt: (row.last_finished_at ?? null) as string | null,
  };
}

// --- P0P1 contest ---

import type { Card, P0P1BallotRow, P0P1Pick, P0P1PickStat, SlotKey } from "../types/p0p1";
import type {
  FantasyBracketPickRow,
  FantasyEventState,
  FantasyFieldRow,
  FantasyLineupFlagRow,
  FantasyLineupRow,
  FantasyMemberRow,
  FantasyOwnBracketPick,
  FantasyResultRow,
  FantasySavedPick,
} from "../types/fantasy";
import { DEV_AUTH_USER } from "./devAuth";
import type { CardRating, RatingsSnapshot } from "./p0p1Results";

const cardLoaders = import.meta.glob<Card[]>("./fixtures/cards-*.ts", { import: "default" });
const ratingLoaders = import.meta.glob<RatingsSnapshot>("./fixtures/p0p1-ratings-*.ts", { import: "default" });

export async function fetchP0P1Cards(setCode: string): Promise<Card[]> {
  const key = `./fixtures/cards-${setCode.toLowerCase()}.ts`;
  const loader = cardLoaders[key];
  if (!loader) throw new Error(`No card fixture for set ${setCode}`);
  return loader();
}

export async function fetchP0P1Ratings(setCode: string): Promise<RatingsSnapshot | null> {
  const rows = await fetchP0P1RatingsRows(setCode).catch((): P0P1RatingsRow[] => []);
  const latest = rows.find((row) => row.phase === "final") ?? rows.find((row) => row.phase === "midway");
  if (latest) {
    return {
      setCode: latest.set_code,
      phase: latest.phase,
      dateRange: { start: latest.date_start, end: latest.date_end },
      cards: latest.cards,
    };
  }
  const loader = ratingLoaders[`./fixtures/p0p1-ratings-${setCode.toLowerCase()}.ts`];
  return loader ? loader() : null;
}

type P0P1RatingsRow = {
  set_code: string;
  phase: "midway" | "final";
  date_start: string;
  date_end: string;
  cards: CardRating[];
};

async function fetchP0P1RatingsRows(setCode: string): Promise<P0P1RatingsRow[]> {
  return edgeRowsOrDirect(`/api/p0p1-ratings/${setCode.toUpperCase()}`, () => fetchP0P1RatingsRowsDirect(setCode));
}

async function fetchP0P1RatingsRowsDirect(setCode: string): Promise<P0P1RatingsRow[]> {
  const { data, error } = await client()
    .from("public_p0p1_ratings")
    .select("set_code, phase, date_start, date_end, cards")
    .eq("set_code", setCode.toUpperCase());
  if (error) {
    throw error;
  }
  return data as P0P1RatingsRow[];
}

export async function fetchFantasyLineup(eventCode: string): Promise<FantasySavedPick[]> {
  const { data, error } = await client()
    .from("fantasy_picks")
    .select("slot, player_id, from_round")
    .eq("event_code", eventCode);
  if (error) throw error;
  return (data ?? []).map((r) => ({ slot: r.slot, playerId: r.player_id, fromRound: r.from_round }));
}

export async function fetchFantasyEventState(eventCode: string): Promise<FantasyEventState | null> {
  const { data, error } = await client()
    .from("public_fantasy_event_state")
    .select("*")
    .eq("event_code", eventCode)
    .limit(1);
  if (error) throw error;
  const row = data?.[0];
  if (!row) {
    return null;
  }
  return {
    revealedThroughRound: row.revealed_through_round,
    completedThroughRound: row.completed_through_round,
    picksLockAt: row.picks_lock_at,
    dayTwoStartedAt: row.day_two_started_at,
    bracketLockAt: row.bracket_lock_at,
    top8StartedAt: row.top8_started_at,
  };
}

export async function fetchFantasyField(eventCode: string): Promise<FantasyFieldRow[]> {
  const rows = await pagedRows((from, to) =>
    client().from("public_fantasy_players").select("*").eq("event_code", eventCode).order("id").range(from, to),
  );
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    firstName: r.first_name,
    lastName: r.last_name,
    shortName: r.short_name,
    country: r.country,
    countryCode: r.country_code,
    sources: r.sources ?? [],
    photoUrl: r.photo_url,
    deckName: r.deck_name,
    decklistId: r.decklist_id,
  }));
}

export async function fetchFantasyResults(eventCode: string): Promise<FantasyResultRow[]> {
  const rows = await pagedRows((from, to) =>
    client()
      .from("public_fantasy_results")
      .select("*")
      .eq("event_code", eventCode)
      .order("round_number")
      .order("player_id")
      .range(from, to),
  );
  return rows.map((r) => ({
    round: r.round_number,
    playerId: r.player_id,
    opponentId: r.opponent_id,
    stage: r.stage,
    result: r.result,
    gameWins: r.game_wins,
    gameLosses: r.game_losses,
    gameDraws: r.game_draws,
    isBye: r.is_bye,
    bracketPosition: r.bracket_position,
  }));
}

export async function fetchFantasyMembers(eventCode: string): Promise<FantasyMemberRow[]> {
  const rows = await pagedRows((from, to) =>
    client()
      .from("public_fantasy_standings")
      .select("member_key, is_me, name, avatar_url, rank, joined_at")
      .eq("event_code", eventCode)
      .order("rank")
      .range(from, to),
  );
  return rows.map((r) => ({
    memberKey: r.member_key,
    isMe: r.is_me,
    name: r.name,
    avatarUrl: r.avatar_url,
    rank: r.rank,
    joinedAt: r.joined_at,
  }));
}

export async function fetchFantasyLineups(eventCode: string): Promise<FantasyLineupRow[]> {
  const rows = await pagedRows((from, to) =>
    client()
      .from("public_fantasy_lineups")
      .select("member_key, is_me, slot, from_round, player_id")
      .eq("event_code", eventCode)
      .range(from, to),
  );
  return rows.map((r) => ({
    memberKey: r.member_key,
    isMe: r.is_me,
    slot: r.slot,
    fromRound: r.from_round,
    playerId: r.player_id,
  }));
}

export async function fetchFantasyLineupFlags(eventCode: string): Promise<FantasyLineupFlagRow[]> {
  const rows = await pagedRows((from, to) =>
    client()
      .from("public_fantasy_lineup_flags")
      .select("member_key, slot, country_code")
      .eq("event_code", eventCode)
      .range(from, to),
  );
  return rows.map((r) => ({ memberKey: r.member_key, slot: r.slot, countryCode: r.country_code }));
}

export async function fetchFantasyBracketPicks(eventCode: string): Promise<FantasyBracketPickRow[]> {
  const rows = await pagedRows((from, to) =>
    client()
      .from("public_fantasy_bracket_picks")
      .select("member_key, is_me, position, winner_id, games")
      .eq("event_code", eventCode)
      .range(from, to),
  );
  return rows.map((r) => ({
    memberKey: r.member_key,
    isMe: r.is_me,
    position: r.position,
    winnerId: r.winner_id,
    games: r.games,
  }));
}

export async function fetchFantasyOwnBracket(eventCode: string): Promise<FantasyOwnBracketPick[]> {
  const { data, error } = await client()
    .from("fantasy_bracket_picks")
    .select("position, winner_id, games")
    .eq("event_code", eventCode);
  if (error) throw error;
  return (data ?? []).map((r) => ({ position: r.position, winnerId: r.winner_id, games: r.games }));
}

export async function saveFantasyBracketPick(eventCode: string, pick: FantasyOwnBracketPick): Promise<void> {
  const userId = await signedInUserId();
  const { error } = await client().from("fantasy_bracket_picks").upsert(
    {
      user_id: userId,
      event_code: eventCode,
      position: pick.position,
      winner_id: pick.winnerId,
      games: pick.games,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,event_code,position" },
  );
  if (error) throw error;
}

export async function deleteFantasyBracketPick(eventCode: string, position: string): Promise<void> {
  const { error } = await client()
    .from("fantasy_bracket_picks")
    .delete()
    .eq("event_code", eventCode)
    .eq("position", position);
  if (error) throw error;
}

export async function saveFantasyPick(
  eventCode: string,
  slot: string,
  playerId: number,
  fromRound: number,
): Promise<void> {
  const userId = await signedInUserId();
  const { error } = await client().from("fantasy_picks").upsert(
    {
      user_id: userId,
      event_code: eventCode,
      slot,
      from_round: fromRound,
      player_id: playerId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,event_code,slot,from_round" },
  );
  if (error) throw error;
}

export async function deleteFantasyPick(eventCode: string, slot: string, fromRound: number): Promise<void> {
  const { error } = await client()
    .from("fantasy_picks")
    .delete()
    .eq("event_code", eventCode)
    .eq("slot", slot)
    .eq("from_round", fromRound);
  if (error) throw error;
}

export async function fetchP0P1Picks(setCode: string): Promise<P0P1Pick[]> {
  const { data, error } = await client()
    .from("p0p1_entries")
    .select("slot, card_name, updated_at")
    .eq("set_code", setCode);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    slot: r.slot as SlotKey,
    cardName: r.card_name,
    lastUpdated: r.updated_at,
  }));
}

export async function upsertP0P1Pick(setCode: string, slot: SlotKey, cardName: string): Promise<void> {
  const userId = await signedInUserId();
  const { error } = await client()
    .from("p0p1_entries")
    .upsert(
      { user_id: userId, set_code: setCode, slot, card_name: cardName, updated_at: new Date().toISOString() },
      { onConflict: "user_id,set_code,slot" },
    );
  if (error) throw error;
}

async function signedInUserId(): Promise<string> {
  const userId = DEV_AUTH_USER?.id ?? (await client().auth.getSession()).data.session?.user.id;
  if (!userId) throw new Error("Not authenticated");
  return userId;
}

export async function deleteAllP0P1Picks(setCode: string): Promise<void> {
  const { error } = await client().from("p0p1_entries").delete().eq("set_code", setCode);
  if (error) throw error;
}

const BALLOT_PAGE_SIZE = 1000;
const BALLOT_PAGE_BATCH = 2;

async function fetchBallotPage(setCode: string, offset: number) {
  const { data, error } = await client()
    .from("public_p0p1_ballots")
    .select("*")
    .eq("set_code", setCode)
    .order("ballot_id", { ascending: true })
    .order("slot", { ascending: true })
    .range(offset, offset + BALLOT_PAGE_SIZE - 1);
  if (error) throw error;
  return data ?? [];
}

export async function fetchP0P1Ballots(setCode: string): Promise<P0P1BallotRow[]> {
  const rows: P0P1BallotRow[] = [];
  for (let base = 0; ; base += BALLOT_PAGE_SIZE * BALLOT_PAGE_BATCH) {
    const offsets = Array.from({ length: BALLOT_PAGE_BATCH }, (_, i) => base + i * BALLOT_PAGE_SIZE);
    const pages = await Promise.all(offsets.map((offset) => fetchBallotPage(setCode, offset)));
    let reachedEnd = false;
    for (const page of pages) {
      for (const r of page) {
        rows.push({
          setCode: r.set_code as string,
          ballotId: r.ballot_id as number,
          name: r.name as string,
          avatarUrl: r.avatar_url as string | null,
          slot: r.slot as SlotKey,
          cardName: r.card_name as string,
        });
      }
      if (page.length < BALLOT_PAGE_SIZE) reachedEnd = true;
    }
    if (reachedEnd) break;
  }
  return rows;
}

export async function fetchP0P1PickStats(setCode: string): Promise<P0P1PickStat[]> {
  const { data, error } = await client().from("public_p0p1_pick_stats").select("*").eq("set_code", setCode);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    setCode: r.set_code as string,
    slot: r.slot as SlotKey,
    cardName: r.card_name as string,
    pickCount: r.pick_count as number,
    pickPct: Number(r.pick_pct),
  }));
}

export const initialAuthUser = null;
