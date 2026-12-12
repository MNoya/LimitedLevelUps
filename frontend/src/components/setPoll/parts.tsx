import { useState, type CSSProperties } from "react";
import { cardArtSources, useCardImageMap, type CardImages } from "../../data/cardImages";
import { POLL_SETS, scoreColor, type PollSet } from "../../data/setPoll";
import { setLogoSrc } from "../wrapped/parts";
import { SetGlyph } from "../Brand";
import { cn } from "../../lib/utils";

export function useSetArt(): CardImages {
  return useCardImageMap(ART_ITEMS);
}

export function SetArt({
  set,
  images,
  className,
  style,
}: {
  set: PollSet;
  images: CardImages;
  className?: string;
  style?: CSSProperties;
}) {
  const [failed, setFailed] = useState(0);
  const sources = cardArtSources(set.artCard, set.code, images);
  const src = sources[failed];
  return (
    <div className={cn("relative overflow-hidden bg-surface2", className)} style={style}>
      <div className="absolute inset-0 bg-[radial-gradient(80%_80%_at_30%_20%,#2a3142,#0a0c10)]" />
      {src && (
        <img
          src={src}
          alt=""
          draggable={false}
          onError={() => setFailed((index) => index + 1)}
          className="absolute inset-0 h-full w-full object-cover animate-fadeIn"
        />
      )}
    </div>
  );
}

export function SetWordmark({ set, className, style }: { set: PollSet; className?: string; style?: CSSProperties }) {
  const src = setLogoSrc(set.code);
  if (!src) {
    return <SetGlyph code={set.code} size={32} />;
  }
  return (
    <img
      src={src}
      alt={set.name}
      draggable={false}
      className={cn("object-contain drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]", className)}
      style={style}
    />
  );
}

export function ScoreNumber({ score, className }: { score: number; className?: string }) {
  return (
    <span className={cn("font-display leading-none tabular-nums", className)} style={{ color: scoreColor(score) }}>
      {Number.isInteger(score) ? score : score.toFixed(1)}
    </span>
  );
}

const ART_ITEMS = POLL_SETS.map((set) => ({ name: set.artCard, set: set.code }));
