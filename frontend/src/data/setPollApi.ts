import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useAuth } from "../auth/useAuth";
import { DEV_AUTH_USER } from "./devAuth";
import { supabase } from "./supabase";
import {
  POLL_SETS,
  TIERS,
  communityResults,
  mockVoterCount,
  type Ballot,
  type CommunityResult,
} from "./setPoll";
import { SET_POLL_YEAR } from "./setPollMeta";

export interface PollStatus {
  voters: number;
  minVoters: number;
  closesAt: Date;
  unlocked: boolean;
}

export const usePollStatus = () =>
  useQuery({
    queryKey: STATUS_KEY,
    queryFn: fetchStatus,
    staleTime: 30_000,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });

export const usePollResults = (enabled: boolean) =>
  useQuery({
    queryKey: RESULTS_KEY,
    queryFn: fetchResults,
    enabled,
    staleTime: 30_000,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });

export function useBallotSync({
  ballot,
  order,
  replace,
  open,
  status,
  statusUpdatedAt,
}: {
  ballot: Ballot;
  order: string[];
  replace: (scores: Ballot, order: string[]) => void;
  open: boolean;
  status: PollStatus | undefined;
  statusUpdatedAt: number;
}): PollStatus | undefined {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [serverVote, setServerVote] = useState<ServerVote | null>(null);
  const saved = useRef<string | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId || !supabase) {
      return;
    }
    let cancelled = false;
    fetchOwnBallot().then(
      (server) => {
        if (cancelled) {
          return;
        }
        if (Object.keys(ballot).length === 0 && server.order.length > 0) {
          replace(server.scores, server.order);
        }
        saved.current = signature(server.scores, server.order);
        const voted = hasVote(server.scores);
        setServerVote({ userId, voted, votedBefore: voted, changedAt: 0 });
        setLoadedFor(userId);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId || loadedFor !== userId || !open) {
      return;
    }
    const next = signature(ballot, order);
    if (next === saved.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      saveBallot(ballot, order).then(
        () => {
          saved.current = next;
          recordSavedVote(setServerVote, userId, hasVote(ballot));
          queryClient.invalidateQueries({ queryKey: STATUS_KEY });
          queryClient.invalidateQueries({ queryKey: RESULTS_KEY });
        },
        () => undefined,
      );
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ballot, order, userId, loadedFor, open]);

  if (!status || !open || !serverVote || serverVote.userId !== userId) {
    return status;
  }
  return { ...status, voters: votersWithOwnBallot(status, statusUpdatedAt, serverVote, hasVote(ballot)) };
}

interface ServerVote {
  userId: string;
  voted: boolean;
  votedBefore: boolean;
  changedAt: number;
}

const STATUS_KEY = ["set-poll-status", SET_POLL_YEAR];
const RESULTS_KEY = ["set-poll-results", SET_POLL_YEAR];
const REFRESH_MS = 60_000;
const SAVE_DELAY_MS = 600;

interface StatusRow {
  voters: number;
  min_voters: number;
  closes_at: string;
  unlocked: boolean;
}

interface ResultRow {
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

interface BallotRow {
  set_code: string;
  score: number;
  position: number;
}

const fetchStatus = async (): Promise<PollStatus> => {
  if (!supabase) {
    return { voters: mockVoterCount(), minVoters: 10, closesAt: new Date("2027-01-01T04:59:59Z"), unlocked: true };
  }
  const { data, error } = await supabase
    .from("public_set_poll_status")
    .select("voters,min_voters,closes_at,unlocked")
    .eq("year", SET_POLL_YEAR)
    .limit(1);
  if (error) throw error;
  const row = (data as StatusRow[] | null)?.[0];
  if (!row) throw new Error(`No Set of the Year poll for ${SET_POLL_YEAR}`);
  return { voters: row.voters, minVoters: row.min_voters, closesAt: new Date(row.closes_at), unlocked: row.unlocked };
};

const fetchResults = async (): Promise<CommunityResult[]> => {
  if (!supabase) {
    return communityResults({});
  }
  const { data, error } = await supabase
    .from("public_set_poll_results")
    .select("set_code,votes,average,tier_s,tier_a,tier_b,tier_c,tier_d,tier_f")
    .eq("year", SET_POLL_YEAR);
  if (error) throw error;
  const rows = new Map(((data ?? []) as ResultRow[]).map((row) => [row.set_code, row]));
  const results = POLL_SETS.map((set) => {
    const row = rows.get(set.code);
    return {
      set,
      votes: row?.votes ?? 0,
      average: row?.average ?? 0,
      tierHistogram: TIERS.map((tier) => (row ? row[`tier_${tier.label.toLowerCase()}` as keyof ResultRow] : 0)),
      ownScore: null,
    } as CommunityResult;
  });
  return results.sort((a, b) => b.average - a.average);
};

const fetchOwnBallot = async (): Promise<{ scores: Ballot; order: string[] }> => {
  const { data, error } = await supabase!
    .from("set_poll_ballots")
    .select("set_code,score,position")
    .eq("year", SET_POLL_YEAR);
  if (error) throw error;
  const rows = ((data ?? []) as BallotRow[]).sort((a, b) => a.position - b.position);
  const scores: Ballot = {};
  for (const row of rows) {
    scores[row.set_code] = row.score;
  }
  return { scores, order: rows.map((row) => row.set_code) };
};

const saveBallot = async (ballot: Ballot, order: string[]): Promise<void> => {
  const userId = await signedInUserId();
  const placed = order.filter((code) => ballot[code]);
  const rows = placed.map((code, position) => ({
    user_id: userId,
    year: SET_POLL_YEAR,
    set_code: code,
    score: ballot[code],
    position,
  }));
  if (rows.length > 0) {
    const { error } = await supabase!.from("set_poll_ballots").upsert(rows, { onConflict: "user_id,year,set_code" });
    if (error) throw error;
  }
  const removed = POLL_SETS.map((set) => set.code).filter((code) => !ballot[code]);
  if (removed.length > 0) {
    const { error } = await supabase!
      .from("set_poll_ballots")
      .delete()
      .eq("user_id", userId)
      .eq("year", SET_POLL_YEAR)
      .in("set_code", removed);
    if (error) throw error;
  }
};

const hasVote = (ballot: Ballot) => Object.values(ballot).some(Boolean);

const recordSavedVote = (
  setServerVote: (update: (previous: ServerVote | null) => ServerVote | null) => void,
  userId: string,
  voted: boolean,
) =>
  setServerVote((previous) => {
    if (!previous || previous.userId !== userId || previous.voted === voted) {
      return previous;
    }
    return { userId, voted, votedBefore: previous.voted, changedAt: Date.now() };
  });

const votersWithOwnBallot = (
  status: PollStatus,
  statusUpdatedAt: number,
  serverVote: ServerVote,
  votedLocally: boolean,
) => {
  const statusSawChange = statusUpdatedAt >= serverVote.changedAt;
  const countedByServer = statusSawChange ? serverVote.voted : serverVote.votedBefore;
  return status.voters - Number(countedByServer) + Number(votedLocally);
};

const signature = (ballot: Ballot, order: string[]) =>
  JSON.stringify(order.filter((code) => ballot[code]).map((code) => [code, ballot[code]]));

const signedInUserId = async (): Promise<string> => {
  const userId = DEV_AUTH_USER?.id ?? (await supabase!.auth.getSession()).data.session?.user.id;
  if (!userId) throw new Error("Not authenticated");
  return userId;
};
