import type { FocusEvent, ReactNode } from "react";
import type { CardImages } from "../../data/cardImages";
import { draftFormat } from "../../data/draftFormats";
import { votesLabel } from "../../data/setPoll";
import type { PendingSet, RankedSet } from "../../data/setTierRanking";
import { cn } from "../../lib/utils";
import { TierHistogram } from "../setPoll/CommunityRanking";
import { ScoreNumber, SetArt } from "../setPoll/parts";
import { Tooltip } from "../Tooltip";
import { SetLogo } from "./rankingParts";

export const SetDetailCard = ({
  entry,
  images,
  className,
  children,
}: {
  entry: RankedSet | PendingSet;
  images: CardImages;
  className?: string;
  children?: ReactNode;
}) => {
  const ranked = "average" in entry ? entry : null;
  const format = draftFormat(entry.set.code);
  const formatLabel = format ? <span className={cn(CARD_LABEL, "relative")}>{format}</span> : null;
  return (
    <span className={cn("relative isolate flex w-[224px] flex-col overflow-hidden rounded-md bg-black", className)}>
      <SetArt set={entry.set} images={images} className="absolute inset-0 -z-10 brightness-[0.6]" />
      <span className="absolute inset-0 -z-10 bg-gradient-to-b from-black/10 via-black/55 to-black/90" />
      <span
        className={cn(
          "flex h-[84px] flex-col items-center justify-center gap-1 px-6 [--logo-base:44px] [--logo-widest:180px] [--name-size:22px]",
          ranked && format ? "pb-1 [--logo-most:42px]" : "[--logo-most:58px]",
        )}
      >
        <SetLogo set={entry.set} />
        {ranked ? formatLabel : null}
      </span>
      <span className="flex flex-col gap-2.5 px-3 pb-3">
        <span className="flex items-baseline justify-between">
          {ranked ? <ScoreNumber keepDecimal score={ranked.average} className="text-[30px]" /> : null}
          <span className={CARD_LABEL}>{votesLabel(entry.votes)}</span>
          {ranked ? null : formatLabel}
        </span>
        {ranked ? <TierHistogram counts={ranked.tierHistogram} plain /> : null}
        {children}
      </span>
    </span>
  );
};

const CARD_LABEL = "font-display text-[18px] uppercase leading-none tracking-[0.1em] text-text";

export const SetDetailTooltip = ({
  entry,
  images,
  open,
  onOpenChange,
  children,
}: {
  entry: RankedSet | PendingSet;
  images: CardImages;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) => (
  <Tooltip
    label={<SetDetailCard entry={entry} images={images} />}
    side="top"
    delayDuration={0}
    className="p-0"
    open={open}
    onOpenChange={onOpenChange}
  >
    {children}
  </Tooltip>
);

export const ignoreRestoredFocus = (event: FocusEvent<HTMLElement>) => {
  if (event.relatedTarget === null) {
    event.preventDefault();
  }
};
