import { Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { useMyListPath } from "../../auth/useMyListPath";
import type { CardImages } from "../../data/cardImages";
import type { PendingSet } from "../../data/setTierRanking";
import type { Ballot } from "../../data/setPoll";
import { useLingeringTooltip } from "../../lib/use-lingering-tooltip";
import { SetGlyph } from "../Brand";
import { FindableText } from "./FindableText";
import { OwnTierChip } from "./OwnTierChip";
import { SetDetailTooltip, ignoreRestoredFocus } from "./SetDetailCard";

export const PendingSets = ({
  pending,
  ownScores,
  images,
  onOpen,
}: {
  pending: PendingSet[];
  ownScores: Ballot;
  images: CardImages;
  onOpen: (code: string, anchor: DOMRect) => void;
}) => {
  const myListPath = useMyListPath();
  const { openKey, onOpenChange, close } = useLingeringTooltip();
  if (pending.length === 0) {
    return null;
  }
  return (
    <section className="mt-3 pb-2">
      <h2 className="font-display text-[16px] leading-none tracking-[0.12em] text-subtle lg:text-[18px]">
        NOT ENOUGH VOTES
      </h2>
      <ul className="mt-2 flex flex-wrap gap-1 lg:gap-1.5">
        {pending.map((entry) => (
          <li key={entry.set.code}>
            <SetDetailTooltip
              entry={entry}
              images={images}
              open={openKey === entry.set.code}
              onOpenChange={(open) => onOpenChange(entry.set.code, open)}
            >
              <button
                type="button"
                aria-label={`Rank ${entry.set.name}`}
                onFocus={ignoreRestoredFocus}
                onClick={(event) => {
                  close();
                  onOpen(entry.set.code, event.currentTarget.getBoundingClientRect());
                }}
                className="relative flex size-11 items-center justify-center border border-border2 bg-surface transition-colors hover:border-white/60"
              >
                <SetGlyph code={entry.set.code} size={24} className="text-subtle" />
                <FindableText text={`${entry.set.name} ${entry.set.code}`} />
                {entry.set.code in ownScores ? (
                  <OwnTierChip
                    score={ownScores[entry.set.code]}
                    className="absolute right-0 top-0 size-4 text-[13px]"
                  />
                ) : null}
              </button>
            </SetDetailTooltip>
          </li>
        ))}
        <li>
          <Link
            to={myListPath}
            className="flex h-11 items-center gap-1.5 border border-green px-3 font-display text-[15px] leading-none tracking-[0.1em] text-green no-underline transition-colors hover:bg-green/10"
          >
            <Plus size={16} />
            RANK MORE SETS
          </Link>
        </li>
      </ul>
    </section>
  );
};
