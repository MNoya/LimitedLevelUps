import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, EyeOff, X } from "lucide-react";

import { TITLE_CROP, TITLE_CROP_TOP } from "../../lib/card-title-crop";
import { cn } from "../../lib/utils";
import { MARK_CARD_CLASS } from "./markStyle";
import { CARD_FRAME_HOVER, stackedCardShadow } from "../pod/review/ReviewCard";
import { PileSymbol } from "./PileSymbol";
import { cardsFitPileKey } from "../../data/dailySealedLayout";
import { entryCount, type CardGroup, type PoolCard, type PoolEntry } from "../../data/dailySealed";

export const CARD_RATIO = 680 / 488;
export const REVEAL_RATIO = 0.155;
const RATING_ROW_RATIO = 0.085;

export const stackReveal = (width: number, rated: boolean) =>
  Math.round(width * (REVEAL_RATIO + (rated ? RATING_ROW_RATIO : 0)));
const LONG_PRESS_MS = 450;

type RatingFor = (entry: PoolEntry) => number | null;

export interface CardActions {
  onPick: (entry: PoolEntry) => void;
  onHide?: (entry: PoolEntry) => void;
  onAddBasic?: (entry: PoolEntry) => void;
  onPreview: (entry: PoolEntry) => void;
  ratingFor?: RatingFor;
  ratingText?: (entry: PoolEntry) => string;
  dimmed?: (entry: PoolEntry) => boolean;
  stamp?: (entry: PoolEntry) => string | null;
  marked?: (entry: PoolEntry) => boolean;
  outline?: (entry: PoolEntry) => "added" | "cut" | null;
  hint?: (entry: PoolEntry) => ReactNode;
}

export const NO_CARD_ACTIONS: CardActions = { onPick: () => undefined, onPreview: () => undefined };

export const PHONE_PILE_WIDTH = 104;

export const ColumnRow = ({
  groups,
  setCode,
  width,
  actions,
}: {
  groups: CardGroup[];
  setCode: string;
  width: number;
  actions: CardActions;
}) => (
  <div className="flex select-none items-start gap-2.5">
    {groups.map((group) => (
      <div key={group.key} className="flex flex-col gap-1.5" style={{ width }}>
        <ColumnHeader group={group} setCode={setCode} />
        <CardStack entries={group.entries} width={width} actions={actions} />
      </div>
    ))}
  </div>
);

const ColumnHeader = ({ group, setCode }: { group: CardGroup; setCode: string }) => (
  <div className="grid h-6 grid-cols-[1fr_auto_1fr] items-center rounded font-num text-[14px] text-text">
    {group.entries.length > 0 && (
      <>
        <span />
        <span>{entryCount(group.entries)}</span>
        <span className="flex pl-1.5">
          {cardsFitPileKey(
            group.key,
            group.entries.map((entry) => entry.card),
          ) && <PileSymbol pileKey={group.key} setCode={setCode} />}
        </span>
      </>
    )}
  </div>
);

export const CardStack = ({
  entries,
  width,
  actions,
}: {
  entries: PoolEntry[];
  width: number;
  actions: CardActions;
}) => {
  const cardHeight = Math.round(width * CARD_RATIO);
  const strips = entries.map((entry) => stackReveal(width, (actions.ratingFor?.(entry) ?? null) !== null));
  const tops = strips.map((_, i) => strips.slice(0, i).reduce((total, strip) => total + strip, 0));
  const height = entries.length === 0 ? stackReveal(width, false) * 2 : tops[tops.length - 1] + cardHeight;
  return (
    <div className="relative" style={{ width, height }}>
      {entries.map((entry, i) => (
        <StackedCard
          key={entry.index}
          entry={entry}
          top={tops[i]}
          z={i}
          width={width}
          height={cardHeight}
          actions={actions}
        />
      ))}
    </div>
  );
};

const StackedCard = ({
  entry,
  top,
  z,
  width,
  height,
  actions,
}: {
  entry: PoolEntry;
  top: number;
  z: number;
  width: number;
  height: number;
  actions: CardActions;
}) => {
  const rating = actions.ratingFor?.(entry) ?? null;
  return (
    <div
      className="group absolute left-0 cursor-pointer hover:z-30"
      style={{ top, width, zIndex: z }}
      onClick={() => actions.onPick(entry)}
      onContextMenu={(event) => {
        event.preventDefault();
        actions.onPreview(entry);
      }}
    >
      <CardFace card={entry.card} style={{ height }} className={stackedCardShadow(width)} />
      {entry.copies !== undefined && <CopiesBadge copies={entry.copies} cardWidth={width} />}
      {rating !== null && <RatingBadge value={rating} cardWidth={width} text={actions.ratingText?.(entry)} />}
      {actions.dimmed?.(entry) && <DimmedVeil />}
      {actions.marked?.(entry) && <MarkedFrame />}
      {actions.onHide && (
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            actions.onHide?.(entry);
          }}
          aria-label={`Hide ${entry.card.name}`}
          title="Hide"
          className="absolute right-1 top-[16%] hidden rounded bg-bg/85 p-1 text-subtle group-hover:block hover:text-text"
        >
          <EyeOff size={13} />
        </button>
      )}
    </div>
  );
};

export const CardFace = ({
  card,
  className,
  style,
}: {
  card: PoolCard;
  className?: string;
  style?: React.CSSProperties;
}) => (
  <img
    src={card.image}
    alt={card.name}
    draggable={false}
    loading="lazy"
    className={cn("block w-full select-none bg-surface2 [-webkit-touch-callout:none]", CARD_FRAME_HOVER, className)}
    style={style}
  />
);

export const CopiesBadge = ({ copies, cardWidth }: { copies: number; cardWidth: number }) =>
  copies > 1 ? (
    <span
      className="pointer-events-none absolute font-bold leading-none text-[rgb(230,230,230)]"
      style={{
        top: cardWidth * 0.052,
        right: cardWidth * 0.06,
        fontSize: cardWidth * 0.09,
        filter: [
          `drop-shadow(0 0 ${cardWidth * 0.01}px black)`,
          `drop-shadow(0 0 ${cardWidth * 0.01}px black)`,
          `drop-shadow(0 ${cardWidth * 0.007}px ${cardWidth * 0.017}px black)`,
        ].join(" "),
      }}
    >
      x{copies}
    </span>
  ) : null;

export const RatingBadge = ({ value, cardWidth, text }: { value: number; cardWidth?: number; text?: string }) => (
  <span
    className="pointer-events-none absolute rounded-br-md bg-black/80 px-1 font-num leading-tight text-text"
    style={{
      top: "calc(10.3% + 4px)",
      left: "calc(3.5% + 9px)",
      fontSize: cardWidth ? Math.max(12, Math.round(cardWidth * 0.065)) : 12,
    }}
  >
    {text ?? `${(value * 100).toFixed(1)}%`}
  </span>
);

export const DimmedVeil = () => (
  <span className="pointer-events-none absolute inset-0 rounded-[4.75%/3.5%] bg-bg/60 group-hover:hidden" />
);

const STAMPED_CARD = "grayscale brightness-[0.45]";

const StampLabel = ({ text }: { text: string }) => (
  <span className="text-center font-display text-[14px] uppercase tracking-[0.1em] text-white [text-shadow:0_1px_5px_rgba(0,0,0,0.95)]">
    {text}
  </span>
);

export const MarkedFrame = () => <span className={cn("pointer-events-none absolute", MARK_CARD_CLASS)} />;

export const CardGrid = ({
  entries,
  actions,
  columns = 3,
}: {
  entries: PoolEntry[];
  actions: CardActions;
  columns?: number;
}) => (
  <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
    {entries.map((entry) => {
      const rating = actions.ratingFor?.(entry) ?? null;
      const stamp = actions.stamp?.(entry) ?? null;
      return (
        <button
          key={entry.index}
          type="button"
          className="relative"
          onClick={() => actions.onPick(entry)}
          onContextMenu={(event) => {
            event.preventDefault();
            actions.onPreview(entry);
          }}
        >
          <CardFace card={entry.card} className={cn("aspect-[488/680]", stamp && STAMPED_CARD)} />
          {stamp && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center px-2">
              <StampLabel text={stamp} />
            </span>
          )}
          {actions.dimmed?.(entry) && <DimmedVeil />}
          {actions.marked?.(entry) && <MarkedFrame />}
          {rating !== null && <RatingBadge value={rating} text={actions.ratingText?.(entry)} />}
        </button>
      );
    })}
  </div>
);

export const StripList = ({ entries, actions }: { entries: PoolEntry[]; actions: CardActions }) => (
  <section className="flex flex-col gap-[3px]">
    {entries.map((entry) => (
      <StripButton key={entry.index} entry={entry} actions={actions} />
    ))}
  </section>
);

const StripButton = ({ entry, actions }: { entry: PoolEntry; actions: CardActions }) => {
  const pressTimer = useRef<number | null>(null);
  const pressed = useRef(false);
  const rating = actions.ratingFor?.(entry) ?? null;
  const stamp = actions.stamp?.(entry) ?? null;
  const cancel = () => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };
  return (
    <button
      type="button"
      className={cn("relative block select-none [-webkit-touch-callout:none]", actions.dimmed?.(entry) && "opacity-40")}
      onPointerDown={() => {
        pressed.current = false;
        pressTimer.current = window.setTimeout(() => {
          pressed.current = true;
          actions.onPreview(entry);
        }, LONG_PRESS_MS);
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        if (!pressed.current) {
          actions.onPick(entry);
        }
      }}
    >
      <TitleStrip card={entry.card} className={stamp ? STAMPED_CARD : undefined} />
      {actions.marked?.(entry) && (
        <span className="pointer-events-none absolute inset-0 rounded-[3.8%/40%] border-2 border-green" />
      )}
      {stamp && (
        <span className="pointer-events-none absolute right-[15%] top-1/2 -translate-y-1/2">
          <StampLabel text={stamp} />
        </span>
      )}
      {rating !== null && !stamp && (
        <span className="absolute right-[15%] top-1/2 -translate-y-1/2 rounded bg-bg/90 px-1.5 font-num text-[14px] leading-[20px] text-text">
          {actions.ratingText?.(entry) ?? (rating * 100).toFixed(1)}
        </span>
      )}
    </button>
  );
};

const TitleStrip = ({ card, className }: { card: PoolCard; className?: string }) => (
  <div className={cn("relative aspect-[432/42] w-full overflow-hidden rounded-[3.8%/40%] bg-surface2", className)}>
    <div className={TITLE_CROP}>
      <img
        src={card.image}
        alt={card.name}
        loading="lazy"
        draggable={false}
        className={cn(TITLE_CROP_TOP, "block aspect-[488/680] w-full")}
      />
    </div>
  </div>
);

export interface CardStep {
  prev: (() => void) | null;
  next: (() => void) | null;
}

export const CardPreview = ({
  entry,
  onClose,
  step = null,
  children,
}: {
  entry: PoolEntry;
  onClose: () => void;
  step?: CardStep | null;
  children?: ReactNode;
}) => {
  const [showBack, setShowBack] = useState(false);
  useEffect(() => setShowBack(false), [entry.index]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
      if (event.key === "ArrowLeft") {
        step?.prev?.();
      }
      if (event.key === "ArrowRight") {
        step?.next?.();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, step]);
  const image = showBack && entry.card.back ? entry.card.back : entry.card.image;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex select-none items-center justify-center bg-black/75 p-4 [-webkit-touch-callout:none]"
      onClick={(event) => {
        if (!(event.target instanceof Element) || event.target.closest(PREVIEW_KEEP) === null) {
          onClose();
        }
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className={cn("flex max-h-full flex-col items-center gap-3", step ? "max-w-[460px]" : "max-w-[360px]")}>
        <div className="flex min-h-0 w-full items-center gap-2">
          {step && (
            <StepButton label="Previous" onClick={step.prev}>
              <ChevronLeft size={20} />
            </StepButton>
          )}
          <img
            src={image}
            alt={entry.card.name}
            draggable={false}
            data-preview-keep
            className="max-h-full min-h-0 min-w-0 flex-1 rounded-[4.5%/3.2%] object-contain [-webkit-touch-callout:none]"
          />
          {step && (
            <StepButton label="Next" onClick={step.next}>
              <ChevronRight size={20} />
            </StepButton>
          )}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {entry.card.back && (
            <button
              type="button"
              onClick={() => setShowBack((prev) => !prev)}
              className="h-10 rounded border border-border2 bg-surface px-3 text-[13px] text-subtle"
            >
              {showBack ? "Front face" : "Back face"}
            </button>
          )}
          {children}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 items-center justify-center rounded border border-border2 bg-surface text-subtle"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

const PREVIEW_KEEP = "button, [data-preview-keep]";

const StepButton = ({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: (() => void) | null;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    onClick={onClick ?? undefined}
    disabled={!onClick}
    className={cn(
      "flex h-12 w-10 shrink-0 items-center justify-center rounded border border-border2 bg-surface text-subtle",
      "transition-colors hover:border-white/40 hover:text-text disabled:opacity-30 disabled:hover:border-border2",
    )}
  >
    {children}
  </button>
);
