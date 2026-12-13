import { useCallback, useMemo } from "react";
import { PageShell } from "../components/PageShell";
import { Container } from "../components/Container";
import { useSetArt } from "../components/setPoll/parts";
import { TierBoard } from "../components/setPoll/TierBoard";
import type { CommunityNotice } from "../components/setPoll/CommunityRanking";
import { useAuth } from "../auth/useAuth";
import { DevStatePanel } from "../components/DevStatePanel";
import { SetTierListButton } from "../components/setPoll/SetTierListLinks";
import { ballotComplete, communityResults, useBallot, withOwnScores, type CommunityResult } from "../data/setPoll";
import { useBallotSync, usePollResults, usePollStatus, type PollStatus } from "../data/setPollApi";
import { supabase } from "../data/supabase";
import {
  LOCKED_PREVIEW,
  SET_POLL_PHASES,
  resultsVisible,
  setSetPollPhase,
  useSetPollPhase,
  type SetPollPhase,
} from "../data/setPollDevState";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { setTiersPath } from "../data/setTiersMeta";
import { SET_POLL_TITLE } from "../data/pageTitles";

export function SetPollPage() {
  const { ballot, order, skipped, placeAt, skip, clearScore, reset, replace } = useBallot();
  const { user, loading: authLoading, signIn } = useAuth();
  const images = useSetArt();
  const statusQuery = usePollStatus();
  const fetchedStatus = statusQuery.data;
  const open = !fetchedStatus || Date.now() < fetchedStatus.closesAt.getTime();
  const status = useBallotSync({
    ballot,
    order,
    replace,
    open,
    status: fetchedStatus,
    statusUpdatedAt: statusQuery.dataUpdatedAt,
  });

  const phase = useSetPollPhase();
  const complete = ballotComplete(ballot, skipped);
  const visible = resultsVisible(phase, complete);
  const forcedResults = phase === "results";
  const forcedLocked = phase === "locked";
  const resultsQuery = usePollResults(visible && !forcedResults && !forcedLocked && !!status?.unlocked);
  const { refetch: refetchStatus } = statusQuery;
  const { refetch: refetchResults } = resultsQuery;
  const retry = useCallback(() => {
    refetchStatus();
    refetchResults();
  }, [refetchStatus, refetchResults]);
  const statusFailed = statusQuery.isError;
  const { data: fetchedResults, isError: resultsFailed } = resultsQuery;
  const notice = useMemo(
    () => communityNotice({ phase, status, statusFailed, fetchedResults, resultsFailed, retry }),
    [phase, status, statusFailed, fetchedResults, resultsFailed, retry],
  );
  const shownResults = useMemo(() => {
    if (!visible) {
      return null;
    }
    const base = forcedResults ? communityResults({}) : (fetchedResults ?? []);
    return withOwnScores(notice ? [] : base, ballot);
  }, [visible, forcedResults, fetchedResults, notice, ballot]);
  const voters = forcedLocked ? LOCKED_PREVIEW.voters : (status?.voters ?? null);
  const askSignIn = complete && !authLoading && !user && !!supabase;
  const { slug: ownSlug } = useOwnPlayerSlug();

  return (
    <PageShell {...SET_POLL_TITLE} fillPhone>
      <Container className="wrapped-story flex min-h-0 flex-1 flex-col py-3 lg:py-8">
        <TierBoard
          ballot={ballot}
          order={order}
          skipped={skipped}
          onPlace={placeAt}
          onSkip={skip}
          onClear={clearScore}
          onReset={reset}
          results={shownResults}
          voters={voters}
          notice={notice}
          onSignIn={askSignIn ? signIn : null}
          images={images}
          headerAction={ownSlug ? <SetTierListButton path={setTiersPath(ownSlug)} /> : null}
        />
      </Container>
      <SetPollDevPanel />
    </PageShell>
  );
}

function SetPollDevPanel() {
  const phase = useSetPollPhase();
  return (
    <DevStatePanel
      title="DEV - RESULTS"
      options={SET_POLL_PHASES}
      value={phase}
      onChange={setSetPollPhase}
      liveValue="live"
    />
  );
}

function communityNotice({
  phase,
  status,
  statusFailed,
  fetchedResults,
  resultsFailed,
  retry,
}: {
  phase: SetPollPhase;
  status: PollStatus | undefined;
  statusFailed: boolean;
  fetchedResults: CommunityResult[] | undefined;
  resultsFailed: boolean;
  retry: () => void;
}): CommunityNotice | null {
  if (phase === "locked") {
    return { kind: "locked", ...LOCKED_PREVIEW };
  }
  if (phase === "results") {
    return null;
  }
  if (!status) {
    return statusFailed ? { kind: "error", onRetry: retry } : { kind: "loading" };
  }
  if (!status.unlocked) {
    const unlockPending = status.voters >= status.minVoters;
    return unlockPending ? { kind: "loading" } : { kind: "locked", voters: status.voters, unlockAt: status.minVoters };
  }
  if (!fetchedResults) {
    return resultsFailed ? { kind: "error", onRetry: retry } : { kind: "loading" };
  }
  return null;
}
