// Private draft tracker reads and writes. Every row is scoped to the signed-in user by
// RLS on auth.uid(); the local proxy has no auth and forces its own dev user instead.

import { collectionCardName } from "../lib/cardSlug";
import { DEV_AUTH_USER } from "./devAuth";
import { supabase } from "./supabase";
import type { PlayerDraftEvent } from "../types/leaderboard";
import { LOCAL_SUPABASE_URL, PUBLIC_BOT_API_URL } from "./public-supabase-config";

export interface DraftNote {
  draftEventId: string;
  note: string;
  deckLabel: string;
}

export interface MatchNote {
  draftEventId: string;
  matchNumber: number;
  result: "W" | "L" | null;
  opponentColors: string;
  note: string;
}

export interface SetEconomy {
  packsOwned: number;
  goldenPacks: number;
  masteryLevel: number;
  rankedSeasonPacks: number;
  passUnlocked: boolean;
}

export const EMPTY_ECONOMY: SetEconomy = {
  packsOwned: 0,
  goldenPacks: 0,
  masteryLevel: 0,
  rankedSeasonPacks: 0,
  passUnlocked: false,
};

export interface CollectionCount {
  setCode: string;
  cardName: string;
  owned: number;
}

export type CollectionRarity = "common" | "uncommon" | "rare" | "mythic";

export type CollectionColor = "W" | "U" | "B" | "R" | "G" | "M" | "C";

export interface CollectionTally {
  cards: number;
  held: number;
  copies: number;
}

export interface CollectionSet {
  code: string;
  name: string;
  releasedAt: string | null;
  rarities: Partial<Record<CollectionRarity, CollectionTally>>;
  colors: Partial<Record<CollectionColor, CollectionTally>>;
}

export interface CollectionSyncSummary {
  syncedAt: string;
  cardsOwned: number;
  gold: number;
  gems: number;
  vaultProgress: number;
  wildcards: Record<CollectionRarity, number>;
  sets: CollectionSet[];
}

function client() {
  if (!supabase) throw new Error("Tracker needs a Supabase client");
  return supabase;
}

let cachedUserId: Promise<string> | null = null;
supabase?.auth.onAuthStateChange(() => {
  cachedUserId = null;
});

async function userId(): Promise<string> {
  if (DEV_AUTH_USER) return DEV_AUTH_USER.id;
  if (!cachedUserId) {
    cachedUserId = client()
      .auth.getUser()
      .then(
        ({ data }) => {
          if (!data.user) {
            cachedUserId = null;
            throw new Error("Not authenticated");
          }
          return data.user.id;
        },
        (err) => {
          cachedUserId = null;
          throw err;
        },
      );
  }
  return cachedUserId;
}

// The tracker reads the event view itself so it can select account_id, which the shared
// fetcher cannot: that one also serves cube boards, whose view has no account column.
const TRACKER_EVENT_COLUMNS =
  "slug, set_code, event_id, format, expansion, wins, losses, is_trophy, colors, " +
  "started_at, finished_at, seventeenlands_event_id, external_url, event_name, end_rank, account_id, " +
  "pool_rares, pool_mythics, deck_cards, match_results";

export async function fetchTrackerDrafts(slug: string, setCode: string): Promise<PlayerDraftEvent[]> {
  const { data, error } = await client()
    .from("public_player_draft_events")
    .select(TRACKER_EVENT_COLUMNS)
    .eq("slug", slug)
    .eq("set_code", setCode)
    .order("finished_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data ?? []).map((r) => {
    const row = r as unknown as Record<string, unknown>;
    const matchResults = (row.match_results ?? null) as PlayerDraftEvent["matchResults"];
    const record = liveRecord((row.wins ?? 0) as number, (row.losses ?? 0) as number, matchResults);
    return {
      slug: row.slug as string,
      setCode: row.set_code as string,
      eventId: row.event_id as string,
      format: row.format as string,
      expansion: row.expansion as string,
      wins: record.wins,
      losses: record.losses,
      isTrophy: Boolean(row.is_trophy),
      colors: (row.colors ?? "") as string,
      startedAt: (row.started_at ?? null) as string | null,
      finishedAt: (row.finished_at ?? null) as string | null,
      seventeenlandsEventId: (row.seventeenlands_event_id ?? null) as string | null,
      externalUrl: (row.external_url ?? null) as string | null,
      eventName: (row.event_name ?? null) as string | null,
      endRank: (row.end_rank ?? null) as string | null,
      accountId: (row.account_id ?? null) as number | null,
      poolRares: (row.pool_rares ?? null) as number | null,
      poolMythics: (row.pool_mythics ?? null) as number | null,
      deckCards: (row.deck_cards ?? null) as PlayerDraftEvent["deckCards"],
      matchResults,
    };
  });
}

/** A single-draft refetch stores matches before the event log catches up, so the newer of the two wins */
function liveRecord(wins: number, losses: number, matches: PlayerDraftEvent["matchResults"]) {
  if (!matches || matches.length <= wins + losses) {
    return { wins, losses };
  }
  let won = 0;
  for (const match of matches) {
    if (match.won) {
      won += 1;
    }
  }
  return { wins: won, losses: matches.length - won };
}

export async function fetchDraftNotes(): Promise<DraftNote[]> {
  const { data, error } = await client().from("tracker_draft_notes").select("draft_event_id, note, deck_label");
  if (error) throw error;
  return (data ?? []).map((r) => ({
    draftEventId: r.draft_event_id as string,
    note: (r.note ?? "") as string,
    deckLabel: (r.deck_label ?? "") as string,
  }));
}

export async function saveDraftNote(draftEventId: string, patch: Partial<Omit<DraftNote, "draftEventId">>) {
  const { error } = await client()
    .from("tracker_draft_notes")
    .upsert(
      {
        user_id: await userId(),
        draft_event_id: draftEventId,
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.deckLabel !== undefined ? { deck_label: patch.deckLabel } : {}),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,draft_event_id" },
    );
  if (error) throw error;
}

export async function fetchMatchNotes(): Promise<MatchNote[]> {
  const { data, error } = await client()
    .from("tracker_match_notes")
    .select("draft_event_id, match_number, result, opponent_colors, note");
  if (error) throw error;
  return (data ?? []).map((r) => ({
    draftEventId: r.draft_event_id as string,
    matchNumber: r.match_number as number,
    result: (r.result ?? null) as "W" | "L" | null,
    opponentColors: (r.opponent_colors ?? "") as string,
    note: (r.note ?? "") as string,
  }));
}

export async function saveMatchNote(
  draftEventId: string,
  matchNumber: number,
  patch: Partial<Omit<MatchNote, "draftEventId" | "matchNumber">>,
) {
  const { error } = await client()
    .from("tracker_match_notes")
    .upsert(
      {
        user_id: await userId(),
        draft_event_id: draftEventId,
        match_number: matchNumber,
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.result !== undefined ? { result: patch.result } : {}),
        ...(patch.opponentColors !== undefined ? { opponent_colors: patch.opponentColors } : {}),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,draft_event_id,match_number" },
    );
  if (error) throw error;
}

export async function fetchCollection(setCodes: string[]): Promise<CollectionCount[]> {
  const { data, error } = await client()
    .from("tracker_collection")
    .select("set_code, card_name, owned")
    .in("set_code", setCodes);
  if (error) throw error;
  return (data ?? []).map(toCollectionCount);
}

export async function fetchUnlockedPrintings(cardName: string): Promise<CollectionCount[]> {
  const { data, error } = await client()
    .from("tracker_collection")
    .select("set_code, card_name, owned")
    .eq("card_name", collectionCardName(cardName))
    .gt("owned", 0);
  if (error) throw error;
  return (data ?? []).map(toCollectionCount);
}

export async function searchCollection(query: string, limit: number): Promise<CollectionCount[]> {
  const { data, error } = await client()
    .from("tracker_collection")
    .select("set_code, card_name, owned")
    .ilike("card_name", `%${query}%`)
    .order("card_name")
    .order("set_code")
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map(toCollectionCount);
}

export async function fetchLatestCollectionSync(): Promise<CollectionSyncSummary | null> {
  const { data, error } = await client()
    .from("tracker_collection_syncs")
    .select("synced_at, cards_owned, gold, gems, vault_progress, wildcards, sets");
  if (error) throw error;
  const row = data?.[0];
  if (!row) {
    return null;
  }
  const sets = row.sets as Array<{
    code: string;
    name: string;
    released_at: string | null;
    rarities: CollectionSet["rarities"];
    colors: CollectionSet["colors"];
  }>;
  return {
    syncedAt: row.synced_at as string,
    cardsOwned: row.cards_owned as number,
    gold: row.gold as number,
    gems: row.gems as number,
    vaultProgress: row.vault_progress as number,
    wildcards: row.wildcards as CollectionSyncSummary["wildcards"],
    sets: sets.map((set) => ({
      code: set.code,
      name: set.name,
      releasedAt: set.released_at,
      rarities: set.rarities,
      colors: set.colors,
    })),
  };
}

export async function saveCollectionCounts(counts: CollectionCount[]) {
  if (counts.length === 0) return;
  const uid = await userId();
  const updatedAt = new Date().toISOString();
  const rows = counts.map((c) => ({
    user_id: uid,
    set_code: c.setCode,
    card_name: c.cardName,
    owned: c.owned,
    updated_at: updatedAt,
  }));
  const { error } = await client()
    .from("tracker_collection")
    .upsert(rows, { onConflict: "user_id,set_code,card_name" });
  if (error) throw error;
}

function toCollectionCount(row: { set_code: string; card_name: string; owned: number }): CollectionCount {
  return { setCode: row.set_code, cardName: row.card_name, owned: row.owned };
}

/** Server-side 17lands fetch: pulls new drafts into the event log, then fills deck and match detail */
export async function refreshDraftData(setCode: string): Promise<{ ingested: number; filled: number; missed: number }> {
  return trackerRefresh(`set_code=${encodeURIComponent(setCode)}`);
}

/** Refetches one draft's deck and match detail, skipping the event-log pull */
export async function refreshOneDraft(seventeenlandsEventId: string) {
  return trackerRefresh(`event_id=${encodeURIComponent(seventeenlandsEventId)}`);
}

export interface SyncKeyStatus {
  createdAt: string | null;
}

export async function fetchSyncKey(): Promise<SyncKeyStatus> {
  const status = await trackerServerRequest<{ created_at: string | null }>("/tracker/sync-key", "GET");
  return { createdAt: status.created_at };
}

export async function createSyncKey(): Promise<SyncKeyStatus & { key: string }> {
  const created = await trackerServerRequest<{ key: string; created_at: string }>("/tracker/sync-key", "POST");
  return { key: created.key, createdAt: created.created_at };
}

export async function revokeSyncKey(): Promise<SyncKeyStatus> {
  const status = await trackerServerRequest<{ created_at: string | null }>("/tracker/sync-key", "DELETE");
  return { createdAt: status.created_at };
}

function trackerRefresh(query: string) {
  type RefreshResult = { ingested: number; filled: number; missed: number };
  return trackerServerRequest<RefreshResult>(`/tracker/refresh?${query}`, "POST");
}

// Local dev hits the no-auth proxy; prod hits the bot's endpoint with the Supabase access token
async function trackerServerRequest<Result>(path: string, method: "GET" | "POST" | "DELETE"): Promise<Result> {
  const mode = (import.meta.env?.VITE_DATA_MODE ?? "prod").toLowerCase();
  const isLocal = mode === "local";
  const base = (isLocal ? LOCAL_SUPABASE_URL : PUBLIC_BOT_API_URL).replace(/\/$/, "");
  const headers: Record<string, string> = {};
  if (!isLocal) {
    const { data } = await client().auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      throw new Error("Not authenticated");
    }
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${base}${path}`, { method, headers });
  if (!response.ok) {
    throw new Error(`Tracker request failed (${response.status})`);
  }
  return response.json();
}

export async function fetchSetEconomy(setCode: string): Promise<SetEconomy> {
  const { data, error } = await client()
    .from("tracker_set_economy")
    .select("packs_owned, golden_packs, mastery_level, ranked_season_packs, pass_unlocked")
    .eq("set_code", setCode);
  if (error) throw error;
  const row = (data ?? [])[0];
  if (!row) return EMPTY_ECONOMY;
  return {
    packsOwned: (row.packs_owned ?? 0) as number,
    goldenPacks: (row.golden_packs ?? 0) as number,
    masteryLevel: (row.mastery_level ?? 0) as number,
    rankedSeasonPacks: (row.ranked_season_packs ?? 0) as number,
    passUnlocked: row.pass_unlocked as boolean,
  };
}

export async function saveSetEconomy(setCode: string, patch: Partial<SetEconomy>) {
  const { error } = await client()
    .from("tracker_set_economy")
    .upsert(
      {
        user_id: await userId(),
        set_code: setCode,
        ...(patch.packsOwned !== undefined ? { packs_owned: patch.packsOwned } : {}),
        ...(patch.goldenPacks !== undefined ? { golden_packs: patch.goldenPacks } : {}),
        ...(patch.masteryLevel !== undefined ? { mastery_level: patch.masteryLevel } : {}),
        ...(patch.rankedSeasonPacks !== undefined ? { ranked_season_packs: patch.rankedSeasonPacks } : {}),
        ...(patch.passUnlocked !== undefined ? { pass_unlocked: patch.passUnlocked } : {}),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,set_code" },
    );
  if (error) throw error;
}
