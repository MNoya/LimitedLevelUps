import { memo, useRef, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { useMyListPath } from "../../auth/useMyListPath";
import type { CardImages } from "../../data/cardImages";
import type { Ballot } from "../../data/setPoll";
import { communityTiers, type CommunityRanking, type PendingSet, type RankedSet } from "../../data/setTierRanking";
import { useLingeringTooltip } from "../../lib/use-lingering-tooltip";
import { Tooltip } from "../Tooltip";
import { FindableText } from "./FindableText";
import { OwnTierChip } from "./OwnTierChip";
import { SetDetailTooltip, ignoreRestoredFocus } from "./SetDetailCard";
import { ReadOnlyTile, SetTiersBoard, type VotingTile } from "./SetTiersBoard";

export const SetRankingBoard = ({
  ranking: { ranked, pending },
  ownScores,
  images,
  header,
  canVote,
  onVote,
  onOpen,
}: {
  ranking: CommunityRanking;
  ownScores: Ballot;
  images: CardImages;
  header: ReactNode;
  canVote: boolean;
  onVote: (code: string, score: number) => void;
  onOpen: (code: string, anchor: DOMRect) => void;
}) => {
  const myListPath = useMyListPath();
  const { openKey, onOpenChange, close } = useLingeringTooltip();
  const entries = [...ranked, ...pending];
  const entryByCode = new Map(entries.map((entry) => [entry.set.code, entry]));
  return (
    <SetTiersBoard
      sets={entries.map(({ set }) => set)}
      tiers={communityTiers(ranked, pending)}
      edit={null}
      header={header}
      voting={{
        onVote,
        skipCaption: NOT_ENOUGH_VOTES_CAPTION,
        lastTile: <RankMoreTile to={myListPath} />,
        renderTile: (tile) => (
          <CommunityTile
            {...tile}
            entry={entryByCode.get(tile.set.code)!}
            images={images}
            ownScore={ownScores[tile.set.code]}
            open={openKey === tile.set.code}
            onOpenChange={onOpenChange}
            onClose={close}
            canVote={canVote}
            onOpen={onOpen}
          />
        ),
      }}
    />
  );
};

const NOT_ENOUGH_VOTES_CAPTION = (
  <>
    NOT
    <br />
    ENOUGH
    <br />
    VOTES
  </>
);

const RankMoreTile = ({ to }: { to: string }) => (
  <Tooltip label="Rank more sets" side="top" delayDuration={0}>
    <Link
      to={to}
      aria-label="Rank more sets"
      className="flex size-[var(--tile-h)] shrink-0 items-center justify-center border border-green text-green transition-colors hover:bg-green/10"
    >
      <Plus size={22} />
    </Link>
  </Tooltip>
);

const CommunityTile = memo(
  ({
    set,
    tooltipOff,
    startDrag,
    entry,
    images,
    ownScore,
    open,
    onOpenChange,
    onClose,
    canVote,
    onOpen,
  }: VotingTile & {
    entry: RankedSet | PendingSet;
    images: CardImages;
    ownScore: number | undefined;
    open: boolean;
    onOpenChange: (code: string, open: boolean) => void;
    onClose: () => void;
    canVote: boolean;
    onOpen: (code: string, anchor: DOMRect) => void;
  }) => {
    const tapped = useRef(false);
    return (
      <SetDetailTooltip
        entry={entry}
        images={images}
        open={open && !tooltipOff}
        onOpenChange={(next) => onOpenChange(set.code, next && !tooltipOff)}
      >
        <button
          type="button"
          aria-label={`Rank ${set.name}`}
          onFocus={ignoreRestoredFocus}
          onPointerDown={(event) => {
            tapped.current = false;
            if (!canVote) {
              return;
            }
            const onTap = () => {
              tapped.current = true;
            };
            startDrag(set.code, event, { swipe: "y", onTap });
          }}
          onClick={(event) => {
            if (tapped.current || event.detail === 0) {
              onClose();
              onOpen(set.code, event.currentTarget.getBoundingClientRect());
            }
          }}
          className="relative flex shrink-0 cursor-grab touch-pan-y select-none hover:brightness-125 [-webkit-touch-callout:none]"
        >
          <ReadOnlyTile set={set}>
            <FindableText text={set.name} />
          </ReadOnlyTile>
          {ownScore === undefined ? null : (
            <OwnTierChip
              score={ownScore}
              className="absolute right-px top-px size-[max(14px,calc(var(--tile-h)*0.24))] text-[length:max(12px,calc(var(--tile-h)*0.19))]"
            />
          )}
        </button>
      </SetDetailTooltip>
    );
  },
);
