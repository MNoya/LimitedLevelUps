import {
  memo,
  useState,
  type CSSProperties,
  type Dispatch,
  type PointerEvent,
  type ReactNode,
  type SetStateAction,
} from "react";
import { Plus } from "lucide-react";
import { nonArenaSet } from "../../data/setHistory";
import { isPlaced, type SetTiers } from "../../data/setTiers";
import { useLatestCallback } from "../../lib/use-latest-callback";
import { cn } from "../../lib/utils";
import type { SetSummary } from "../../types/leaderboard";
import { GlideBox, TRAY } from "../setPoll/tierParts";
import { AddSetsPicker } from "./AddSets";
import { setsByYear, type SetGroup } from "./setGroups";

export type TrayLayout = "desktop" | "dock" | "side";

export const SetTray = memo(
  ({
    layout,
    sets,
    tiers,
    targeted,
    holding,
    tile,
    onReturn,
    onRemove,
    added,
    onAddedChange,
    dragging,
    onPickerPointerDown,
  }: {
    layout: TrayLayout;
    sets: SetSummary[];
    tiers: SetTiers;
    targeted: boolean;
    holding: boolean;
    tile: (set: SetSummary) => ReactNode;
    onReturn: () => void;
    onRemove: (code: string) => void;
    added: string[];
    onAddedChange: Dispatch<SetStateAction<string[]>>;
    dragging: boolean;
    onPickerPointerDown: (code: string, event: PointerEvent<HTMLElement>, onTap: () => void) => void;
  }) => {
    const [picking, setPicking] = useState(false);
    const styles = LAYOUT_STYLES[layout];
    const listCodes = new Set([...sets.map((set) => set.code), ...added, ...tiers.order]);
    const rankedCount = [...listCodes].filter((code) => isPlaced(tiers, code)).length;
    const listed = (list: SetSummary[]) =>
      layout === "desktop" ? list : list.filter((set) => !isPlaced(tiers, set.code));

    const groups: SetGroup[] = setsByYear(listed(sets));
    const waiting = added.filter((code) => !isPlaced(tiers, code) && !sets.some((set) => set.code === code));
    if (waiting.length > 0) {
      groups.unshift([ADDED_LABEL, waiting.map(nonArenaSet)]);
    }

    const toggleAdded = useLatestCallback((code: string) => {
      const placed = isPlaced(tiers, code);
      if (placed) {
        onRemove(code);
      }
      onAddedChange((current) =>
        placed || current.includes(code) ? current.filter((other) => other !== code) : [...current, code],
      );
    });

    return (
      <div className={cn("flex min-h-0 flex-col", styles.column)}>
        <div className="flex shrink-0 items-center gap-3 lg:h-11">
          <span className={cn(TITLE_TEXT, "flex-1 text-text")}>
            {rankedCount < listCodes.size ? "DRAG EACH SET INTO A TIER" : null}
          </span>
          <span className={cn(TITLE_TEXT, "tabular-nums text-subtle")}>
            {rankedCount}/{listCodes.size}
          </span>
          {layout === "dock" ? <AddSetsButton onClick={() => setPicking(true)} className="h-8 px-3" /> : null}
        </div>
        <div
          data-drop={TRAY}
          onClick={onReturn}
          className={cn(
            "flex min-h-0 flex-col gap-2 border border-border bg-surface p-2",
            styles.box,
            holding && "cursor-pointer",
            targeted && "ring-2 ring-inset ring-green",
          )}
        >
          <div className={cn("flex", styles.groups)}>
            {layout === "dock" ? (
              <TrayStrip groups={groups} tile={tile} />
            ) : (
              groups.map(([label, groupSets]) => (
                <div key={label} className="flex">
                  <GroupLabel label={label} className="max-lg:w-8 max-lg:pl-0" />
                  <GlideBox className={cn("grid flex-1 content-start gap-1", styles.grid)}>
                    {groupSets.map(tile)}
                  </GlideBox>
                </div>
              ))
            )}
          </div>
          {layout !== "dock" ? <AddSetsButton onClick={() => setPicking(true)} className="h-10" /> : null}
        </div>
        {picking ? (
          <AddSetsPicker
            arenaSets={sets}
            added={[...added, ...tiers.order]}
            onToggle={toggleAdded}
            dragging={dragging}
            onTilePointerDown={onPickerPointerDown}
            onClose={() => setPicking(false)}
          />
        ) : null}
      </div>
    );
  },
);

const TrayStrip = ({ groups, tile }: { groups: SetGroup[]; tile: (set: SetSummary) => ReactNode }) => {
  const mostRows = rowsToFit(groups);
  return (
    <GlideBox className="flex shrink-0 gap-3">
      {groups.map(([label, groupSets]) => (
        <div
          key={label}
          className={cn("flex shrink-0 flex-col items-start gap-1.5", STRIP_COLUMNS)}
          style={columnsByHeight(groupSets.length, mostRows)}
        >
          <GroupLabel label={label} className="self-start px-0" />
          <div className="grid grid-cols-[repeat(var(--columns),var(--tile-h))] content-start gap-1">
            {groupSets.map(tile)}
          </div>
        </div>
      ))}
    </GlideBox>
  );
};

const GroupLabel = ({ label, className }: { label: string; className?: string }) => (
  <span
    className={cn(
      "self-center px-1 text-center font-display text-[18px] leading-none tracking-[0.04em] text-subtle lg:pl-0 lg:pr-[11px] lg:text-[20px]",
      className,
    )}
  >
    {label === ADDED_LABEL ? (
      <Plus size={18} strokeWidth={2.5} className="mx-auto box-content px-[3px]" aria-label="Added sets" />
    ) : (
      label
    )}
  </span>
);

const ADDED_LABEL = "+";

const rowsToFit = (groups: SetGroup[]): number => {
  for (let rows = 1; rows < MOST_STRIP_ROWS; rows++) {
    let columns = 0;
    for (const [, groupSets] of groups) {
      columns += Math.ceil(groupSets.length / rows);
    }
    if (columns <= STRIP_COLUMNS_IN_VIEW) {
      return rows;
    }
  }
  return MOST_STRIP_ROWS;
};

const columnsByHeight = (setCount: number, mostRows: number) =>
  ({
    "--columns-short": setCount,
    "--columns-regular": Math.ceil(setCount / Math.min(2, mostRows)),
    "--columns-tall": Math.ceil(setCount / Math.min(3, mostRows)),
    "--columns-tallest": Math.ceil(setCount / mostRows),
  }) as CSSProperties;

const MOST_STRIP_ROWS = 4;
const STRIP_COLUMNS_IN_VIEW = 7;
const STRIP_COLUMNS =
  "[--columns:var(--columns-regular)] short:[--columns:var(--columns-short)] [@media(min-height:780px)]:[--columns:var(--columns-tall)] [@media(min-height:900px)]:[--columns:var(--columns-tallest)]";

const AddSetsButton = ({ onClick, className }: { onClick: () => void; className: string }) => (
  <button
    type="button"
    onClick={(event) => {
      event.stopPropagation();
      onClick();
    }}
    className={cn(
      "flex shrink-0 items-center justify-center gap-1.5 border border-green bg-surface font-display text-[15px] leading-none tracking-[0.1em] text-green transition-colors hover:border-white/60 hover:text-white",
      className,
    )}
  >
    <Plus size={16} />
    ADD SETS
  </button>
);

const TITLE_TEXT =
  "flex h-10 items-center border-b-2 border-transparent font-display text-[16px] leading-none tracking-[0.06em] lg:h-11 lg:text-[22px] lg:tracking-[0.12em]";

interface LayoutStyles {
  column: string;
  box: string;
  groups: string;
  grid?: string;
}

const LAYOUT_STYLES: Record<TrayLayout, LayoutStyles> = {
  desktop: {
    column: "h-full w-max gap-[14px]",
    box: "w-[calc(var(--tile-h)*7+7rem)] p-3",
    groups:
      "-m-1 -mr-2 flex-col gap-2 overflow-y-auto overflow-x-hidden p-1 [scrollbar-gutter:stable] [scrollbar-width:thin]",
    grid: "grid-cols-[repeat(7,var(--tile-h))] gap-1.5",
  },
  dock: {
    column: "w-full gap-1",
    box: "",
    groups: "min-h-[var(--tile-h)] overflow-x-auto overscroll-contain",
  },
  side: {
    column: "h-full w-[256px] gap-1",
    box: "flex-1",
    groups: "flex-col gap-2 overflow-y-auto overscroll-contain",
    grid: "grid-cols-[repeat(4,var(--tile-h))]",
  },
};
