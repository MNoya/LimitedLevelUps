import type { ReactNode } from "react";

import { COLLECTION_COLORS, COLLECTION_RARITIES, completion, type CountMode } from "../../data/collectionSets";
import type { CollectionColor, CollectionSet, CollectionSyncSummary } from "../../data/trackerApi";
import { cn } from "../../lib/utils";
import { columnPipClass, columnPipSize } from "../TierGrid";
import { WildcardIcon } from "../WildcardIcon";
import { PercentBar, CompletionRing } from "./CompletionRing";

const COLOR_NAMES: Record<CollectionColor, string> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  M: "Multicolor",
  C: "Colorless",
};
const RARITY_NAMES = { common: "Common", uncommon: "Uncommon", rare: "Rare", mythic: "Mythic" };

export const CollectionSummary = ({
  sync,
  sets,
  mode,
}: {
  sync: CollectionSyncSummary;
  sets: CollectionSet[];
  mode: CountMode;
}) => {
  const total = completion(
    sets.flatMap((set) => Object.values(set.rarities)),
    mode,
  );
  return (
    <section className="grid gap-[1px] border border-border bg-border lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex flex-col justify-between gap-4 bg-surface px-5 py-4">
        <div>
          <div className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-2.5 lg:flex-nowrap lg:justify-start">
            <span className="w-full text-center lg:w-auto">
              <PanelLabel>COLLECTION</PanelLabel>
            </span>
            <span className="font-display text-[26px] leading-none tabular-nums text-text lg:ml-auto">
              {total.percent}%
            </span>
            <span className="font-display text-[17px] leading-none tabular-nums text-subtle">
              {total.owned.toLocaleString()}/{total.total.toLocaleString()}
            </span>
          </div>
          <PercentBar percent={total.percent} complete={total.owned === total.total} className="mt-2.5" />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 lg:justify-between">
          <ColorRings sets={sets} mode={mode} size={34} showPercent />
          <RarityRings sets={sets} mode={mode} size={34} showPercent />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-[1px]">
        <Cell label="WILDCARDS" className="col-span-3">
          <span className="flex items-center gap-x-5">
            {COLLECTION_RARITIES.map((rarity) => (
              <span key={rarity} className="flex items-center gap-x-1.5">
                <WildcardIcon rarity={rarity} size={18} />
                {sync.wildcards[rarity].toLocaleString()}
              </span>
            ))}
          </span>
        </Cell>
        <Cell label="GOLD" valueClassName="text-gold">
          {sync.gold.toLocaleString()}
        </Cell>
        <Cell label="GEMS" valueClassName="text-blue">
          {sync.gems.toLocaleString()}
        </Cell>
        <Cell label="VAULT">{sync.vaultProgress}%</Cell>
      </div>
    </section>
  );
};

export const ColorRings = ({
  sets,
  mode,
  size,
  showPercent = false,
}: {
  sets: CollectionSet[];
  mode: CountMode;
  size: number;
  showPercent?: boolean;
}) => (
  <span className={cn("flex items-center", showPercent ? "gap-x-3" : "gap-x-2")}>
    {COLLECTION_COLORS.map((color) => (
      <CompletionRing
        key={color}
        size={size}
        showPercent={showPercent}
        label={COLOR_NAMES[color]}
        completion={completion(
          sets.map((set) => set.colors[color]),
          mode,
        )}
      >
        <i className={columnPipClass(color)} style={{ fontSize: columnPipSize(color, size * 0.5) }} />
      </CompletionRing>
    ))}
  </span>
);

export const RarityRings = ({
  sets,
  mode,
  size,
  showPercent = false,
}: {
  sets: CollectionSet[];
  mode: CountMode;
  size: number;
  showPercent?: boolean;
}) => (
  <span className={cn("flex items-center", showPercent ? "gap-x-3" : "gap-x-2")}>
    {COLLECTION_RARITIES.map((rarity) => (
      <CompletionRing
        key={rarity}
        size={size}
        showPercent={showPercent}
        label={RARITY_NAMES[rarity]}
        completion={completion(
          sets.map((set) => set.rarities[rarity]),
          mode,
        )}
      >
        <WildcardIcon rarity={rarity} size={size * 0.38} />
      </CompletionRing>
    ))}
  </span>
);

const PanelLabel = ({ children }: { children: string }) => (
  <span className="font-display text-[12px] leading-none tracking-[0.16em] text-subtle">{children}</span>
);

const Cell = ({
  label,
  className,
  valueClassName = "text-text",
  children,
}: {
  label: string;
  className?: string;
  valueClassName?: string;
  children: ReactNode;
}) => (
  <div className={cn("flex flex-col items-center justify-center gap-2 bg-surface px-5 py-3.5", className)}>
    <PanelLabel>{label}</PanelLabel>
    <span className={cn("font-display text-[18px] leading-none tabular-nums", valueClassName)}>{children}</span>
  </div>
);
