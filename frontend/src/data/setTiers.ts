import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { SetSummary } from "../types/leaderboard";
import { PLAYER_SET_TIERS_QUERY, SET_TIER_RANKING_QUERY } from "./setTiersMeta";
import {
  ALL_TIERS,
  TIERS,
  ballotFromRows,
  placeInOrder,
  tierOfVote,
  type Ballot,
  type BallotRow,
  type Tier,
} from "./setPoll";
import { browserSetTiers } from "./browserSetTiers";
import { originalRelease } from "./setHistory";
import { signedInUserId } from "./setPollApi";
import { supabase } from "./supabase";
import { TierSaver, pendingSave } from "./tierSaver";
import { isRealSeasonSet, parseLocalDate } from "./utils";

export interface SetTiers {
  scores: Ballot;
  order: string[];
}

export const rankableSets = (sets: SetSummary[], today: Date = new Date()): SetSummary[] => {
  const released = sets.filter((set) => isRealSeasonSet(set) && parseLocalDate(set.startDate) <= today);
  const known = new Set(released.map((set) => set.code));
  for (const set of ARENA_SETS_WITHOUT_BOARD) {
    if (!known.has(set.code)) {
      released.push(set);
    }
  }
  return released;
};

export const setsInTier = (tiers: SetTiers, tier: Tier): string[] =>
  tiers.order.filter((code) => isPlaced(tiers, code) && tierOfVote(tiers.scores[code]) === tier);

export const isPlaced = (tiers: SetTiers, code: string) => code in tiers.scores;

export const tierMembers = (sets: SetSummary[], tiers: SetTiers): Map<Tier, SetSummary[]> => {
  const byCode = new Map(sets.map((set) => [set.code, set]));
  const members = new Map<Tier, SetSummary[]>(ALL_TIERS.map((tier) => [tier, []]));
  for (const code of tiers.order) {
    const set = byCode.get(code);
    if (set && isPlaced(tiers, code)) {
      members.get(tierOfVote(tiers.scores[code]))!.push(set);
    }
  }
  return members;
};

export const topSets = (tiers: SetTiers, count: number): string[] => {
  const top: string[] = [];
  for (const tier of TIERS) {
    for (const code of setsInTier(tiers, tier)) {
      if (top.length === count) {
        return top;
      }
      top.push(code);
    }
  }
  return top;
};

export const usePlayerSetTiers = (slug: string | undefined, enabled = true) =>
  useQuery({
    queryKey: playerTiersKey(slug),
    queryFn: () => readTiers(supabase?.from("public_player_set_tiers").select(TIER_COLUMNS).eq("slug", slug!)),
    enabled: !!slug && enabled,
    staleTime: 60_000,
  });

export const placeSet = (
  tiers: SetTiers,
  code: string,
  score: number,
  before: string | null,
  after: string | null,
): SetTiers => ({
  scores: { ...tiers.scores, [code]: score },
  order: placeInOrder(tiers.order, code, before, after),
});

export const scoreSet = (tiers: SetTiers, code: string, score: number): SetTiers =>
  tiers.scores[code] === score ? tiers : placeSet(tiers, code, score, null, null);

export const clearSet = (tiers: SetTiers, code: string): SetTiers => {
  const scores = { ...tiers.scores };
  delete scores[code];
  return { scores, order: tiers.order.filter((other) => other !== code) };
};

export const releaseOrder = (sets: SetSummary[], tiers: SetTiers): string[] => {
  const releases = new Map(sets.map((set) => [set.code, originalRelease(set)]));
  const releaseOf = (code: string) => releases.get(code) || UNKNOWN_RELEASE;
  return [...tiers.order].sort((a, b) => releaseOf(a).localeCompare(releaseOf(b)));
};

export const arrangeSets = (tiers: SetTiers, order: string[]): SetTiers => ({ scores: tiers.scores, order });

export const withBrowserTiers = (own: SetTiers, browser: SetTiers): SetTiers => {
  let merged = own;
  for (const code of browser.order) {
    if (!isPlaced(own, code)) {
      merged = placeSet(merged, code, browser.scores[code], null, null);
    }
  }
  return merged;
};

export interface SetTiersEdit {
  place: (code: string, score: number, before: string | null, after: string | null) => void;
  score: (code: string, score: number) => void;
  clear: (code: string) => void;
  arrange: (order: string[]) => void;
}

export const useOwnSetTiers = (enabled: boolean) => {
  const queryClient = useQueryClient();
  const [tiers, setTiers] = useState<SetTiers | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const saver = useRef<TierSaver | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    const readOwn = () => readTiers(supabase?.from("set_tiers").select(TIER_COLUMNS));
    pendingSave()
      .then(readOwn)
      .then(
        (own) => {
          if (cancelled) {
            return;
          }
          saver.current = new TierSaver(own, saveSetTiers, (failed) => {
            setSaveFailed(failed);
            if (!failed) {
              browserSetTiers.clear();
              queryClient.invalidateQueries({ queryKey: [PLAYER_SET_TIERS_QUERY] });
              queryClient.invalidateQueries({ queryKey: [SET_TIER_RANKING_QUERY], refetchType: "none" });
            }
          });
          const merged = withBrowserTiers(own, browserSetTiers.get());
          if (merged === own) {
            browserSetTiers.clear();
          }
          setTiers(merged);
        },
        (failure: Error) => !cancelled && setError(failure),
      );
    return () => {
      cancelled = true;
    };
  }, [enabled, queryClient]);

  useEffect(() => {
    const current = saver.current;
    if (!tiers || !current) {
      return;
    }
    current.latest = tiers;
    const timer = window.setTimeout(() => current.flush(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [tiers]);

  useEffect(() => {
    const flush = () => saver.current?.flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const edit: SetTiersEdit = {
    place: (...placement) => setTiers((current) => current && placeSet(current, ...placement)),
    score: (code, score) => setTiers((current) => current && scoreSet(current, code, score)),
    clear: (code) => setTiers((current) => current && clearSet(current, code)),
    arrange: (order) => setTiers((current) => current && arrangeSets(current, order)),
  };

  const save = () => saver.current?.flush() ?? Promise.resolve();

  return { tiers, error, saveFailed, edit, save };
};

const ARENA_SETS_WITHOUT_BOARD: SetSummary[] = [
  ["XLN", "Ixalan", "2018-01-01"],
  ["M19", "Core Set 2019", "2018-07-12"],
  ["GRN", "Guilds of Ravnica", "2018-09-27"],
  ["RNA", "Ravnica Allegiance", "2019-01-17"],
  ["M20", "Core Set 2020", "2019-07-02"],
  ["M21", "Core Set 2021", "2020-06-25"],
  ["AKR", "Amonkhet Remastered", "2020-08-13"],
  ["KLR", "Kaladesh Remastered", "2020-11-12"],
].map(([code, name, startDate]) => ({ code, name, startDate, endDate: startDate, isActive: false }));

const UNKNOWN_RELEASE = "9999";
const SAVE_DELAY_MS = 600;
const EMPTY_TIERS: SetTiers = { scores: {}, order: [] };

const playerTiersKey = (slug: string | undefined) => [PLAYER_SET_TIERS_QUERY, slug];

const TIER_COLUMNS = "set_code,score,position";

const readTiers = async (
  query: PromiseLike<{ data: unknown[] | null; error: Error | null }> | undefined,
): Promise<SetTiers> => {
  if (!query) {
    return EMPTY_TIERS;
  }
  const { data, error } = await query;
  if (error) throw error;
  return ballotFromRows((data ?? []) as BallotRow[]);
};

const saveSetTiers = async (tiers: SetTiers, previous: SetTiers): Promise<void> => {
  if (!supabase) {
    return;
  }
  const userId = await signedInUserId();
  const rows = [];
  for (const [position, code] of tiers.order.entries()) {
    const unchanged = previous.scores[code] === tiers.scores[code] && previous.order.indexOf(code) === position;
    if (!unchanged) {
      rows.push({ user_id: userId, set_code: code, score: tiers.scores[code], position });
    }
  }
  if (rows.length > 0) {
    const { error } = await supabase.from("set_tiers").upsert(rows, { onConflict: "user_id,set_code" });
    if (error) throw error;
  }
  const removed = previous.order.filter((code) => !isPlaced(tiers, code));
  if (removed.length > 0) {
    const { error } = await supabase.from("set_tiers").delete().eq("user_id", userId).in("set_code", removed);
    if (error) throw error;
  }
};
