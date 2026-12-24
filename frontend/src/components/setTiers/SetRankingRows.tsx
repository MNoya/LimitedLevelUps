import { memo } from "react";
import { Plus } from "lucide-react";
import type { CardImages } from "../../data/cardImages";
import { tierOfAverage, type Ballot } from "../../data/setPoll";
import type { CommunityRanking } from "../../data/setTierRanking";
import { SetGlyph } from "../Brand";
import { TierHistogram } from "../setPoll/CommunityRanking";
import { BlurredSetArt, ScoreNumber, TierChip } from "../setPoll/parts";
import { Tooltip } from "../Tooltip";
import { FindableText } from "./FindableText";
import { OwnTierChip } from "./OwnTierChip";
import { PendingSets } from "./PendingSets";
import { ignoreRestoredFocus } from "./SetDetailCard";
import { SetNameTooltip } from "./SetNameTooltip";
import { MedalRank, SetLogo } from "./rankingParts";

export const SetRankingRows = memo(
  ({
    ranking: { ranked, pending },
    ownScores,
    images,
    onOpen,
  }: {
    ranking: CommunityRanking;
    ownScores: Ballot;
    images: CardImages;
    onOpen: (code: string, anchor: DOMRect) => void;
  }) => {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <ol className="[--logo-base:28px] [--logo-most:35px] [--logo-widest:150px] [--name-size:17px] lg:[--logo-base:36px] lg:[--logo-most:47px] lg:[--logo-widest:150px] xl:[--logo-base:40px] xl:[--logo-widest:192px] lg:[--name-size:22px] min-[1600px]:[--logo-base:52px] min-[1600px]:[--logo-most:53px] min-[1600px]:[--logo-widest:250px] min-[1600px]:[--name-size:26px] lg:columns-2 lg:gap-4">
          {ranked.map((entry, index) => {
            return (
              <li
                key={entry.set.code}
                className="relative mb-1 flex h-12 break-inside-avoid items-stretch overflow-hidden border border-border2 bg-surface lg:mb-1.5 lg:h-[58px] min-[1600px]:h-[68px]"
              >
                <BlurredSetArt set={entry.set} images={images} loading="lazy" />
                <MedalRank rank={index + 1} className="w-[34px] text-[20px] lg:w-12 lg:text-[26px]" />
                <span className="relative ml-[5.5%] flex w-7 shrink-0 items-center justify-center lg:ml-[3.5%] lg:w-9 min-[1600px]:ml-[5%] min-[1600px]:w-11">
                  <SetGlyph code={entry.set.code} size="clamp(26px, 2.2vw, 40px)" className="text-white" />
                  <FindableText text={entry.set.code} />
                </span>
                <span className="relative flex min-w-0 flex-1 items-center justify-center px-1 lg:px-3">
                  <SetLogo set={entry.set} loading="lazy" />
                  <SetNameTooltip set={entry.set} />
                </span>
                <span className="relative flex w-[100px] shrink-0 items-center border-l border-white/10 bg-black/30 px-3 max-lg:hidden xl:w-[148px] xl:px-4 min-[1600px]:w-[200px] min-[1600px]:px-6">
                  <TierHistogram counts={entry.tierHistogram} />
                </span>
                <span className="relative flex shrink-0 items-center justify-center gap-2 lg:border-l lg:border-white/10 lg:px-2.5 xl:gap-3 xl:px-4 min-[1600px]:gap-4 min-[1600px]:px-6">
                  <TierChip
                    tier={tierOfAverage(entry.average)}
                    className="size-7 text-[20px] lg:size-9 lg:text-[26px]"
                  />
                  <ScoreNumber
                    keepDecimal
                    score={entry.average}
                    className="w-9 text-center text-[28px] lg:w-12 lg:text-[34px]"
                  />
                </span>
                <OwnTierButton
                  name={entry.set.name}
                  score={ownScores[entry.set.code]}
                  onOpen={(anchor) => onOpen(entry.set.code, anchor)}
                />
              </li>
            );
          })}
        </ol>
        <PendingSets pending={pending} ownScores={ownScores} images={images} onOpen={onOpen} />
      </div>
    );
  },
);

const OwnTierButton = ({
  name,
  score,
  onOpen,
}: {
  name: string;
  score: number | undefined;
  onOpen: (anchor: DOMRect) => void;
}) => (
  <Tooltip
    label={score === undefined ? "Add your vote" : "Change your vote"}
    side="top"
    delayDuration={VOTE_HINT_DELAY_MS}
    className="text-[14px]"
  >
    <button
      type="button"
      onFocus={ignoreRestoredFocus}
      aria-label={`Rank ${name}`}
      onClick={(event) => onOpen(event.currentTarget.getBoundingClientRect())}
      className="group relative flex w-10 shrink-0 flex-col items-center justify-center gap-0.5 text-center font-display leading-none transition-colors hover:bg-white/10 lg:w-11 lg:border-l lg:border-white/10 xl:w-14 min-[1600px]:w-[72px]"
    >
      {score === undefined ? (
        <Plus size={16} className="text-subtle/60 transition-colors group-hover:text-text" />
      ) : (
        <>
          <OwnTierChip score={score} className="w-6 py-px text-[14px] lg:w-7 lg:text-[16px]" />
          <span className="text-[12px] tracking-[0.08em] text-subtle">YOU</span>
        </>
      )}
    </button>
  </Tooltip>
);

const VOTE_HINT_DELAY_MS = 1000;
