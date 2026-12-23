import { useCallback, useMemo, useState } from "react";
import { DevStatePanel } from "../DevStatePanel";
import { ErrorState } from "../ErrorState";
import { RankingLayoutToggle, type RankingLayout } from "./RankingLayoutToggle";
import { SetRankingBoard } from "./SetRankingBoard";
import { SetRankingRows } from "./SetRankingRows";
import { SetRankingShare } from "./SetRankingShare";
import { HeadingRow, SetTiersHeading } from "./SetTiersHeading";
import { VoteCard } from "./VoteCard";
import { useCardImageMap } from "../../data/cardImages";
import { withDevVotes } from "../../data/fakeSetVotes";
import { useSets } from "../../data/hooks";
import { setBrand } from "../../data/setBrands";
import type { Ballot } from "../../data/setPoll";
import { rankSets, useSetTierRanking, type PendingSet, type RankedSet } from "../../data/setTierRanking";
import { rankableSets } from "../../data/setTiers";
import { COMMUNITY_VOTES, setCommunityVotes, useCommunityVotes } from "../../data/setTiersDevState";
import type { SetTiersBallot } from "../../data/useSetTiersBallot";
import { usePreference } from "../../lib/use-preference";

export const CommunityRanking = ({ ballot }: { ballot: SetTiersBallot }) => {
  const [layout, setLayout] = usePreference<RankingLayout>("set-tiers:community-layout", "rows");
  const [voteTarget, setVoteTarget] = useState<{ code: string; anchor: DOMRect } | null>(null);
  const devVotes = useCommunityVotes();
  const { data: sets, error: setsError } = useSets();
  const arenaSets = useMemo(() => (sets ? rankableSets(sets) : null), [sets]);
  const { data: rows, error: rankingError } = useSetTierRanking(arenaSets);
  const { tiers: own, error: ownError, edit, signIn } = ballot;
  const ownScores = own?.scores ?? NO_SCORES;
  const ranking = useMemo(
    () => (arenaSets && rows ? rankSets(import.meta.env.DEV ? withDevVotes(rows, devVotes) : rows, arenaSets) : null),
    [arenaSets, rows, devVotes],
  );
  const artCards = useMemo(() => (ranking ? artCardsOf([...ranking.ranked, ...ranking.pending]) : []), [ranking]);
  const images = useCardImageMap(artCards);
  const error = setsError ?? rankingError ?? ownError;
  const closeVote = useCallback(() => setVoteTarget(null), []);
  const canVote = own !== null;
  const openVote = useCallback(
    (code: string, anchor: DOMRect) => {
      if (canVote) {
        setVoteTarget({ code, anchor });
      }
    },
    [canVote],
  );
  const votedEntry =
    voteTarget && ranking
      ? [...ranking.ranked, ...ranking.pending].find((entry) => entry.set.code === voteTarget.code)
      : undefined;

  const heading = (
    <SetTiersHeading
      active="community"
      title="Community Set Ranking"
      action={
        ranking ? (
          <>
            {ranking.ranked.length > 0 ? (
              <SetRankingShare ranked={ranking.ranked} layout={layout} images={images} />
            ) : null}
            <RankingLayoutToggle value={layout} onChange={setLayout} />
          </>
        ) : null
      }
      signIn={signIn ? { label: "LOG IN TO ADD YOUR VOTES", onSignIn: signIn } : null}
    />
  );

  return (
    <>
      {ranking ? null : <HeadingRow>{heading}</HeadingRow>}
      {error ? <ErrorState error={error} compact /> : null}
      {ranking && layout === "tiers" ? (
        <SetRankingBoard
          ranking={ranking}
          ownScores={ownScores}
          images={images}
          header={heading}
          canVote={canVote}
          onVote={edit.score}
          onOpen={openVote}
        />
      ) : null}
      {ranking && layout === "rows" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2 lg:gap-[14px]">
          <HeadingRow>{heading}</HeadingRow>
          <SetRankingRows ranking={ranking} ownScores={ownScores} images={images} onOpen={openVote} />
        </div>
      ) : null}
      {voteTarget && votedEntry ? (
        <VoteCard
          entry={votedEntry}
          images={images}
          anchor={voteTarget.anchor}
          score={ownScores[voteTarget.code]}
          onVote={(score) => edit.score(voteTarget.code, score)}
          onClose={closeVote}
        />
      ) : null}
      <DevStatePanel
        title="DEV - COMMUNITY"
        options={COMMUNITY_VOTES}
        value={devVotes}
        onChange={setCommunityVotes}
        liveValue="real"
      />
    </>
  );
};

const NO_SCORES: Ballot = {};

const artCardsOf = (entries: (RankedSet | PendingSet)[]) =>
  entries.map(({ set }) => ({ name: setBrand(set.code)?.artCard ?? null, set: set.code }));
