import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { frontFace } from "../../../lib/cardSlug";
import { useImageReveal } from "../../../lib/imageReveal";
import { cn } from "../../../lib/utils";
import { CUT_CORNER_CHAMFER } from "../../ChamferCta";
import { cardImageSources, type CardImages } from "../../../data/cardImages";
import {
  cardNameKey,
  resolveTierList,
  tierColor,
  TREND_COLOR,
  trendGlyphStack,
  useCardStats,
  useTierList,
  type TierCard,
} from "../../../data/tierList";
import type { ArtifactCard } from "../../../types/leaderboard";

// The draft's main set, a fallback for cards that carry no recorded set of their own (e.g. `soa`
// Mystical Archive within an SOS draft).
const ReviewSetContext = createContext<string | null>(null);
export const ReviewSetProvider = ReviewSetContext.Provider;

// The set image maps + ready flag, resolved in bulk by the viewer.
const CardImageMapContext = createContext<CardImages>({ images: new Map(), ready: false });
export const CardImageMapProvider = CardImageMapContext.Provider;
export const useCardImageMapContext = () => useContext(CardImageMapContext);

function useCardImageSources(card: ArtifactCard): string[] {
  const reviewSet = useContext(ReviewSetContext);
  const cardImages = useCardImageMapContext();
  const set = card.s ?? reviewSet;
  return useMemo(() => cardImageSources(card.n, set, cardImages), [card.n, set, cardImages]);
}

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
  count,
  reveal,
  width,
  className,
  cardClassName,
  glowIndexes = [],
  cardAt,
  tapToPreview = false,
  renderCard,
}: {
  count: number;
  reveal: number;
  width?: number;
  className?: string;
  cardClassName?: string;
  glowIndexes?: number[];
  cardAt?: (i: number) => ArtifactCard | undefined;
  tapToPreview?: boolean;
  renderCard: (i: number) => React.ReactNode;
}) {
  const openPreview = useContext(CardPreviewContext);
  const [raised, setRaised] = useState<number | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const measured = useElementWidth(columnRef, width == null);
  if (count <= 0) {
    return null;
  }
  const style = width != null ? { width } : undefined;
  const cardWidth = width ?? measured;
  const stackClassName = cn(cardClassName, stackedCardShadow(cardWidth));
  const preview = (i: number) => (e: React.MouseEvent) => {
    const card = cardAt?.(i);
    if (card && openPreview) {
      e.preventDefault();
      openPreview(card);
    }
  };
  return (
    <div ref={columnRef} className={cn("relative [display:flow-root]", className)} style={style}>
      {Array.from({ length: count }, (_, i) => {
        const isLast = i === count - 1;
        const isGlow = glowIndexes.includes(i);
        const z = raised === i ? 30 : isGlow ? 10 : undefined;
        const hover = {
          onMouseEnter: () => setRaised(i),
          onMouseLeave: () => setRaised((r) => (r === i ? null : r)),
          onContextMenu: preview(i),
          onClick: tapToPreview ? preview(i) : undefined,
        };
        if (isLast) {
          return (
            <div
              key={i}
              className={cn("group relative", tapToPreview && "cursor-pointer", stackClassName, isGlow && "review-last-pick")}
              style={{ marginTop: (count - 1) * reveal, zIndex: z }}
              {...hover}
            >
              {renderCard(i)}
            </div>
          );
        }
        return (
          <div
            key={i}
            className={cn("group absolute inset-x-0", tapToPreview && "cursor-pointer")}
            style={{ top: i * reveal, height: reveal, zIndex: z }}
            {...hover}
          >
            <div className={cn("covered-card pointer-events-none absolute inset-x-0 top-0", stackClassName, isGlow && "review-last-pick")}>
              {renderCard(i)}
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

// Draftmancer-style right-click preview: right-clicking any review card slides a card image in from
// the right edge of the viewport, with the card's Tier List and 17Lands grades where the set has them.
const CardPreviewContext = createContext<((card: ArtifactCard) => void) | null>(null);

interface ReviewGrades {
  tierCard: TierCard | undefined;
  dataGrade: string | null;
}

const CardGradesContext = createContext<(card: ArtifactCard) => ReviewGrades>(() => ({
  tierCard: undefined,
  dataGrade: null,
}));

// Clicks inside an element carrying this attribute keep the preview open, so pick navigation can move it along
export const KEEPS_PREVIEW = { "data-keeps-preview": "" };

export function CardPreviewProvider({
  setCode,
  followKey,
  followCard,
  children,
}: {
  setCode: string;
  followKey?: string;
  followCard?: ArtifactCard | null;
  children: React.ReactNode;
}) {
  const gradesFor = useReviewGrades(setCode);
  const [preview, setPreview] = useState<ArtifactCard | null>(null);

  const openPreview = useMemo(() => (card: ArtifactCard) => setPreview(card), []);

  useEffect(() => {
    if (followCard) {
      setPreview((open) => (open ? followCard : open));
    }
  }, [followKey, followCard]);

  useEffect(() => {
    if (!preview) {
      return;
    }
    const close = () => setPreview(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const keepsPreview = e.target instanceof Element && e.target.closest("[data-keeps-preview]");
      if (e.button === 0 && !keepsPreview) {
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [preview]);

  return (
    <CardPreviewContext.Provider value={openPreview}>
      <CardGradesContext.Provider value={gradesFor}>
        {children}
        {preview && <CardPreviewOverlay card={preview} grades={gradesFor(preview)} />}
      </CardGradesContext.Provider>
    </CardPreviewContext.Provider>
  );
}

export function CardGradeOverlay({ card }: { card: ArtifactCard }) {
  const { tierCard, dataGrade } = useContext(CardGradesContext)(card);
  const grade = dataGrade ?? tierCard?.tier;
  if (!grade || grade === "TBD") {
    return null;
  }
  const hasModifier = /[+-]$/.test(grade);
  const chamfer = "polygon(6px 0, 100% 0, 100% calc(100% - 6px), calc(100% - 6px) 100%, 0 100%, 0 6px)";
  return (
    <div className="pointer-events-none absolute bottom-[44%] right-[8%]">
      <div
        className={cn(
          "bg-black/80 px-1.5 py-0.5 backdrop-blur-sm lg:px-2 lg:py-1",
          hasModifier && "pr-0.5 lg:pr-1",
        )}
        style={{ clipPath: chamfer }}
      >
        <GradeLetter tier={grade} className="text-[15px] lg:text-[20px]" />
      </div>
    </div>
  );
}

function useReviewGrades(setCode: string): (card: ArtifactCard) => ReviewGrades {
  const resolved = resolveTierList(setCode);
  const { data } = useTierList(resolved.effectiveUid, resolved.graders);
  const cardStats = useCardStats(setCode);
  return useMemo(() => {
    const tierCards = new Map<string, TierCard>();
    for (const card of data ?? []) {
      tierCards.set(cardNameKey(card.name), card);
    }
    return (card: ArtifactCard) => {
      const name = card.n ?? "";
      const dataGrade = cardStats?.gradesFor(name)?.all ?? null;
      return { tierCard: tierCards.get(cardNameKey(name)), dataGrade };
    };
  }, [data, cardStats]);
}

function CardPreviewOverlay({ card, grades }: { card: ArtifactCard; grades: ReviewGrades }) {
  const { src, onError } = useFallbackImage(useCardImageSources(card));
  const hasGrades = grades.tierCard || grades.dataGrade;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-1/2 z-[70] flex -translate-y-1/2 justify-center md:inset-x-auto md:right-10 md:block">
      <div className="relative" style={{ animation: "card-preview-in-right 180ms ease-out" }}>
        {src ? (
          <img
            key={src}
            src={src}
            alt={card.n ?? ""}
            draggable={false}
            onError={onError}
            className="h-[54vh] max-h-[500px] w-auto rounded-[4.5%/3.2%] shadow-2xl outline outline-1 -outline-offset-1 outline-white/20"
          />
        ) : (
          <div className="flex h-[54vh] max-h-[500px] w-[39vh] max-w-[360px] items-center justify-center rounded-xl bg-surface2 p-6 shadow-2xl">
            <span className="font-body text-sm text-subtle">{card.n}</span>
          </div>
        )}
        {hasGrades && <GradeBadge grades={grades} />}
      </div>
    </div>
  );
}

function GradeBadge({ grades }: { grades: ReviewGrades }) {
  const { tierCard, dataGrade } = grades;
  const labelClass = "text-[12px] font-semibold uppercase leading-none tracking-[0.1em] text-white";
  return (
    <div className="pointer-events-none absolute bottom-[44%] right-[8%]">
      <div
        className="flex items-center gap-4 bg-black/80 px-3 py-2 backdrop-blur-sm"
        style={{ clipPath: CUT_CORNER_CHAMFER }}
      >
        {tierCard && (
          <span className="flex items-center gap-2.5">
            <span className={cn("flex flex-col", labelClass)}>
              <span>Tier</span>
              <span>List</span>
            </span>
            <span className="flex items-center gap-1.5">
              <GradeLetter tier={tierCard.tier} className="text-[26px]" />
              {tierCard.trend && (
                <span className="flex flex-col items-center" style={{ color: TREND_COLOR[tierCard.trend] }}>
                  {trendGlyphStack(tierCard).map((char, i, stack) => (
                    <span
                      key={i}
                      className={cn("text-[11px] leading-none", i > 0 && "-mt-[5px]")}
                      style={{ zIndex: stack.length - i }}
                    >
                      {char}
                    </span>
                  ))}
                </span>
              )}
            </span>
          </span>
        )}
        {dataGrade && (
          <span className="flex items-center gap-2.5">
            <span className={labelClass}>17L</span>
            <GradeLetter tier={dataGrade} className="text-[26px]" />
          </span>
        )}
      </div>
    </div>
  );
}

function GradeLetter({ tier, className }: { tier: string; className: string }) {
  return (
    <span className={cn("font-display leading-none", className)} style={{ color: tierColor(tier) }}>
      {tier}
    </span>
  );
}
