import { useMemo, useState } from "react";
import { useCardImageMap, type CardImages } from "../../data/cardImages";
import { withDevVotes } from "../../data/fakeSetVotes";
import { setBrand } from "../../data/setBrands";
import { tierColor } from "../../data/setPoll";
import {
  communityGaps,
  rankSets,
  hasEnoughToCompare,
  useSetTierRanking,
  type CommunityGap,
} from "../../data/setTierRanking";
import type { SetTiers } from "../../data/setTiers";
import { useCommunityVotes } from "../../data/setTiersDevState";
import { MOUSE_HOVERS } from "../../lib/pointer";
import type { SetSummary } from "../../types/leaderboard";
import { SetGlyph } from "../Brand";
import { BlurredSetArt, TierChip } from "../setPoll/parts";
import { FindableText } from "./FindableText";
import { SetLogo } from "./rankingParts";
import { SetDetailTooltip } from "./SetDetailCard";

export const CommunityGaps = ({ sets, tiers }: { sets: SetSummary[]; tiers: SetTiers }) => {
  const devVotes = useCommunityVotes();
  const { data: rows, error } = useSetTierRanking(sets);
  const ranked = useMemo(
    () => (rows ? rankSets(import.meta.env.DEV ? withDevVotes(rows, devVotes) : rows, sets).ranked : []),
    [rows, sets, devVotes],
  );
  const gaps = useMemo(() => communityGaps(tiers, ranked), [tiers, ranked]);
  const artCards = useMemo(
    () => gaps.map(({ entry: { set } }) => ({ name: setBrand(set.code)?.artCard ?? null, set: set.code })),
    [gaps],
  );
  const images = useCardImageMap(artCards);
  const loading = !rows && !error && hasEnoughToCompare(tiers.scores);
  if (gaps.length === 0 && !loading) {
    return null;
  }
  return (
    <section className="mt-1 flex shrink-0 flex-col gap-1.5 lg:mt-4 lg:gap-2.5">
      <div className="flex items-baseline justify-between gap-3 font-display leading-none lg:justify-start lg:gap-4">
        <h2 className="text-[16px] tracking-[0.06em] text-text lg:text-[22px] lg:tracking-[0.12em]">
          BIGGEST DISAGREEMENTS
        </h2>
        <span className="text-[14px] tracking-[0.06em] text-subtle lg:text-[17px] lg:tracking-[0.1em]">
          YOU <span className="text-[0.75em]">VS</span> COMMUNITY
        </span>
      </div>
      <ul className="grid h-11 grid-cols-[repeat(auto-fill,minmax(68px,1fr))] gap-x-1.5 overflow-hidden lg:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] lg:gap-x-3 lg:[@media(min-height:860px)]:h-[60px]">
        {gaps.map((gap) => (
          <GapItem key={gap.entry.set.code} gap={gap} images={images} />
        ))}
      </ul>
    </section>
  );
};

const GapItem = ({ gap, images }: { gap: CommunityGap; images: CardImages }) => {
  const [open, setOpen] = useState(false);
  const { entry, ownLabel, community } = gap;
  return (
    <li className="relative h-11 animate-fadeIn overflow-hidden border border-border2 bg-surface [--logo-base:28px] [--logo-most:34px] [--logo-widest:150px] [--name-size:18px] lg:[@media(min-height:860px)]:h-[60px] lg:[@media(min-height:860px)]:[--logo-base:36px] lg:[@media(min-height:860px)]:[--logo-most:44px]">
      <Matchup gap={gap} images={images} />
      <span className="sr-only">{`You: ${ownLabel}, community: ${community.label}`}</span>
      {MOUSE_HOVERS ? (
        <SetDetailTooltip entry={entry} images={images} open={open} onOpenChange={setOpen}>
          <span className="absolute inset-0">
            <FindableText text={entry.set.name} />
          </span>
        </SetDetailTooltip>
      ) : (
        <FindableText text={entry.set.name} />
      )}
    </li>
  );
};

const Matchup = ({ gap: { entry, own, ownLabel, community }, images }: { gap: CommunityGap; images: CardImages }) => (
  <span aria-hidden className="flex h-full items-stretch">
    <TierChip
      key={`own-${ownLabel}`}
      tier={own}
      label={ownLabel}
      className="w-[18px] animate-fadeIn text-[18px] lg:w-10 lg:text-[34px]"
    />
    <span className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden lg:px-3">
      <BlurredSetArt set={entry.set} images={images} />
      <span className="relative flex flex-col items-center gap-1 lg:hidden">
        <SetGlyph code={entry.set.code} size={18} />
        <span className="font-display text-[14px] leading-none tracking-[0.06em] text-text">{entry.set.code}</span>
      </span>
      <span className="relative hidden h-full w-full items-center justify-center lg:flex">
        <SetLogo set={entry.set} />
      </span>
    </span>
    <span
      className="flex w-[18px] shrink-0 items-center justify-center bg-bg font-display text-[18px] leading-none lg:w-10 lg:text-[34px]"
      style={{ color: tierColor(community) }}
    >
      {community.label}
    </span>
  </span>
);
