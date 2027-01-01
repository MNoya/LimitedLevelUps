import { useContext, useEffect } from "react";
import { Link, useLocation, useNavigate, type To } from "react-router-dom";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ModalNavButton } from "./ModalNavButton";
import { Pips } from "./ManaPips";
import { CARD_FRAME_HOVER, CardImageMapProvider, CardPreviewContext, StackColumn } from "./pod/review/ReviewCard";
import { CardPreviewProvider } from "./pod/review/CardPreview";
import { useCardImageMap } from "../data/cardImages";
import { skeletonLayout, type Skeleton } from "../data/skeletons";
import { useIsMobile } from "../lib/use-is-mobile";
import { cn } from "../lib/utils";
import type { ArtifactCard } from "../types/leaderboard";

const CARD_WIDTH = 180;
const REVEAL = 31;
const MOBILE_REVEAL = 28;

export function SkeletonsModal({
  skeletons,
  setCode,
  activePair,
  pairHref,
  onClose,
}: {
  skeletons: Skeleton[];
  setCode: string;
  activePair: string | undefined;
  pairHref: (colors: string) => To;
  onClose: () => void;
}) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const location = useLocation();
  const pairIndex = skeletons.findIndex((s) => s.colors.toLowerCase() === activePair?.toLowerCase());
  const index = Math.max(0, pairIndex);
  const skeleton = skeletons[index];
  const images = useCardImageMap(
    skeletons.flatMap((s) => [...s.cards, ...s.splitCards].map((c) => ({ name: c.n, set: c.s }))),
  );

  const { columns, splitColumns } = skeletonLayout(skeleton);
  const hasSplit = skeleton.splitCards.length > 0;
  const stepHref = (by: number) => pairHref(skeletons[(index + by + skeletons.length) % skeletons.length].colors);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const by = e.key === "ArrowLeft" ? -1 : 1;
        navigate(stepHref(by), { replace: true, state: location.state });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex flex-col items-center bg-black/80 backdrop-blur-sm animate-fadeIn px-[4px] md:px-6 pt-8 md:pt-10 pb-6 md:pb-8"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Archetype skeletons"
    >
      <CardImageMapProvider value={images}>
        <CardPreviewProvider setCode={setCode}>
          <div className="flex min-h-0 w-full max-w-[1400px] flex-1 flex-col">
            <div
              className="relative flex min-h-0 flex-1 flex-col border border-border bg-surface"
              onClick={(e) => e.stopPropagation()}
            >
              <header className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-2.5 md:gap-4 md:px-4 md:py-3">
                <div className="flex flex-1 items-center justify-center gap-2 md:gap-3">
                  <Pips colors={skeleton.colors} size={isMobile ? 15 : 20} />
                  <span className="font-display text-[16px] leading-none tracking-[0.14em] text-text md:text-[24px]">
                    ARCHETYPE SKELETON
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="shrink-0 cursor-pointer border-0 bg-transparent p-1 text-muted transition-colors hover:text-text"
                >
                  <X size={18} />
                </button>
              </header>

              <div className="themed-scrollbar min-h-0 flex-1 overflow-auto py-4 md:py-5">
                <div className="mx-auto w-fit min-w-full px-2 md:px-4">
                  <ColumnGrid columns={columns} isMobile={isMobile} />
                  {hasSplit && (
                    <>
                      <div className="my-4 border-t border-border2 md:my-5" />
                      <ColumnGrid columns={splitColumns} isMobile={isMobile} />
                    </>
                  )}
                </div>
              </div>
            </div>

            <PairStepper
              skeletons={skeletons}
              index={index}
              showArrows={!isMobile}
              pairHref={pairHref}
              prevHref={stepHref(-1)}
              nextHref={stepHref(1)}
            />
          </div>
        </CardPreviewProvider>
      </CardImageMapProvider>
    </div>,
    document.body,
  );
}

function ColumnGrid({ columns, isMobile }: { columns: ArtifactCard[][]; isMobile: boolean }) {
  if (isMobile) {
    const filled = columns.filter((column) => column.length > 0);
    return (
      <div className="grid grid-cols-2 items-start gap-x-2 gap-y-5">
        {filled.map((column, i) => (
          <SkeletonColumn key={i} cards={column} reveal={MOBILE_REVEAL} />
        ))}
      </div>
    );
  }
  return (
    <div
      className="mx-auto grid w-fit items-start gap-x-3"
      style={{ gridTemplateColumns: `repeat(${columns.length}, ${CARD_WIDTH}px)` }}
    >
      {columns.map((column, i) => (
        <SkeletonColumn key={i} cards={column} reveal={REVEAL} />
      ))}
    </div>
  );
}

function SkeletonColumn({ cards, reveal }: { cards: ArtifactCard[]; reveal: number }) {
  const openPreview = useContext(CardPreviewContext);
  if (cards.length === 0) {
    return <div />;
  }
  return (
    <StackColumn
      cards={cards}
      reveal={reveal}
      cardClassName={CARD_FRAME_HOVER}
      onCardClick={openPreview ?? undefined}
    />
  );
}

function PairStepper({
  skeletons,
  index,
  showArrows,
  pairHref,
  prevHref,
  nextHref,
}: {
  skeletons: Skeleton[];
  index: number;
  showArrows: boolean;
  pairHref: (colors: string) => To;
  prevHref: To;
  nextHref: To;
}) {
  const location = useLocation();
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="mt-4 flex w-full shrink-0 items-center gap-2 self-center rounded-2xl border border-border bg-surface px-2 py-2 shadow-lg md:mt-8 md:w-auto md:gap-3 md:px-3"
    >
      {showArrows && <ModalNavButton dir="prev" srLabel="Previous color pair" to={prevHref} />}
      <div className="grid w-full grid-cols-5 gap-1.5 md:flex md:w-auto md:min-w-0 md:flex-1 md:items-center md:justify-center md:gap-2 md:overflow-x-auto md:[-ms-overflow-style:none] md:[scrollbar-width:none] md:[&::-webkit-scrollbar]:hidden">
        {skeletons.map((skeleton, i) => (
          <Link
            key={skeleton.colors}
            to={pairHref(skeleton.colors)}
            replace
            state={location.state}
            aria-label={skeleton.colors}
            aria-current={i === index}
            className={cn(
              "flex h-9 w-full cursor-pointer items-center justify-center rounded-full border px-2 transition-colors no-underline md:h-10 md:w-auto md:flex-none md:shrink-0 md:px-3",
              i === index ? "border-green/50 bg-green/15" : "border-border bg-surface2 hover:border-border2",
            )}
          >
            <Pips colors={skeleton.colors} size={14} />
          </Link>
        ))}
      </div>
      {showArrows && <ModalNavButton dir="next" srLabel="Next color pair" to={nextHref} />}
    </div>
  );
}
