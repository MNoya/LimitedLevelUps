import { useState } from "react";
import { ArrowDownNarrowWide, Undo2 } from "lucide-react";
import { withPlacedNonArena } from "../../data/setHistory";
import { releaseOrder, type SetTiers, type SetTiersEdit } from "../../data/setTiers";
import type { SetSummary } from "../../types/leaderboard";
import { Tooltip } from "../Tooltip";

export const ReleaseSortButton = ({
  sets,
  tiers,
  edit,
}: {
  sets: SetSummary[];
  tiers: SetTiers;
  edit: SetTiersEdit;
}) => {
  const [orderBefore, setOrderBefore] = useState<string[] | null>(null);
  const sorted = releaseOrder(withPlacedNonArena(sets, tiers), tiers);
  const isSorted = sameOrder(sorted, tiers.order);
  const canUndo = isSorted && orderBefore !== null && orderBefore.length === tiers.order.length;
  if (isSorted && !canUndo) {
    return null;
  }

  const sort = () => {
    setOrderBefore(tiers.order);
    edit.arrange(sorted);
  };
  const undo = () => {
    edit.arrange(orderBefore!);
    setOrderBefore(null);
  };
  const Icon = canUndo ? Undo2 : ArrowDownNarrowWide;
  return (
    <Tooltip label={canUndo ? "Undo the sort" : "Sort each tier by release date"} side="bottom">
      <button
        type="button"
        aria-label={canUndo ? "Undo the sort" : "Sort each tier by release date"}
        onClick={canUndo ? undo : sort}
        className="flex h-9 w-9 shrink-0 items-center justify-center gap-2 rounded border border-border2 bg-surface font-display text-[17px] tracking-[0.12em] text-text transition-colors hover:border-green hover:text-green lg:ml-2 lg:h-11 lg:w-auto lg:px-3.5"
      >
        <Icon size={18} />
        <span className="max-lg:hidden">{canUndo ? "UNDO" : "SORT"}</span>
      </button>
    </Tooltip>
  );
};

const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((code, index) => code === b[index]);
