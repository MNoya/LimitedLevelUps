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
  return (
    <span className={cn("relative isolate flex w-[224px] flex-col overflow-hidden rounded-md bg-black", className)}>
      <SetArt set={entry.set} images={images} className="absolute inset-0 -z-10 brightness-[0.6]" />
      <span className="absolute inset-0 -z-10 bg-gradient-to-b from-black/10 via-black/55 to-black/90" />
      <span className="flex h-[84px] items-center justify-center px-6 [--logo-base:44px] [--logo-most:58px] [--logo-widest:180px] [--name-size:22px]">
        <SetLogo set={entry.set} />
      </span>
      {format ? <span className="-mt-3 pb-3.5 text-center text-[13px] leading-none text-text">{format}</span> : null}
      <span className="flex flex-col gap-2.5 px-3 pb-3">
        <span className="flex items-baseline justify-between">
          {ranked ? <ScoreNumber keepDecimal score={ranked.average} className="text-[30px]" /> : null}
          <span className="font-display text-[18px] uppercase leading-none tracking-[0.1em] text-text">
            {votesLabel(entry.votes)}
          </span>
        </span>
        {ranked ? <TierHistogram counts={ranked.tierHistogram} plain /> : null}
        {children}
      </span>
    </span>
  );
};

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
