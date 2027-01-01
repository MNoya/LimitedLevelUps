import type { ReactNode } from "react";
import { Check, CircleAlert, Trophy } from "lucide-react";

import { cn } from "../../../lib/utils";
import { Tooltip } from "../../Tooltip";
import { basicCount, DECK_SIZE, typeTally, type DailySealedBuild, type PoolEntry } from "../../../data/dailySealed";
import { playedIndexes } from "../../../data/dailySealedBallot";
import type { BuilderView } from "../../../pages/DailySealedPage";
import { DockButton } from "../shared";

export const VoteButton = ({ view, buildKey, voted }: { view: BuilderView; buildKey: string; voted: boolean }) => {
  if (voted) {
    return (
      <span className="flex h-9 items-center gap-2 rounded-md border border-gold bg-gold px-3 font-display text-[14px] tracking-[0.14em] text-bg">
        <Check size={16} strokeWidth={3} />
        VOTED
      </span>
    );
  }
  if (view.votes.phase === "building") {
    return null;
  }
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        view.votes.cast(buildKey);
      }}
      className={cn(GOLD_CTA, "flex h-9 items-center gap-2 px-3")}
    >
      <Trophy size={16} />
      VOTE
    </button>
  );
};

export const VoteDock = ({ view, buildKey, phone }: { view: BuilderView; buildKey: string; phone: boolean }) => {
  const voted = view.votes.ownVote === buildKey;
  if (view.votes.phase === "building" && !voted) {
    return null;
  }
  return (
    <div
      className={cn(
        "pointer-events-none fixed z-30 flex -translate-x-1/2 justify-center [&>*]:pointer-events-auto",
        phone ? "bottom-20 left-1/2" : "bottom-9",
      )}
      style={phone ? undefined : { left: `calc(50% + ${RAIL_WIDTH / 2}px)` }}
    >
      <DockButton
        tone={voted ? "voted" : "vote"}
        disabled={voted}
        onClick={() => view.votes.cast(buildKey)}
        icon={voted ? <Check size={phone ? 16 : 18} strokeWidth={3} /> : <Trophy size={phone ? 16 : 18} />}
        label={voted ? "VOTED" : "VOTE FOR THIS BUILD"}
        compact={phone}
      />
    </div>
  );
};

export const RAIL_WIDTH = 300;

export const isOversize = (build: DailySealedBuild) => cardCount(build) > DECK_SIZE;

export const OversizeTag = ({ build }: { build: DailySealedBuild }) => {
  if (!isOversize(build)) {
    return null;
  }
  const cards = cardCount(build);
  return (
    <Tooltip label={`This deck has ${cards} cards, more than ${DECK_SIZE}`} side="bottom">
      <span className="flex h-7 items-center gap-1.5 rounded border border-red/60 bg-red/10 px-2 font-display text-[13px] tracking-[0.12em] text-red">
        <CircleAlert size={14} />
        {cards} CARDS
      </span>
    </Tooltip>
  );
};

export const HeaderLabel = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={cn("font-display text-[13px] tracking-[0.14em] text-subtle", className)}>{children}</span>
);

export const entriesOf = (view: BuilderView, indexes: number[]): PoolEntry[] =>
  indexes.map((index) => ({ index, card: view.pool.cards[index] }));

export const BuildTypeTally = ({
  view,
  build,
  className,
}: {
  view: BuilderView;
  build: DailySealedBuild;
  className?: string;
}) => <TypeTally entries={entriesOf(view, [...playedIndexes(view.pool, build)])} className={className} />;

export const TypeTally = ({ entries, className }: { entries: PoolEntry[]; className?: string }) => (
  <span className={cn("flex items-center gap-4", className)}>
    {typeTally(entries)
      .filter((group) => group.key !== "land")
      .map((group) => (
        <Tooltip key={group.key} label={group.label} side="bottom">
          <span className="flex h-6 items-center gap-1.5 text-text">
            <i className={`ms ms-${group.ms} relative -top-px leading-none`} style={{ fontSize: 17 }} />
            <span className="font-num text-[15px] leading-none">{group.count}</span>
          </span>
        </Tooltip>
      ))}
  </span>
);

const cardCount = (build: DailySealedBuild) => build.main.length + basicCount(build.basics);

const GOLD_CTA =
  "rounded-md border border-gold/70 bg-gold/10 font-display text-[13px] tracking-[0.12em] text-gold transition-colors hover:bg-gold/20 active:bg-gold/30";
