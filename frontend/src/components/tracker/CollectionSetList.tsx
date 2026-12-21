import { Check } from "lucide-react";
import { Link } from "react-router-dom";

import { setCompletion, type CountMode } from "../../data/collectionSets";
import type { CollectionSet } from "../../data/trackerApi";
import { cn } from "../../lib/utils";
import { useIsMobile } from "../../lib/use-is-mobile";
import { SetGlyph } from "../Brand";
import { PercentBar } from "./CompletionRing";
import { ColorRings, RarityRings } from "./CollectionSummary";

export const SetList = ({
  sets,
  mode,
  setPath,
}: {
  sets: CollectionSet[];
  mode: CountMode;
  setPath: (setCode: string) => string;
}) => {
  const compact = useIsMobile(640);
  if (compact) {
    return (
      <div className="flex flex-col gap-[1px] border border-border bg-border">
        {sets.map((set) => (
          <SetRow key={set.code} set={set} mode={mode} to={setPath(set.code)} />
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {sets.map((set) => (
        <SetCard key={set.code} set={set} mode={mode} to={setPath(set.code)} />
      ))}
    </div>
  );
};

const SetRow = ({ set, mode, to }: { set: CollectionSet; mode: CountMode; to: string }) => {
  const { owned, total, percent } = setCompletion(set, mode);
  const complete = owned === total;
  return (
    <Link to={to} className="flex flex-col gap-2.5 bg-surface px-4 py-3 active:bg-surface2">
      <span className="flex items-center gap-x-3">
        <SetGlyph code={set.code} size={22} />
        <span className="min-w-0 flex-1 truncate text-[15px] text-text">{set.name}</span>
        <CompletionPercent percent={percent} complete={complete} className="text-[19px]" />
      </span>
      <PercentBar percent={percent} complete={complete} />
    </Link>
  );
};

const SetCard = ({ set, mode, to }: { set: CollectionSet; mode: CountMode; to: string }) => {
  const { owned, total, percent } = setCompletion(set, mode);
  const complete = owned === total;
  return (
    <Link
      to={to}
      className={cn(
        "flex flex-col border bg-surface transition-colors hover:border-green",
        "[contain-intrinsic-size:auto_214px] [content-visibility:auto]",
        complete ? "border-green" : "border-border",
      )}
    >
      <span className="relative flex items-center gap-x-3 overflow-hidden border-b border-border bg-surface2 px-4 py-3">
        <span className="pointer-events-none absolute -right-2 top-1/2 -translate-y-1/2 opacity-10">
          <SetGlyph code={set.code} size={84} />
        </span>
        <SetGlyph code={set.code} size={24} />
        <span className="min-w-0">
          <span className="block truncate text-[15px] text-text">{set.name}</span>
          <span className="block text-[13px] text-subtle">{releaseMonth(set.releasedAt)}</span>
        </span>
      </span>
      <span className="flex flex-col gap-3.5 px-4 py-4">
        <span>
          <span className="flex items-baseline justify-between font-display leading-none tabular-nums">
            <CompletionPercent percent={percent} complete={complete} className="text-[22px]" />
            <span className="text-[15px] text-subtle">
              {owned.toLocaleString()}/{total.toLocaleString()}
            </span>
          </span>
          <PercentBar percent={percent} complete={complete} className="mt-2" />
        </span>
        <ColorRings sets={[set]} mode={mode} size={28} />
        <RarityRings sets={[set]} mode={mode} size={28} />
      </span>
    </Link>
  );
};

const CompletionPercent = ({
  percent,
  complete,
  className,
}: {
  percent: number;
  complete: boolean;
  className: string;
}) => (
  <span
    className={cn(
      "flex items-center gap-x-1.5 font-display leading-none tabular-nums",
      complete ? "text-green" : "text-text",
      className,
    )}
  >
    {percent}%{complete && <Check size={18} strokeWidth={3} aria-label="Complete" />}
  </span>
);

const releaseMonth = (releasedAt: string | null): string => {
  if (!releasedAt) {
    return "";
  }
  return new Date(`${releasedAt}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
};
