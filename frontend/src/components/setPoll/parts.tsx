import { useState, type CSSProperties } from "react";
import { cardArtSources, useCardImageMap, type CardImages } from "../../data/cardImages";
import { POLL_SETS, scoreColor, tierColor, type PollSet, type Tier } from "../../data/setPoll";
import { setBrand, setLogoPath } from "../../data/setBrands";
import { cn } from "../../lib/utils";
import { MEDAL_COLOR } from "../p0p1/P0P1BallotScorecard";

export function useSetArt(): CardImages {
  return useCardImageMap(ART_ITEMS);
}

export function SetArt({
  set,
  images,
  className,
  style,
  loading,
}: {
  set: Pick<PollSet, "code">;
  images: CardImages;
  loading?: "lazy";
  className?: string;
  style?: CSSProperties;
}) {
  const [failed, setFailed] = useState(0);
  const sources = cardArtSources(setBrand(set.code)?.artCard, set.code, images);
  const src = sources[failed];
  return (
    <div className={cn("relative overflow-hidden bg-surface2", className)} style={style}>
      <div className="absolute inset-0 bg-[radial-gradient(80%_80%_at_30%_20%,#2a3142,#0a0c10)]" />
      {src && (
        <img
          src={src}
          alt=""
          loading={loading}
          draggable={false}
          onError={() => setFailed((index) => index + 1)}
          className="absolute inset-0 h-full w-full object-cover animate-fadeIn"
        />
      )}
    </div>
  );
}

export const BlurredSetArt = ({
  set,
  images,
  loading,
}: {
  set: Pick<PollSet, "code">;
  images: CardImages;
  loading?: "lazy";
}) => (
  <>
    <SetArt
      set={set}
      images={images}
      loading={loading}
      className="absolute -inset-6 scale-110 blur-xl brightness-[0.4] saturate-150"
    />
    <span className="absolute inset-0 bg-black/20" />
  </>
);

export const TierChip = ({
  tier,
  label = tier.label,
  className,
}: {
  tier: Tier;
  label?: string;
  className: string;
}) => (
  <span
    className={cn("flex shrink-0 items-center justify-center font-display leading-none text-bg", className)}
    style={{ backgroundColor: tierColor(tier) }}
  >
    {label}
  </span>
);

export const medalStyle = (rank: number): CSSProperties | undefined => {
  if (rank > 3) {
    return undefined;
  }
  const medal = MEDAL_COLOR[rank as 1 | 2 | 3];
  return { clipPath: MEDAL_SLANT, background: `linear-gradient(115deg, ${medal}, ${medal}ee 50%, ${medal}99)` };
};

const MEDAL_SLANT = "polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%)";

export function SetWordmark({ set, className, style }: { set: PollSet; className?: string; style?: CSSProperties }) {
  return (
    <img
      src={setLogoPath(set.code)}
      alt={set.name}
      draggable={false}
      className={cn("object-contain drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]", className)}
      style={style}
    />
  );
}

export function ScoreNumber({
  score,
  className,
  keepDecimal = false,
}: {
  score: number;
  className?: string;
  keepDecimal?: boolean;
}) {
  return (
    <span className={cn("font-display leading-none tabular-nums", className)} style={{ color: scoreColor(score) }}>
      {Number.isInteger(score) && !keepDecimal ? score : score.toFixed(1)}
    </span>
  );
}

const ART_ITEMS = POLL_SETS.map((set) => ({ name: setBrand(set.code)!.artCard, set: set.code }));
