import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { frontFace } from "../../../lib/cardSlug";
import { useImageReveal } from "../../../lib/imageReveal";
import { cn } from "../../../lib/utils";
import { cardImageSources, type CardImages } from "../../../data/cardImages";
import type { ArtifactCard } from "../../../types/leaderboard";

// The draft's main set, a fallback for cards that carry no recorded set of their own (e.g. `soa`
// Mystical Archive within an SOS draft).
const ReviewSetContext = createContext<string | null>(null);
export const ReviewSetProvider = ReviewSetContext.Provider;

// The set image maps + ready flag, resolved in bulk by the viewer.
const CardImageMapContext = createContext<CardImages>({ images: new Map(), ready: false });
export const CardImageMapProvider = CardImageMapContext.Provider;
export const useCardImageMapContext = () => useContext(CardImageMapContext);

export function useCardImageSources(card: ArtifactCard): string[] {
  const reviewSet = useContext(ReviewSetContext);
  const cardImages = useCardImageMapContext();
  const set = card.s ?? reviewSet;
  return useMemo(() => cardImageSources(card.n, set, cardImages), [card.n, set, cardImages]);
}

export const CardPreviewContext = createContext<((card: ArtifactCard) => void) | null>(null);

export const CARD_FRAME =
  "overflow-hidden rounded-[4.5%/3.2%] [outline-style:solid] outline-1 -outline-offset-1 outline-white/10 shadow-[0_-2px_6px_rgba(0,0,0,0.6)]";

export const CARD_FRAME_HOVER = `${CARD_FRAME} transition-[outline-color] group-hover:outline-white/50 hover:outline-white/50`;

// Walk the src candidates, advancing on each load error. Once all of them fail, start over after a pause, so a
// card that hit a weak connection still loads. A new candidate list starts from the top.
export function useFallbackImage(sources: string[]): { src: string | null; onError: () => void } {
  const [index, setIndex] = useState(0);
  const [retries, setRetries] = useState(0);
  const sourcesKey = sources.join("\n");
  useEffect(() => {
    setIndex(0);
    setRetries(0);
  }, [sourcesKey]);
  const allFailed = sources.length > 0 && index >= sources.length;
  useEffect(() => {
    const retryDelaysMs = [2_000, 10_000];
    if (!allFailed || retries >= retryDelaysMs.length) {
      return;
    }
    const timer = window.setTimeout(() => {
      setIndex(0);
      setRetries(retries + 1);
    }, retryDelaysMs[retries]);
    return () => window.clearTimeout(timer);
  }, [allFailed, retries]);
  return { src: sources[index] ?? null, onError: () => setIndex((i) => i + 1) };
}

export function CardImage({
  card,
  className,
  onLoad,
}: {
  card: ArtifactCard;
  className?: string;
  onLoad?: () => void;
}) {
  const openPreview = useContext(CardPreviewContext);
  const { src, onError } = useFallbackImage(useCardImageSources(card));
  const { loaded, onLoad: reveal } = useImageReveal(src ?? "");
  const onContextMenu = openPreview
    ? (e: React.MouseEvent) => {
        e.preventDefault();
        openPreview(card);
      }
    : undefined;
  return (
    <div
      onContextMenu={onContextMenu}
      className={cn(
        "grid aspect-[488/680] w-full grid-cols-1 grid-rows-1 overflow-hidden",
        !loaded && "bg-surface2",
        className,
      )}
    >
      {!loaded && <PlaceholderName name={card.n} />}
      {src && (
        <img
          key={src}
          src={src}
          alt={card.n ?? ""}
          loading="lazy"
          draggable={false}
          onLoad={() => {
            reveal();
            onLoad?.();
          }}
          onError={onError}
          className={cn("h-full w-full object-cover [grid-area:1/1]", !loaded && "opacity-0")}
        />
      )}
    </div>
  );
}

function PlaceholderName({ name }: { name: string | null | undefined }) {
  return (
    <span
      aria-hidden
      className="self-start px-[8%] [grid-area:1/1] pt-[6%] font-body text-[12px] leading-tight text-white sm:text-[13px] [.covered-card_&]:truncate [.covered-card_&]:pt-1"
      style={{ animation: "wFade 200ms ease-out 400ms both" }}
    >
      {frontFace(name ?? "")}
    </span>
  );
}

// A fanned column of overlapping cards where only a `reveal`-px sliver of each covered card shows.
// Hovering that sliver lifts the card to the front; the lifted card's body is click-through so it
// never traps the cursor over the cards beneath it — moving down the sliver strip walks the fan.
export function StackColumn({
  reveal,
  width,
  className,
  cardClassName,
  glowIndexes = [],
  cards,
  onCardClick,
}: {
  reveal: number;
  width?: number;
  className?: string;
  cardClassName?: string;
  glowIndexes?: number[];
  cards: ArtifactCard[];
  onCardClick?: (card: ArtifactCard, column: ArtifactCard[]) => void;
}) {
  const openPreview = useContext(CardPreviewContext);
  const [raised, setRaised] = useState<number | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const measured = useElementWidth(columnRef, width == null);
  const count = cards.length;
  if (count === 0) {
    return null;
  }
  const style = width != null ? { width } : undefined;
  const cardWidth = width ?? measured;
  const stackClassName = cn(cardClassName, stackedCardShadow(cardWidth));
  const preview = (card: ArtifactCard) => (e: React.MouseEvent) => {
    if (openPreview) {
      e.preventDefault();
      openPreview(card);
    }
  };
  return (
    <div ref={columnRef} className={cn("relative [display:flow-root]", className)} style={style}>
      {cards.map((card, i) => {
        const isLast = i === count - 1;
        const isGlow = glowIndexes.includes(i);
        const z = raised === i ? 30 : isGlow ? 10 : undefined;
        const hover = {
          onMouseEnter: () => setRaised(i),
          onMouseLeave: () => setRaised((r) => (r === i ? null : r)),
          onContextMenu: preview(card),
          onClick: onCardClick ? () => onCardClick(card, cards) : undefined,
        };
        if (isLast) {
          return (
            <div
              key={i}
              className={cn("group relative", onCardClick && "cursor-pointer", stackClassName, isGlow && "review-last-pick")}
              style={{ marginTop: (count - 1) * reveal, zIndex: z }}
              {...hover}
            >
              <CardImage card={card} />
            </div>
          );
        }
        return (
          <div
            key={i}
            className={cn("group absolute inset-x-0", onCardClick && "cursor-pointer")}
            style={{ top: i * reveal, height: reveal, zIndex: z }}
            {...hover}
          >
            <div className={cn("covered-card pointer-events-none absolute inset-x-0 top-0", stackClassName, isGlow && "review-last-pick")}>
              <CardImage card={card} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const STACK_SHADOW_MIN_WIDTH = 140;

export const stackedCardShadow = (cardWidth: number) =>
  cardWidth > 0 && cardWidth < STACK_SHADOW_MIN_WIDTH ? "shadow-none" : undefined;

function useElementWidth(ref: React.RefObject<HTMLElement | null>, enabled: boolean): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) {
      return;
    }
    setWidth(el.offsetWidth);
    const observer = new ResizeObserver(() => setWidth(el.offsetWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return width;
}
