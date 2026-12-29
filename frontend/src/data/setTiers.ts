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
import { inStepOrder, isSplit, type Step, type Steps } from "./tierSteps";
import { isRealSeasonSet, parseLocalDate } from "./utils";

export interface SetTiers {
  scores: Ballot;
  order: string[];
  steps?: Steps;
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
  inStepOrder(
    tiers.order.filter((code) => isPlaced(tiers, code) && tierOfVote(tiers.scores[code]) === tier),
    tiers.steps,
  );

export const isPlaced = (tiers: SetTiers, code: string) => code in tiers.scores;

export const tierMembers = (sets: SetSummary[], tiers: SetTiers): Map<Tier, SetSummary[]> => {
  const byCode = new Map(sets.map((set) => [set.code, set]));
  const members = new Map<Tier, SetSummary[]>();
  for (const tier of ALL_TIERS) {
    const placed = setsInTier(tiers, tier).map((code) => byCode.get(code));
    members.set(
      tier,
      placed.filter((set) => set !== undefined),
    );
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
    queryFn: () => readTiers(supabase?.from("public_player_set_tiers").select("*").eq("slug", slug!)),
    enabled: !!slug && enabled,
    staleTime: 60_000,
  });

export const placeSet = (
  tiers: SetTiers,
  code: string,
  score: number,
  before: string | null,
  after: string | null,
  step: Step = 0,
): SetTiers => {
  const others = setsInTier(tiers, tierOfVote(score)).filter((other) => other !== code);
  const steps = { ...tiers.steps };
  delete steps[code];
  if (isSplit(others, steps)) {
    steps[code] = step;
  }
  return {
    scores: { ...tiers.scores, [code]: score },
    order: placeInOrder(tiers.order, code, before, after),
    steps,
  };
};

export const scoreSet = (tiers: SetTiers, code: string, score: number): SetTiers =>
  tiers.scores[code] === score ? tiers : placeSet(tiers, code, score, null, null);

export const clearSet = (tiers: SetTiers, code: string): SetTiers => {
  const scores = { ...tiers.scores };
  delete scores[code];
  const steps = { ...tiers.steps };
  delete steps[code];
  return { scores, order: tiers.order.filter((other) => other !== code), steps };
};

export const releaseOrder = (sets: SetSummary[], tiers: SetTiers): string[] => {
  const releases = new Map(sets.map((set) => [set.code, originalRelease(set)]));
  const releaseOf = (code: string) => releases.get(code) || UNKNOWN_RELEASE;
  return [...tiers.order].sort((a, b) => releaseOf(a).localeCompare(releaseOf(b)));
};

export const arrangeSets = (tiers: SetTiers, order: string[]): SetTiers => ({ ...tiers, order });

export const splitTier = (tiers: SetTiers, tier: Tier): SetTiers => {
  const steps: Steps = {};
  for (const code of setsInTier(tiers, tier)) {
    steps[code] = 0;
  }
  return { ...tiers, steps: { ...tiers.steps, ...steps } };
};

export const joinTier = (tiers: SetTiers, tier: Tier): SetTiers => {
  const joined = setsInTier(tiers, tier);
  const members = new Set(joined);
  const steps = { ...tiers.steps };
  for (const code of joined) {
    delete steps[code];
  }
  let next = 0;
  const order = tiers.order.map((code) => (members.has(code) ? joined[next++] : code));
  return { ...tiers, order, steps };
};

export const setSteps = (tiers: SetTiers, steps: Steps): SetTiers => ({
  ...tiers,
  steps: { ...tiers.steps, ...steps },
});

export const withBrowserTiers = (own: SetTiers, browser: SetTiers): SetTiers => {
  let merged = own;
  for (const code of browser.order) {
    if (!isPlaced(own, code)) {
      merged = placeSet(merged, code, browser.scores[code], null, null);
      const step = browser.steps?.[code];
      if (step !== undefined) {
        merged = setSteps(merged, { [code]: step });
      }
    }
  }
  return merged;
};

export interface SetTiersEdit {
  place: (code: string, score: number, before: string | null, after: string | null, step?: Step) => void;
  score: (code: string, score: number) => void;
  clear: (code: string) => void;
  arrange: (order: string[]) => void;
  split: (tier: Tier) => void;
  join: (tier: Tier) => void;
  setSteps: (steps: Steps) => void;
}

export const editTiersWith = (update: (change: (tiers: SetTiers) => SetTiers) => void): SetTiersEdit => ({
  place: (...placement) => update((tiers) => placeSet(tiers, ...placement)),
  score: (code, score) => update((tiers) => scoreSet(tiers, code, score)),
  clear: (code) => update((tiers) => clearSet(tiers, code)),
  arrange: (order) => update((tiers) => arrangeSets(tiers, order)),
  split: (tier) => update((tiers) => splitTier(tiers, tier)),
  join: (tier) => update((tiers) => joinTier(tiers, tier)),
  setSteps: (steps) => update((tiers) => setSteps(tiers, steps)),
});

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
    const readOwn = () => readTiers(supabase?.from("set_tiers").select("*"));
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

  const edit = editTiersWith((change) => setTiers((current) => current && change(current)));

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

interface TierRowData extends BallotRow {
  step?: Step | null;
}

const readTiers = async (
  query: PromiseLike<{ data: unknown[] | null; error: Error | null }> | undefined,
): Promise<SetTiers> => {
  if (!query) {
    return EMPTY_TIERS;
  }
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []) as TierRowData[];
  const steps: Steps = {};
  for (const { set_code, step } of rows) {
    if (step !== null && step !== undefined) {
      steps[set_code] = step;
    }
  }
  return { ...ballotFromRows(rows), steps };
};

export const changedRows = (tiers: SetTiers, previous: SetTiers): TierRowData[] => {
  const savesSteps = hasSteps(tiers) || hasSteps(previous);
  const rows: TierRowData[] = [];
  for (const [position, code] of tiers.order.entries()) {
    const unchanged =
      previous.scores[code] === tiers.scores[code] &&
      previous.order.indexOf(code) === position &&
      previous.steps?.[code] === tiers.steps?.[code];
    if (!unchanged) {
      const row = { set_code: code, score: tiers.scores[code], position };
      rows.push(savesSteps ? { ...row, step: tiers.steps?.[code] ?? null } : row);
    }
  }
  return rows;
};

const hasSteps = (tiers: SetTiers) => Object.keys(tiers.steps ?? {}).length > 0;

const saveSetTiers = async (tiers: SetTiers, previous: SetTiers): Promise<void> => {
  if (!supabase) {
    return;
  }
  const userId = await signedInUserId();
  const rows = changedRows(tiers, previous).map((row) => ({ user_id: userId, ...row }));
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
