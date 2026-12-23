import { LayoutGrid, ListOrdered, type LucideIcon } from "lucide-react";
import { cn } from "../../lib/utils";

export type RankingLayout = "rows" | "tiers";

export const RankingLayoutToggle = ({
  value,
  onChange,
}: {
  value: RankingLayout;
  onChange: (layout: RankingLayout) => void;
}) => (
  <div
    role="group"
    aria-label="Layout"
    className="flex h-9 shrink-0 rounded border border-border2 max-lg:order-1 max-lg:ml-auto lg:h-11"
  >
    {LAYOUTS.map(({ layout, label, Icon }) => (
      <button
        key={layout}
        type="button"
        aria-label={label}
        aria-pressed={value === layout}
        onClick={() => onChange(layout)}
        className={cn(
          "flex w-9 items-center justify-center gap-2 font-display text-[17px] leading-none tracking-[0.12em] transition-colors lg:w-auto lg:px-3.5",
          value === layout ? "bg-green/15 text-green" : "text-subtle hover:text-text",
        )}
      >
        <Icon size={18} />
        <span className="max-lg:hidden">{label.toUpperCase()}</span>
      </button>
    ))}
  </div>
);

const LAYOUTS: { layout: RankingLayout; label: string; Icon: LucideIcon }[] = [
  { layout: "rows", label: "Ranking", Icon: ListOrdered },
  { layout: "tiers", label: "Tiers", Icon: LayoutGrid },
];
