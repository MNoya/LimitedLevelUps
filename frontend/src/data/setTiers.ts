import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { SetSummary } from "../types/leaderboard";
import { PLAYER_SET_TIERS_QUERY } from "./setTiersMeta";
import {
  SKIP_TIER,
  TIERS,
  ballotFromRows,
  placeInOrder,
  tierOfScore,
  type Ballot,
  type BallotRow,
  type Tier,
} from "./setPoll";
import { signedInUserId } from "./setPollApi";
import { supabase } from "./supabase";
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
  return released.sort(newestYearThenReleaseOrder);
};

const newestYearThenReleaseOrder = (a: SetSummary, b: SetSummary): number => {
  const byYear = b.startDate.slice(0, 4).localeCompare(a.startDate.slice(0, 4));
  return byYear !== 0 ? byYear : a.startDate.localeCompare(b.startDate);
};

export const setsInTier = (tiers: SetTiers, tier: Tier): string[] => {
  if (tier === SKIP_TIER) {
    return tiers.order.filter((code) => tiers.scores[code] === SKIP_TIER.score);
  }
  return tiers.order.filter((code) => tiers.scores[code] && tierOfScore(tiers.scores[code]) === tier);
};

export const isPlaced = (tiers: SetTiers, code: string) => code in tiers.scores;

export const tierMembers = (sets: SetSummary[], tiers: SetTiers): Map<Tier, SetSummary[]> => {
  const byCode = new Map(sets.map((set) => [set.code, set]));
  const members = new Map<Tier, SetSummary[]>([...TIERS, SKIP_TIER].map((tier) => [tier, []]));
  for (const code of tiers.order) {
    const set = byCode.get(code);
    if (set && isPlaced(tiers, code)) {
      const tier = tiers.scores[code] === SKIP_TIER.score ? SKIP_TIER : tierOfScore(tiers.scores[code]);
      members.get(tier)!.push(set);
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

export interface SetTiersEdit {
  place: (code: string, score: number, before: string | null, after: string | null) => void;
  clear: (code: string) => void;
}

export const useOwnSetTiers = (slug: string | undefined, enabled: boolean) => {
  const queryClient = useQueryClient();
  const [tiers, setTiers] = useState<SetTiers | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const saver = useRef<TierSaver | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    readTiers(supabase?.from("set_tiers").select(TIER_COLUMNS)).then(
      (own) => {
        if (cancelled) {
          return;
        }
        saver.current = new TierSaver(own, setError, () =>
          queryClient.invalidateQueries({ queryKey: playerTiersKey(slug) }),
        );
        setTiers(own);
      },
      (failure: Error) => !cancelled && setError(failure),
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, slug, queryClient]);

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

  const place = (code: string, score: number, before: string | null, after: string | null) =>
    setTiers((current) =>
      current
        ? { scores: { ...current.scores, [code]: score }, order: placeInOrder(current.order, code, before, after) }
        : current,
    );

  const clear = (code: string) =>
    setTiers((current) => {
      if (!current) {
        return current;
      }
      const scores = { ...current.scores };
      delete scores[code];
      return { scores, order: current.order.filter((other) => other !== code) };
    });

  const save = () => saver.current?.flush() ?? Promise.resolve();

  return { tiers, error, edit: { place, clear }, save };
};

class TierSaver {
  latest: SetTiers;
  private sent: SetTiers;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    initial: SetTiers,
    private onError: (error: Error) => void,
    private onSaved: () => void,
  ) {
    this.latest = initial;
    this.sent = initial;
  }

  flush(): Promise<void> {
    const next = this.latest;
    const previous = this.sent;
    if (next === previous) {
      return this.queue;
    }
    this.sent = next;
    this.queue = this.queue
      .then(() => saveSetTiers(next, previous))
      .then(this.onSaved, (failure: Error) => {
        if (this.sent === next) {
          this.sent = previous;
        }
        this.onError(failure);
      });
    return this.queue;
  }
}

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
