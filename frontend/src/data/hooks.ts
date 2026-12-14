// Hook layer (spec §3) — abstracts the data source from components.
//
// Components import `useLeaderboard`, `usePlayerProfile`, etc; they never see
// fetch logic, fixtures, or supabase. Wired through TanStack Query so caching
// keys, stale-time, and idle prefetch sit in one place.

import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import {
  fetchAllRecentTrophies,
  fetchAvailableFormats,
  fetchColorsLeaderboard,
  fetchColorsSummary,
  fetchCubeSeasons,
  fetchPodCardStats,
  fetchPodArchetypes,
  fetchAllPodArchetypes,
  fetchPodCardDecks,
  fetchPodDeckCards,
  fetchP0P1Cards,
  fetchP0P1Ballots,
  fetchP0P1PickStats,
  fetchP0P1Picks,
  fetchFormatColorsLeaderboard,
  fetchFormatLeaderboard,
  fetchFormatRecentTrophies,
  fetchLeaderboard,
  fetchScoringLabPlayers,
  fetchWrappedStandings,
  fetchTrophyLeaderboard,
  fetchOtherColorsLeaderboard,
  fetchPlayerDraftEvents,
  fetchLifetimeDraftEvents,
  fetchSelfReportedEventsBetween,
  fetchLifetimeProfile,
  fetchLifetimeStats,
  LIFETIME_EVENTS_PAGE,
  fetchPlayerIdentity,
  fetchPlayerSlugByDiscordId,
  fetchPlayerProfile,
  fetchPodDraftArtifact,
  fetchPodEventBySlug,
  fetchChampionshipEvents,
  fetchChampionshipLinks,
  fetchChampionshipRsvps,
  fetchChampionshipSeeds,
  fetchFormatBreakdowns,
  fetchPlayersDraftEvents,
  fetchPodEventMatches,
  fetchPodEventParticipants,
  fetchPodEventIdsOfPlayer,
  fetchPodEventsByIds,
  fetchPodEventsBySlugs,
  fetchPodEventsMatches,
  fetchPodEventsParticipants,
  fetchPodEventReplays,
  fetchPodEvents,
  fetchPodLeaderboard,
  fetchPodCalendar,
  fetchPlayerPodMatches,
  fetchPodSeasonResults,
  fetchPodSetCodes,
  fetchAllPodEvents,
  fetchAllPodResults,
  fetchPodSetResults,
  fetchRecentTrophies,
  fetchSets,
  fetchDbEpisodes,
  fetchRecentDbEpisodes,
  fetchEpisodeTranscript,
  fetchTranscriptIndex,
  fetchSetReviewMentions,
  upsertP0P1Pick,
  deleteAllP0P1Picks,
  fetchFantasyLineup,
  saveFantasyPick,
  deleteFantasyPick,
  fetchFantasyEventState,
  fetchFantasyField,
  fetchFantasyResults,
  fetchFantasyMembers,
  fetchFantasyLineups,
  fetchFantasyLineupFlags,
  fetchFantasyBracketPicks,
  fetchFantasyOwnBracket,
  saveFantasyBracketPick,
  deleteFantasyBracketPick,
  fetchP0P1Ratings,
} from "./api";
import { fetchJoinStatus } from "./joinApi";
import { fetchDiscordStats } from "./discord";
import { isLiveChampionship, isStartingOrLive } from "./setChampionship";
import { fetchYouTubeVideos, overlayLiveMedia, toVideoEpisode, type YouTubeVideo } from "./youtube";
import { assignEpisodeSlugs, type Episode } from "./episodes";
import { setReviewMentionKey, type SetReviewMention, type TranscriptSegment } from "./transcript";
import type { P0P1BallotRow, P0P1Pick, SlotKey } from "../types/p0p1";
import type { PlayerDraftEvent } from "../types/leaderboard";
import type { FantasyDemo, FantasyOwnBracketPick } from "../types/fantasy";
import type { FeaturedContest } from "./p0p1Slots";
import { resolveContestByCode, resolveFeaturedContest } from "./p0p1Slots";
import { MULTI, OTHER } from "./filters";
import { boardOffersSoup } from "./cubeVariants";
import { fetchCubeCardNames } from "./podFormats";
import { useNow } from "../lib/countdown";
import { ACTIVE_SET_CODE } from "./constants";
import { playerPath } from "./utils";
import { selfReportedDraftEvent, splitChampionshipFinalSlugs } from "./wrapped";
const THIRTY_MINUTES = 30 * 60 * 1000;
const LIVE_POLL_MS = 30 * 1000;
const ONE_HOUR = 60 * 60 * 1000;
const CONTEST_TICK_MS = 30_000;

export function useYouTubeVideos(recent = false) {
  return useQuery({
    queryKey: ["youtube", recent ? "recent" : "full"],
    queryFn: () => fetchYouTubeVideos(recent),
    staleTime: ONE_HOUR,
  });
}

export function useDiscordStats() {
  return useQuery({
    queryKey: ["discord-stats"],
    queryFn: fetchDiscordStats,
    staleTime: ONE_HOUR,
  });
}

export function useDbEpisodes() {
  return useQuery({
    queryKey: ["db-episodes"],
    queryFn: fetchDbEpisodes,
    staleTime: ONE_HOUR,
  });
}

export function useEpisodeTranscript(episode: Episode): { transcript: TranscriptSegment[] | null; settled: boolean } {
  return useTranscript(episode.youtubeId ?? episode.id);
}

export function useTranscript(transcriptKey: string | undefined): {
  transcript: TranscriptSegment[] | null;
  settled: boolean;
} {
  const query = useQuery({
    queryKey: ["episode-transcript", transcriptKey],
    queryFn: () => fetchEpisodeTranscript(transcriptKey!),
    enabled: Boolean(transcriptKey),
    staleTime: ONE_HOUR,
  });
  return { transcript: query.data ?? null, settled: !transcriptKey || query.isFetched };
}

export function useSetReviewMention(
  setCode: string,
  cardName: string,
): { setIndexed: boolean; mention: SetReviewMention | undefined } {
  const query = useQuery({
    queryKey: ["set-review-mentions", setCode],
    queryFn: () => fetchSetReviewMentions(setCode),
    staleTime: ONE_HOUR,
  });
  const mentions = query.data;
  return { setIndexed: (mentions?.size ?? 0) > 0, mention: mentions?.get(setReviewMentionKey(cardName)) };
}

export function useTranscriptIndex() {
  return useQuery({
    queryKey: ["transcript-index"],
    queryFn: fetchTranscriptIndex,
    staleTime: ONE_HOUR,
  });
}

// DB rows are the authoritative, categorized base; a video the next bot sync has not folded in yet overlays on top
export function useMediaFeed() {
  const db = useDbEpisodes();
  const videos = useYouTubeVideos();
  // The recent list is the cache the home page warms, so a fresh drop's thumbnail resolves without a cold refetch
  const recentVideos = useYouTubeVideos(true);
  const mergedVideos = useMemo(() => mergeVideoLists(recentVideos.data, videos.data), [recentVideos.data, videos.data]);
  const data = useMemo(() => {
    if (!db.data) {
      return undefined;
    }
    return assignEpisodeSlugs(overlayLiveMedia(db.data, mergedVideos.map(toVideoEpisode)));
  }, [db.data, mergedVideos]);
  return {
    data,
    isPending: db.isLoading,
    isError: db.isError,
    thumbnailsPending: videos.isLoading && recentVideos.isLoading && !db.data,
    setsReady: db.data !== undefined,
  };
}

function mergeVideoLists(recent: YouTubeVideo[] | undefined, full: YouTubeVideo[] | undefined): YouTubeVideo[] {
  const byId = new Map<string, YouTubeVideo>();
  for (const video of recent ?? []) {
    byId.set(video.id, video);
  }
  for (const video of full ?? []) {
    byId.set(video.id, video);
  }
  return [...byId.values()];
}

// DB top-N renders immediately; recent YouTube overlays new video drops in the background, podcasts ride the backend tick
export function useRecentEpisodes(limit = 8) {
  const db = useQuery({
    queryKey: ["recent-episodes", limit],
    queryFn: () => fetchRecentDbEpisodes(limit),
    staleTime: ONE_HOUR,
  });
  const videos = useYouTubeVideos(true);
  const data = useMemo(() => {
    if (!db.data) {
      return undefined;
    }
    const merged = videos.data ? overlayLiveMedia(db.data, videos.data.map(toVideoEpisode)) : db.data;
    return assignEpisodeSlugs(merged);
  }, [db.data, videos.data]);
  return { data, isLoading: db.isLoading };
}

export function useSets() {
  return useQuery({
    queryKey: ["sets"],
    queryFn: fetchSets,
    staleTime: THIRTY_MINUTES,
  });
}

export function useCubeSeasons() {
  return useQuery({
    queryKey: ["cube-seasons"],
    queryFn: fetchCubeSeasons,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodCardStats(boardCode: string | undefined) {
  return useQuery({
    queryKey: ["pod-card-stats", boardCode],
    queryFn: () => fetchPodCardStats(boardCode!),
    enabled: !!boardCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function useCubeCardNames(boardCode: string) {
  return useQuery({
    queryKey: ["cube-card-names", boardCode],
    queryFn: () => fetchCubeCardNames(boardCode),
    staleTime: ONE_HOUR,
  });
}

export function usePodCardDecks(boardCode: string | undefined, cardName: string | undefined) {
  return useQuery({
    queryKey: ["pod-card-decks", boardCode, cardName],
    queryFn: () => fetchPodCardDecks(boardCode!, cardName!),
    enabled: !!boardCode && !!cardName,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodDeckCards(eventIds: string[]) {
  return useQuery({
    queryKey: ["pod-deck-cards", eventIds],
    queryFn: () => fetchPodDeckCards(eventIds),
    enabled: eventIds.length > 0,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodArchetypes(boardCode: string | undefined) {
  return useQuery({
    queryKey: ["pod-archetypes", boardCode],
    queryFn: () => fetchPodArchetypes(boardCode!),
    enabled: !!boardCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function useAllPodArchetypes() {
  return useQuery({
    queryKey: ["pod-archetypes-all"],
    queryFn: fetchAllPodArchetypes,
    staleTime: THIRTY_MINUTES,
  });
}

export function useAvailableFormats(setCode: string | undefined) {
  return useQuery({
    queryKey: ["available-formats", setCode],
    queryFn: () => fetchAvailableFormats(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function useLeaderboard(setCode: string | undefined) {
  return useQuery({
    queryKey: ["leaderboard", setCode],
    queryFn: () => fetchLeaderboard(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export const useScoringLabPlayers = (setCode: string | undefined) =>
  useQuery({
    queryKey: ["scoring-lab", setCode],
    queryFn: () => fetchScoringLabPlayers(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });

export function useWrappedStandings(slug: string, year: number, setCodes: string[], enabled: boolean) {
  return useQuery({
    queryKey: ["wrapped-standings", slug, year, setCodes.join(",")],
    queryFn: () => fetchWrappedStandings(slug, year, setCodes),
    enabled,
    staleTime: THIRTY_MINUTES,
    retry: 1,
  });
}

export function useLeaderboards(setCodes: string[]) {
  return useQueries({
    queries: setCodes.map((setCode) => ({
      queryKey: ["leaderboard", setCode],
      queryFn: () => fetchLeaderboard(setCode),
      staleTime: THIRTY_MINUTES,
    })),
  });
}

export function useTrophyLeaderboard(setCode: string | undefined) {
  return useQuery({
    queryKey: ["trophy-leaderboard", setCode],
    queryFn: () => fetchTrophyLeaderboard(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

// Per-format leaderboard — switches data source from public_leaderboard to a
// join over public_player_format_breakdown when a format is selected. Returns
// the same row shape so the rendering table doesn't care which is live.
export function useFormatLeaderboard(setCode: string | undefined, format: string | undefined) {
  return useQuery({
    queryKey: ["format-leaderboard", setCode, format],
    queryFn: () => fetchFormatLeaderboard(setCode!, format!),
    enabled: !!setCode && !!format,
    staleTime: THIRTY_MINUTES,
  });
}

export function useColorsLeaderboard(setCode: string | undefined, colors: string | undefined) {
  return useQuery({
    queryKey: ["colors-leaderboard", setCode, colors],
    queryFn: () => fetchColorsLeaderboard(setCode!, colors!),
    enabled: !!setCode && !!colors,
    staleTime: THIRTY_MINUTES,
  });
}

export function useFormatColorsLeaderboard(
  setCode: string | undefined,
  format: string | undefined,
  archetypes: string | string[] | undefined,
) {
  const key = Array.isArray(archetypes) ? [...archetypes].sort().join(",") : archetypes;
  const enabled = !!setCode && !!format && !!archetypes && (Array.isArray(archetypes) ? archetypes.length > 0 : true);
  return useQuery({
    queryKey: ["format-colors-leaderboard", setCode, format, key],
    queryFn: () => fetchFormatColorsLeaderboard(setCode!, format!, archetypes!),
    enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function useOtherColorsLeaderboard(
  setCode: string | undefined,
  otherCombos: string[] | undefined,
  formatFilter?: string,
) {
  const key = otherCombos ? [...otherCombos].sort().join(",") : null;
  return useQuery({
    queryKey: ["other-colors-leaderboard", setCode, key, formatFilter ?? null],
    queryFn: () => fetchOtherColorsLeaderboard(setCode!, otherCombos!, formatFilter),
    enabled: !!setCode && !!otherCombos && otherCombos.length > 0,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePlayerProfile(slug: string | undefined, setCode: string, enabled = true) {
  return useQuery({
    queryKey: ["player-profile", slug, setCode],
    queryFn: () => fetchPlayerProfile(slug!, setCode),
    enabled: !!slug && enabled,
    staleTime: THIRTY_MINUTES,
    placeholderData: keepPreviousData,
  });
}

export function usePlayerLifetimeProfile(slug: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["player-lifetime", slug],
    queryFn: () => fetchLifetimeProfile(slug!),
    enabled: !!slug && enabled,
    staleTime: THIRTY_MINUTES,
    placeholderData: keepPreviousData,
  });
}

export function useLifetimeDraftEvents(
  slug: string | undefined,
  enabled = true,
  formatFilter = "ALL",
  colorsFilter = "ALL",
  seasonStart?: string,
  seasonEndExclusive?: string,
) {
  return useInfiniteQuery({
    queryKey: ["lifetime-events", slug, formatFilter, colorsFilter, seasonStart ?? "ALL"],
    queryFn: ({ pageParam }) =>
      fetchLifetimeDraftEvents(
        slug!,
        pageParam,
        LIFETIME_EVENTS_PAGE,
        formatFilter,
        colorsFilter,
        seasonStart,
        seasonEndExclusive,
      ),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length < LIFETIME_EVENTS_PAGE ? undefined : allPages.length * LIFETIME_EVENTS_PAGE,
    enabled: !!slug && enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function useLifetimeStats(
  slug: string | undefined,
  enabled: boolean,
  formatFilter = "ALL",
  colorsFilter = "ALL",
  seasonStart?: string,
  seasonEndExclusive?: string,
) {
  return useQuery({
    queryKey: ["lifetime-stats", slug, formatFilter, colorsFilter, seasonStart ?? "ALL"],
    queryFn: () => fetchLifetimeStats(slug!, formatFilter, colorsFilter, seasonStart, seasonEndExclusive),
    enabled: !!slug && enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function useYearDraftEvents(slug: string | undefined, year: number) {
  return useQuery({
    queryKey: ["year-events", slug, year],
    queryFn: () => fetchYearDraftEvents(slug!, year),
    enabled: !!slug,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodYearRows(slug: string | undefined) {
  return useQuery({
    queryKey: ["pod-year-rows", slug],
    queryFn: async () => {
      const [myEventIds, championships] = await Promise.all([
        fetchPodEventIdsOfPlayer(slug!),
        fetchPodEventsBySlugs(splitChampionshipFinalSlugs()),
      ]);
      const eventIds = [...new Set([...myEventIds, ...championships.map((event) => event.eventId)])];
      const [pods, participants, matches] = await Promise.all([
        fetchPodEventsByIds(myEventIds),
        fetchPodEventsParticipants(eventIds),
        fetchPodEventsMatches(eventIds),
      ]);
      return { pods, championships, participants, matches };
    },
    enabled: !!slug,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePlayerIdentity(slug: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["player-identity", slug],
    queryFn: () => fetchPlayerIdentity(slug!),
    enabled: !!slug && enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePlayerSlugByDiscordId(discordId: string | undefined, pollWhileMissing = false) {
  return useQuery({
    queryKey: playerSlugByDiscordIdKey(discordId),
    queryFn: () => fetchPlayerSlugByDiscordId(discordId!),
    enabled: !!discordId,
    staleTime: pollWhileMissing ? 0 : THIRTY_MINUTES,
    refetchInterval: (query) => (pollWhileMissing && !query.state.data ? MISSING_SLUG_POLL_MS : false),
  });
}

const MISSING_SLUG_POLL_MS = 10_000;

export const playerSlugByDiscordIdKey = (discordId: string | undefined) => ["player-slug-by-discord", discordId];

export const joinStatusKey = (discordId: string | undefined) => ["site-join-status", discordId];

export const useJoinStatus = (discordId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: joinStatusKey(discordId),
    queryFn: fetchJoinStatus,
    enabled,
    staleTime: 0,
    retry: false,
    refetchInterval: (query) => (query.state.data?.fetch?.status === "fetching" ? JOIN_FETCH_POLL_MS : false),
  });

const JOIN_FETCH_POLL_MS = 2_000;

export function useMyProfilePath(discordId: string | undefined): {
  path: string | null;
  resolving: boolean;
  failed: boolean;
} {
  const { data: slug, isPending, isError } = usePlayerSlugByDiscordId(discordId);
  const { data: sets, isPending: setsPending } = useSets();
  if (!slug) {
    return { path: null, resolving: !!discordId && isPending, failed: isError };
  }
  if (setsPending) {
    return { path: null, resolving: true, failed: false };
  }
  const activeSetCode = sets?.find((s) => s.isActive)?.code ?? ACTIVE_SET_CODE;
  return { path: playerPath(slug, activeSetCode), resolving: false, failed: false };
}

export function useDraftEvents(slug: string | undefined, setCode: string, enabled = true) {
  return useQuery({
    queryKey: ["draft-events", slug, setCode],
    queryFn: () => fetchPlayerDraftEvents(slug!, setCode),
    enabled: !!slug && enabled,
    staleTime: THIRTY_MINUTES,
    placeholderData: keepPreviousData,
  });
}

export function useColorsSummary(setCode: string | undefined) {
  return useQuery({
    queryKey: ["colors-summary", setCode],
    queryFn: () => fetchColorsSummary(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

// Set-wide most-recent trophies, joined with player display names.
export function useRecentTrophies(setCode: string | undefined, limit = 8) {
  return useQuery({
    queryKey: ["recent-trophies", setCode, limit],
    queryFn: () => fetchRecentTrophies(setCode!, limit),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
    placeholderData: keepPreviousData,
  });
}

// All trophies for the set filtered to a specific format. Backs both Top Colors
// and Recent Trophies in the sidebar when the user picks a format.
export function useFormatScopedTrophies(setCode: string | undefined, format: string | undefined) {
  return useQuery({
    queryKey: ["format-trophies", setCode, format],
    queryFn: () => fetchFormatRecentTrophies(setCode!, format!),
    enabled: !!setCode && !!format,
    staleTime: THIRTY_MINUTES,
  });
}

// Full trophy pool of a set. Backs the sidebar while a rank filter is active.
export function useAllRecentTrophies(setCode: string | undefined) {
  return useQuery({
    queryKey: ["all-trophies", setCode],
    queryFn: () => fetchAllRecentTrophies(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

// On-demand prefetch (spec §6): warm a set board or a player's profile+events on
// intent (hover/focus) rather than eagerly for every set and player on load.
// prefetchQuery dedupes by key, so repeated hovers don't refetch fresh data.
export function usePrefetchers() {
  const qc = useQueryClient();

  const prefetchSet = useCallback(
    (code: string) => {
      qc.prefetchQuery({
        queryKey: ["leaderboard", code],
        queryFn: () => fetchLeaderboard(code),
        staleTime: THIRTY_MINUTES,
      });
    },
    [qc],
  );

  const prefetchPlayer = useCallback(
    (slug: string, setCode: string) => {
      qc.prefetchQuery({
        queryKey: ["player-profile", slug, setCode],
        queryFn: () => fetchPlayerProfile(slug, setCode),
        staleTime: THIRTY_MINUTES,
      });
      qc.prefetchQuery({
        queryKey: ["draft-events", slug, setCode],
        queryFn: () => fetchPlayerDraftEvents(slug, setCode),
        staleTime: THIRTY_MINUTES,
      });
    },
    [qc],
  );

  return { prefetchSet, prefetchPlayer };
}

// A board with five years of drafts clears the 1% threshold on nearly every combo, so the row caps
// out and the rest fall into OTHER. Pairs lead, then singles, then triples, each by event count.
const MAX_NAMED_COLOR_CHIPS = 15;

// Builds the dynamic chip list for the colors filter: 2-color guilds + popular
// 3-color combos that pass the 1% threshold, then MULTI and OTHER catchalls.
// Returns the named chip list and the set of sub-threshold combos that get
// rolled into "OTHER".
export function useColorChips(setCode: string): { chips: string[]; otherCombos: string[]; loading: boolean } {
  const { data, isLoading } = useColorsSummary(setCode);
  return useMemo(() => {
    if (!data) return { chips: [], otherCombos: [], loading: isLoading };
    const total = data.filter((r) => r.colors !== MULTI && r.colors !== "").reduce((s, r) => s + r.events, 0);
    if (total === 0) return { chips: [], otherCombos: [], loading: false };
    const threshold = total * 0.01;
    const named: string[] = [];
    const otherCombos: string[] = [];
    for (const r of data) {
      if (r.colors === "" || r.colors === MULTI) continue;
      if (r.colors.length >= 4) continue;
      if (r.events >= threshold) named.push(r.colors);
      else otherCombos.push(r.colors);
    }
    const groupRank = (s: string) => (s.length === 2 ? 0 : s.length === 1 ? 1 : 2);
    named.sort((a, b) => {
      const ra = groupRank(a);
      const rb = groupRank(b);
      if (ra !== rb) return ra - rb;
      const ea = data.find((r) => r.colors === a)?.events ?? 0;
      const eb = data.find((r) => r.colors === b)?.events ?? 0;
      return eb - ea;
    });
    otherCombos.push(...named.splice(MAX_NAMED_COLOR_CHIPS));

    const chips: string[] = [...named];
    const hasMulti = data.some((r) => r.colors === MULTI && r.events > 0);
    if (hasMulti && boardOffersSoup(setCode)) chips.push(MULTI);
    if (otherCombos.length > 0) chips.push(OTHER);
    return { chips, otherCombos, loading: false };
  }, [data, isLoading, setCode]);
}

export function usePodEvents(setCode: string | undefined) {
  return useQuery({
    queryKey: ["pod-events", setCode],
    queryFn: () => fetchPodEvents(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodSetResults(setCode: string | undefined) {
  return useQuery({
    queryKey: ["pod-set-results", setCode],
    queryFn: () => fetchPodSetResults(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodSeasonResults(season: { code: string; startDate: string; endDate: string } | undefined) {
  return useQuery({
    queryKey: ["pod-season-results", season?.code, season?.startDate, season?.endDate],
    queryFn: () => fetchPodSeasonResults(season!.startDate, season!.endDate, season!.code),
    enabled: !!season,
    staleTime: THIRTY_MINUTES,
  });
}

export function useAllPodEvents(enabled: boolean) {
  return useQuery({
    queryKey: ["pod-events-all"],
    queryFn: fetchAllPodEvents,
    enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function useAllPodResults(enabled: boolean) {
  return useQuery({
    queryKey: ["pod-results-all"],
    queryFn: fetchAllPodResults,
    enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodEventParticipants(eventId: string | undefined, live = false) {
  return useQuery({
    queryKey: ["pod-event-participants", eventId],
    queryFn: () => fetchPodEventParticipants(eventId!),
    enabled: !!eventId,
    staleTime: THIRTY_MINUTES,
    refetchInterval: live ? LIVE_POLL_MS : false,
  });
}

export function usePodDraftArtifact(eventId: string | undefined, live = false) {
  return useQuery({
    queryKey: ["pod-draft-artifact", eventId],
    queryFn: () => fetchPodDraftArtifact(eventId!),
    enabled: !!eventId,
    staleTime: THIRTY_MINUTES,
    refetchInterval: live ? LIVE_POLL_MS : false,
  });
}

export function usePodEventBySlug(slug: string | undefined) {
  return useQuery({
    queryKey: ["pod-event-by-slug", slug],
    queryFn: () => fetchPodEventBySlug(slug!),
    enabled: !!slug,
    staleTime: THIRTY_MINUTES,
    refetchInterval: (query) => (isLiveChampionship(query.state.data) ? LIVE_POLL_MS : false),
  });
}

export function useChampionshipEvents(enabled = true) {
  return useQuery({
    queryKey: ["championship-events"],
    queryFn: fetchChampionshipEvents,
    enabled,
    staleTime: THIRTY_MINUTES,
    refetchInterval: (query) => (query.state.data?.some(isStartingOrLive) ? LIVE_POLL_MS : false),
  });
}

export function useChampionshipLinks(enabled = true) {
  return useQuery({
    queryKey: ["championship-links"],
    queryFn: fetchChampionshipLinks,
    enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function useChampionshipSeeds(setCode: string | undefined) {
  return useQuery({
    queryKey: ["championship-seeds", setCode],
    queryFn: () => fetchChampionshipSeeds(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function useChampionshipRsvps(eventId: string | undefined) {
  const oneMinute = 60 * 1000;
  return useQuery({
    queryKey: ["championship-rsvps", eventId],
    queryFn: () => fetchChampionshipRsvps(eventId!),
    enabled: !!eventId,
    staleTime: oneMinute,
    refetchInterval: oneMinute,
  });
}

export function useFormatBreakdowns(setCode: string | undefined, slugs: string[]) {
  return useQuery({
    queryKey: ["format-breakdowns", setCode, slugs],
    queryFn: () => fetchFormatBreakdowns(setCode!, slugs),
    enabled: !!setCode && slugs.length > 0,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePlayersDraftEvents(setCode: string | undefined, slugs: string[]) {
  return useQuery({
    queryKey: ["players-draft-events", setCode, slugs],
    queryFn: () => fetchPlayersDraftEvents(setCode!, slugs),
    enabled: !!setCode && slugs.length > 0,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodEventMatches(eventId: string | undefined, live = false) {
  return useQuery({
    queryKey: ["pod-event-matches", eventId],
    queryFn: () => fetchPodEventMatches(eventId!),
    enabled: !!eventId,
    staleTime: THIRTY_MINUTES,
    refetchInterval: live ? LIVE_POLL_MS : false,
  });
}

export function usePodEventReplays(eventId: string | undefined) {
  return useQuery({
    queryKey: ["pod-event-replays", eventId],
    queryFn: () => fetchPodEventReplays(eventId!),
    enabled: !!eventId,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodLeaderboard(setCode: string | undefined) {
  return useQuery({
    queryKey: ["pod-leaderboard", setCode],
    queryFn: () => fetchPodLeaderboard(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodSetCodes() {
  return useQuery({
    queryKey: ["pod-set-codes"],
    queryFn: fetchPodSetCodes,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePlayerPodMatches(slug: string | undefined) {
  return useQuery({
    queryKey: ["player-pod-matches", slug],
    queryFn: () => fetchPlayerPodMatches(slug!),
    enabled: !!slug,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodEventsByIds(eventIds: string[]) {
  return useQuery({
    queryKey: ["pod-events-by-ids", [...eventIds].sort()],
    queryFn: () => fetchPodEventsByIds(eventIds),
    enabled: eventIds.length > 0,
    staleTime: THIRTY_MINUTES,
  });
}

export function usePodCalendar() {
  return useQuery({
    queryKey: ["pod-calendar"],
    queryFn: fetchPodCalendar,
    staleTime: THIRTY_MINUTES,
  });
}

// --- P0P1 contest ---

export function useP0P1FeaturedContest(overrideCode?: string): FeaturedContest | undefined {
  const now = useNow(CONTEST_TICK_MS);
  return useMemo(() => {
    if (overrideCode) return resolveContestByCode(overrideCode, now) ?? undefined;
    return resolveFeaturedContest(now) ?? undefined;
  }, [overrideCode, now]);
}

export function useP0P1Cards(setCode: string | undefined) {
  return useQuery({
    queryKey: ["p0p1-cards", setCode],
    queryFn: () => fetchP0P1Cards(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function useFantasyEventState(eventCode: string, enabled = true) {
  return useQuery({
    queryKey: ["fantasy-event-state", eventCode],
    queryFn: () => fetchFantasyEventState(eventCode),
    enabled,
    staleTime: 0,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useFantasyField(eventCode: string) {
  return useQuery({
    queryKey: ["fantasy-field", eventCode],
    queryFn: () => fetchFantasyField(eventCode),
    staleTime: THIRTY_MINUTES,
  });
}

export function useFantasyResults(eventCode: string, completedRound: number | undefined) {
  return useQuery({
    queryKey: ["fantasy-results", eventCode, completedRound],
    queryFn: () => fetchFantasyResults(eventCode),
    enabled: completedRound !== undefined && completedRound > 0,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
}

export function useFantasyMembers(eventCode: string, version: string | undefined) {
  return useQuery({
    queryKey: ["fantasy-members", eventCode, version],
    queryFn: async () => {
      const [members, lineups, brackets] = await Promise.all([
        fetchFantasyMembers(eventCode),
        fetchFantasyLineups(eventCode),
        fetchFantasyBracketPicks(eventCode),
      ]);
      return { members, lineups, brackets };
    },
    enabled: version !== undefined,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
}

export function useFantasyLineupFlags(eventCode: string, version: string | undefined) {
  return useQuery({
    queryKey: ["fantasy-lineup-flags", eventCode, version],
    queryFn: () => fetchFantasyLineupFlags(eventCode),
    enabled: version !== undefined,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
}

export function useFantasyDemo(enabled: boolean) {
  return useQuery({
    queryKey: ["fantasy-demo"],
    queryFn: async () => (await import("./fantasyDemo.json")).default as FantasyDemo,
    enabled,
    staleTime: Infinity,
  });
}

export function useFantasyLineup(eventCode: string, enabled: boolean) {
  return useQuery({
    queryKey: ["fantasy-lineup", eventCode],
    queryFn: () => fetchFantasyLineup(eventCode),
    enabled,
    staleTime: 0,
  });
}

export function useFantasyPickWriter(eventCode: string, onRejected: () => void) {
  const qc = useQueryClient();
  const reload = () => {
    onRejected();
    qc.invalidateQueries({ queryKey: ["fantasy-lineup", eventCode] });
  };
  const save = useMutation({
    mutationFn: ({ slot, playerId, fromRound }: { slot: string; playerId: number; fromRound: number }) =>
      saveFantasyPick(eventCode, slot, playerId, fromRound),
    onError: reload,
  });
  const remove = useMutation({
    mutationFn: ({ slot, fromRound }: { slot: string; fromRound: number }) =>
      deleteFantasyPick(eventCode, slot, fromRound),
    onError: reload,
  });
  return { save: save.mutate, remove: remove.mutate };
}

export function useFantasyOwnBracket(eventCode: string, enabled: boolean) {
  return useQuery({
    queryKey: ["fantasy-own-bracket", eventCode],
    queryFn: () => fetchFantasyOwnBracket(eventCode),
    enabled,
    staleTime: 0,
  });
}

export function useFantasyBracketWriter(eventCode: string, onRejected: () => void) {
  const qc = useQueryClient();
  const reload = () => {
    onRejected();
    qc.invalidateQueries({ queryKey: ["fantasy-own-bracket", eventCode] });
  };
  const save = useMutation({
    mutationFn: (pick: FantasyOwnBracketPick) => saveFantasyBracketPick(eventCode, pick),
    onError: reload,
  });
  const remove = useMutation({
    mutationFn: (position: string) => deleteFantasyBracketPick(eventCode, position),
    onError: reload,
  });
  return { save: save.mutate, remove: remove.mutate };
}

export function useP0P1Picks(setCode: string | undefined) {
  return useQuery({
    queryKey: ["p0p1-picks", setCode],
    queryFn: () => fetchP0P1Picks(setCode!),
    enabled: !!setCode,
    staleTime: THIRTY_MINUTES,
  });
}

export function useUpsertP0P1Pick(setCode: string) {
  const qc = useQueryClient();
  const queryKey = ["p0p1-picks", setCode];
  return useMutation({
    mutationFn: ({ slot, cardName }: { slot: SlotKey; cardName: string }) => upsertP0P1Pick(setCode, slot, cardName),
    onMutate: async ({ slot, cardName }) => {
      await qc.cancelQueries({ queryKey });
      const prev = qc.getQueryData<P0P1Pick[]>(queryKey);
      qc.setQueryData<P0P1Pick[]>(queryKey, (old = []) => {
        const next = old.filter((v) => v.slot !== slot);
        next.push({ slot, cardName, lastUpdated: new Date().toISOString() });
        return next;
      });
      return { prev };
    },
    // TODO: surface failure to the user (toast or inline banner)
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey }),
  });
}

export function useP0P1PickStats(setCode: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["p0p1-pick-stats", setCode],
    queryFn: () => fetchP0P1PickStats(setCode!),
    enabled: !!setCode && enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function useP0P1Ballots(setCode: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["p0p1-ballots", setCode],
    queryFn: (): Promise<P0P1BallotRow[]> => fetchP0P1Ballots(setCode!),
    enabled: !!setCode && enabled,
    staleTime: THIRTY_MINUTES,
  });
}

export function useDeleteAllP0P1Picks(setCode: string) {
  const qc = useQueryClient();
  const queryKey = ["p0p1-picks", setCode];
  return useMutation({
    mutationFn: () => deleteAllP0P1Picks(setCode),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey });
      const prev = qc.getQueryData<P0P1Pick[]>(queryKey);
      qc.setQueryData<P0P1Pick[]>(queryKey, []);
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKey, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey }),
  });
}

export function useP0P1Ratings(setCode: string) {
  return useQuery({
    queryKey: ["p0p1-ratings", setCode] as const,
    queryFn: () => fetchP0P1Ratings(setCode),
    staleTime: 60 * 1000,
  });
}

async function fetchYearDraftEvents(slug: string, year: number): Promise<PlayerDraftEvent[]> {
  const start = `${year}-01-01`;
  const endExclusive = `${year + 1}-01-01`;
  const [tracked, selfReported] = await Promise.all([
    fetchTrackedYearEvents(slug, start, endExclusive),
    fetchSelfReportedEventsBetween(slug, start, endExclusive),
  ]);
  return [...tracked, ...selfReported.map(selfReportedDraftEvent)];
}

async function fetchTrackedYearEvents(slug: string, start: string, endExclusive: string): Promise<PlayerDraftEvent[]> {
  const pageSize = 1000;
  const events: PlayerDraftEvent[] = [];
  for (;;) {
    const page = await fetchLifetimeDraftEvents(slug, events.length, pageSize, "ALL", "ALL", start, endExclusive);
    events.push(...page);
    if (page.length < pageSize) {
      return events;
    }
  }
}
