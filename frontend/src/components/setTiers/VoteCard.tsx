import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { CardImages } from "../../data/cardImages";
import { SKIP_TIER, TIERS, tierColor } from "../../data/setPoll";
import type { PendingSet, RankedSet } from "../../data/setTierRanking";
import { useEscapeKey } from "../../lib/use-escape-key";
import { cn } from "../../lib/utils";
import { SetDetailCard } from "./SetDetailCard";

export const VoteCard = ({
  entry,
  images,
  anchor,
  score,
  onVote,
  onClose,
}: {
  entry: RankedSet | PendingSet;
  images: CardImages;
  anchor: DOMRect;
  score: number | undefined;
  onVote: (score: number) => void;
  onClose: () => void;
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const closeTimer = useRef(0);

  useLayoutEffect(() => {
    const { width, height } = cardRef.current!.getBoundingClientRect();
    const centered = anchor.left + anchor.width / 2 - width / 2;
    const above = anchor.top - height - GAP_PX;
    setPlace({
      left: Math.max(GAP_PX, Math.min(centered, window.innerWidth - width - GAP_PX)),
      top: above >= GAP_PX ? above : Math.min(anchor.bottom + GAP_PX, window.innerHeight - height - GAP_PX),
    });
  }, [anchor]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    cardRef.current!.focus();
    return () => opener?.focus({ preventScroll: true });
  }, []);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  useEscapeKey(onClose);

  const vote = (next: number) => {
    onVote(next);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(onClose, CLOSE_AFTER_VOTE_MS);
  };

  return createPortal(
    <div className="fixed inset-0 z-[70]" onClick={onClose}>
      <div
        ref={cardRef}
        role="dialog"
        aria-label={`Rank ${entry.set.name}`}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="absolute rounded-md border border-border2 shadow-lg shadow-black/60 outline-none"
        style={place ?? { opacity: 0 }}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute right-0 top-0 z-10 p-2.5 text-subtle hover:text-text"
        >
          <X size={18} />
        </button>
        <SetDetailCard entry={entry} images={images} className="w-[288px]">
          <span className="grid grid-cols-6 gap-1.5">
            {[...TIERS].reverse().map((tier) => (
              <button
                key={tier.label}
                type="button"
                aria-label={`Rank ${tier.label}`}
                aria-pressed={score === tier.score}
                onClick={() => vote(tier.score)}
                className={cn(
                  "h-10 font-display text-[22px] leading-none text-bg transition-[filter,opacity] hover:brightness-110",
                  score === tier.score && "ring-2 ring-white ring-offset-2 ring-offset-black",
                  score !== undefined && score !== tier.score && "opacity-50 hover:opacity-100",
                )}
                style={{ backgroundColor: tierColor(tier) }}
              >
                {tier.label}
              </button>
            ))}
          </span>
          <button
            type="button"
            aria-pressed={score === SKIP_TIER.score}
            onClick={() => vote(SKIP_TIER.score)}
            className={cn(
              "h-9 border font-display text-[15px] leading-none tracking-[0.1em] transition-colors",
              score === SKIP_TIER.score ? "border-white text-text" : "border-border2 text-subtle hover:text-text",
            )}
          >
            DIDN'T PLAY
          </button>
        </SetDetailCard>
      </div>
    </div>,
    document.body,
  );
};

const GAP_PX = 8;
const CLOSE_AFTER_VOTE_MS = 600;
