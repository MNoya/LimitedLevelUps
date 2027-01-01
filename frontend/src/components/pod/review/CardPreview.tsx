import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { CardDeckGrades } from "../../CardDataPanel";
import { CardFlagTabs, CardModal, ComparisonContext, GradesPanel, neighborCardUrls, PREVIEW_MAT, PREVIEW_W } from "../../TierGrid";
import type { CardGrades, CardStats } from "../../../data/cardStats";
import {
  cardNameKey,
  resolveTierList,
  tierColor,
  useCardStats,
  useTierList,
  type TierCard,
} from "../../../data/tierList";
import { cn } from "../../../lib/utils";
import type { ArtifactCard } from "../../../types/leaderboard";
import { CardPreviewContext, useCardImageSources, useFallbackImage } from "./ReviewCard";

// Draftmancer-style right-click preview: right-clicking any review card slides a card image in from
// the right edge of the viewport, with the card's Tier List and 17Lands grades where the set has them.
interface ReviewGrades {
  tierCard: TierCard | undefined;
  stats: CardStats | undefined;
  dataGrades: CardGrades | undefined;
}

const CardGradesContext = createContext<(card: ArtifactCard) => ReviewGrades>(() => ({
  tierCard: undefined,
  stats: undefined,
  dataGrades: undefined,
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
  const { comparison } = resolveTierList(setCode);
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
        <ComparisonContext.Provider value={comparison}>
          {children}
          {preview && <CardPreviewOverlay card={preview} grades={gradesFor(preview)} />}
        </ComparisonContext.Provider>
      </CardGradesContext.Provider>
    </CardPreviewContext.Provider>
  );
}

export function CardGradeOverlay({ card }: { card: ArtifactCard }) {
  const { tierCard, dataGrades } = useContext(CardGradesContext)(card);
  const grade = dataGrades?.all ?? tierCard?.tier;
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
        <span className="font-display text-[15px] leading-none lg:text-[20px]" style={{ color: tierColor(grade) }}>
          {grade}
        </span>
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
      return {
        tierCard: tierCards.get(cardNameKey(name)),
        stats: cardStats?.statsFor(name),
        dataGrades: cardStats?.gradesFor(name),
      };
    };
  }, [data, cardStats]);
}

export interface OpenedCard {
  card: ArtifactCard;
  siblings: ArtifactCard[];
}

// The Tier List's card window, stepping through the cards shown beside the clicked one. A card the
// Tier List does not grade, like a basic land, opens the side preview instead.
export function CardWindow({
  opened,
  setCode,
  onChange,
}: {
  opened: OpenedCard;
  setCode: string;
  onChange: (opened: OpenedCard | null) => void;
}) {
  const gradesFor = useContext(CardGradesContext);
  const openPreview = useContext(CardPreviewContext);
  const { card, siblings } = opened;
  const tierCard = gradesFor(card).tierCard;

  useEffect(() => {
    if (!tierCard) {
      openPreview?.(card);
      onChange(null);
    }
  }, [card, tierCard]);

  if (!tierCard) {
    return null;
  }
  const graded = siblings.filter((sibling) => gradesFor(sibling).tierCard);
  const tierCards = graded.map((sibling) => gradesFor(sibling).tierCard!);
  const index = graded.indexOf(card);
  const stepTo = (next: number) => onChange({ card: graded[next], siblings });
  return createPortal(
    <CardModal
      card={tierCard}
      setCode={setCode}
      onClose={() => onChange(null)}
      onPrev={index > 0 ? () => stepTo(index - 1) : undefined}
      onNext={index < graded.length - 1 ? () => stepTo(index + 1) : undefined}
      position={`${index + 1} / ${graded.length}`}
      neighborUrls={neighborCardUrls(tierCards, index)}
    />,
    document.body,
  );
}

function CardPreviewOverlay({ card, grades }: { card: ArtifactCard; grades: ReviewGrades }) {
  const { src, onError } = useFallbackImage(useCardImageSources(card));
  const { tierCard, stats, dataGrades } = grades;
  const graded = Boolean(tierCard || stats);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-1/2 z-[70] flex -translate-y-1/2 justify-center md:inset-x-auto md:right-10 md:block">
      <div
        className={cn(
          "relative flex flex-col rounded-xl shadow-2xl",
          graded ? "border border-white/60 p-[6px]" : "w-[clamp(250px,40vh,340px)]",
        )}
        style={{
          width: graded ? PREVIEW_W : undefined,
          backgroundColor: graded ? PREVIEW_MAT : undefined,
          animation: "card-preview-in-right 180ms ease-out",
        }}
      >
        {tierCard && <CardFlagTabs card={tierCard} />}
        {tierCard && <GradesPanel card={tierCard} dataGrade={dataGrades?.all} compact />}
        {src ? (
          <img
            key={src}
            src={src}
            alt={card.n ?? ""}
            draggable={false}
            onError={onError}
            className="aspect-[488/680] w-full rounded-[4.5%/3.2%] outline outline-1 -outline-offset-1 outline-white/20"
          />
        ) : (
          <div className="flex aspect-[488/680] w-full items-center justify-center rounded-xl bg-surface2 p-6">
            <span className="font-body text-sm text-subtle">{card.n}</span>
          </div>
        )}
        {stats && <CardDeckGrades stats={stats} grades={dataGrades} />}
        {tierCard?.comment && (
          <p className="whitespace-pre-line px-3 py-2.5 text-center text-[14px] leading-snug text-text">
            {tierCard.comment}
          </p>
        )}
      </div>
    </div>
  );
}
