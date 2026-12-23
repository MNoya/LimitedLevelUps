import { useState } from "react";
import type { CardImages } from "../../data/cardImages";
import { TIERS, tierOfAverage, type Tier } from "../../data/setPoll";
import type { RankedSet } from "../../data/setTierRanking";
import { SetGlyph } from "../Brand";
import { TierHistogram } from "../setPoll/CommunityRanking";
import { ShareButton, ShareTierListModal, ShareUrl, useShareImage, useTierListImage } from "../setPoll/ShareTierList";
import { BlurredSetArt, ScoreNumber, TierChip } from "../setPoll/parts";
import type { RankingLayout } from "./RankingLayoutToggle";
import { DIDNT_PLAY_CAPTION } from "./parts";
import { MedalRank, SetLogo } from "./rankingParts";
import { renderSetShareTile } from "./shareTile";

export const SetRankingShare = ({
  ranked,
  layout,
  images,
}: {
  ranked: RankedSet[];
  layout: RankingLayout;
  images: CardImages;
}) => {
  const [sharing, setSharing] = useState(false);
  const tiersImage = useTierListImage(
    TIERS.map((tier) => ({ tier, sets: setsRanked(ranked, tier) })),
    {
      owner: null,
      title: TITLE,
      url: SHARE_URL,
      fileName: "community-set-tier-list.png",
      tileAspect: 1,
      skipCaption: DIDNT_PLAY_CAPTION,
      oneLinePerTier: true,
      ready: true,
      renderTile: renderSetShareTile,
    },
    sharing && layout === "tiers",
  );
  const rowsPerColumn = Math.ceil(ranked.length / COLUMNS);
  const rowsHeight = rowsPerColumn * (CARD.rowHeight + CARD.rowGap) - CARD.rowGap;
  const height = CARD.padding * 2 + CARD.headerHeight + CARD.sectionGap + rowsHeight;
  const rowsImage = useShareImage({
    key: JSON.stringify(ranked.map(({ set, average }) => [set.code, average])),
    card: <RowsCard ranked={ranked} images={images} height={height} rowsPerColumn={rowsPerColumn} />,
    fileName: "community-set-ranking.png",
    aspect: CARD.width / height,
    ready: images.ready,
    enabled: sharing && layout === "rows",
  });
  const image = layout === "rows" ? rowsImage : tiersImage;

  return (
    <>
      <ShareButton iconOnly onClick={() => setSharing(true)} className="order-2 shrink-0 lg:hidden" />
      <ShareButton onClick={() => setSharing(true)} className="shrink-0 max-lg:hidden" />
      {image.stage}
      {sharing ? (
        <ShareTierListModal image={image} title="SHARE THE COMMUNITY TIER LIST" onClose={() => setSharing(false)} />
      ) : null}
    </>
  );
};

const setsRanked = (ranked: RankedSet[], tier: Tier) =>
  ranked.filter(({ average }) => tierOfAverage(average) === tier).map(({ set }) => set);

const RowsCard = ({
  ranked,
  images,
  height,
  rowsPerColumn,
}: {
  ranked: RankedSet[];
  images: CardImages;
  height: number;
  rowsPerColumn: number;
}) => (
  <div
    className="relative flex flex-col bg-bg text-text"
    style={{ width: CARD.width, height, padding: CARD.padding, gap: CARD.sectionGap }}
  >
    <div className="flex items-center justify-between" style={{ height: CARD.headerHeight }}>
      <span className="font-display text-[38px] leading-none tracking-[0.06em]">{TITLE}</span>
      <ShareUrl text={SHARE_URL} className="right-[18px]" />
    </div>
    <div
      className="grid grid-cols-2 gap-x-2.5 [--logo-base:28px] [--logo-most:32px] [--logo-widest:138px] [--name-size:16px] grid-flow-col"
      style={{ rowGap: CARD.rowGap, gridTemplateRows: `repeat(${rowsPerColumn}, auto)` }}
    >
      {ranked.map((entry, index) => (
        <div
          key={entry.set.code}
          className="relative flex items-stretch overflow-hidden border border-border2 bg-surface"
          style={{ height: CARD.rowHeight }}
        >
          <BlurredSetArt set={entry.set} images={images} />
          <MedalRank rank={index + 1} className="w-[34px] text-[20px]" />
          <span className="relative ml-3.5 flex w-7 shrink-0 items-center justify-center">
            <SetGlyph code={entry.set.code} size={25} className="text-white" />
          </span>
          <span className="relative flex min-w-0 flex-1 items-center justify-center px-1">
            <SetLogo set={entry.set} />
          </span>
          <span className="relative flex w-[104px] shrink-0 items-center border-l border-white/10 bg-black/30 px-3 [&>span]:!h-[26px]">
            <TierHistogram counts={entry.tierHistogram} plain />
          </span>
          <span className="relative flex shrink-0 items-center gap-2 border-l border-white/10 px-2.5">
            <TierChip tier={tierOfAverage(entry.average)} className="size-[26px] text-[19px]" />
            <ScoreNumber keepDecimal score={entry.average} className="w-9 text-center text-[25px]" />
          </span>
        </div>
      ))}
    </div>
  </div>
);

const TITLE = (
  <>
    COMMUNITY <span className="text-green">SET TIER LIST</span>
  </>
);
const SHARE_URL = "LimitedLevelUps.com/Set-Tier-List";
const COLUMNS = 2;
const CARD = {
  width: 920,
  padding: 18,
  headerHeight: 46,
  sectionGap: 14,
  rowHeight: 38,
  rowGap: 4,
};
