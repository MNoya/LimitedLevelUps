import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Check, Search, X } from "lucide-react";
import { searchNonArenaSets, type SetSearch } from "../../data/setHistory";
import { MOUSE_HOVERS } from "../../lib/pointer";
import { useEscapeKey } from "../../lib/use-escape-key";
import { cn } from "../../lib/utils";
import type { SetSummary } from "../../types/leaderboard";
import { GlyphFace } from "./parts";
import { SetNameTooltip } from "./SetNameTooltip";
import { setsByYear, type SetGroup } from "./setGroups";

export const AddSetsPicker = ({
  arenaSets,
  added,
  onToggle,
  onClose,
  dragging,
  onTilePointerDown,
}: {
  arenaSets: SetSummary[];
  added: string[];
  onToggle: (code: string) => void;
  onClose: () => void;
  dragging: boolean;
  onTilePointerDown: (code: string, event: PointerEvent<HTMLElement>, onTap: () => void) => void;
}) => {
  const search = useNonArenaSearch(arenaSets);
  const groups: SetGroup[] = setsByYear(search.sets);
  if (search.custom) {
    groups.unshift(["NEW", [search.custom]]);
  }
  const pickerTile = (set: SetSummary) => (
    <PickerTile
      key={set.code}
      set={set}
      added={added.includes(set.code)}
      tooltipOff={dragging && MOUSE_HOVERS}
      onToggle={onToggle}
      onPointerDown={onTilePointerDown}
    />
  );
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => dialogRef.current?.focus(), []);

  useEscapeKey(onClose);

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-2 transition-opacity duration-150",
        dragging && "pointer-events-none opacity-0",
      )}
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label="Add sets"
        onClick={(event) => event.stopPropagation()}
        className="flex h-full md:h-[min(780px,92vh)] w-full max-w-[500px] md:max-w-[720px] xl:max-w-[1060px] flex-col gap-3 border border-border2 bg-surface p-3 outline-none lg:p-5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="shrink-0 font-display text-[20px] md:flex-1 md:text-[22px] md:pr-3 md:text-center lg:pr-5 leading-none tracking-[0.1em] text-text">
            ADD SETS
          </h2>
          <PickerInstructions />
          <div className="flex justify-end md:flex-1 md:pl-3 lg:pl-5">
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="-m-2 p-2.5 text-subtle hover:text-text"
            >
              <X size={22} />
            </button>
          </div>
        </div>
        <SetSearchField query={search.query} onChange={search.setQuery} />
        {groups.length === 0 && search.masters.length === 0 ? (
          <p className="m-auto text-center text-[14px] text-text">{noMatchHint(search.query, arenaSets)}</p>
        ) : null}
        <div className="-m-1 min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 [scrollbar-gutter:stable] [scrollbar-width:thin]">
          {search.masters.length > 0 ? (
            <section className="flex items-center pb-6">
              <h3 className="w-14 shrink-0 pr-2 text-center font-display text-[14px] leading-none tracking-[0.02em] text-subtle lg:text-[16px]">
                MASTER
                <br />
                SETS
              </h3>
              <div className="grid min-w-0 flex-1 grid-cols-4 gap-1.5 md:grid-cols-8 xl:grid-cols-[repeat(15,minmax(0,1fr))]">
                {search.masters.map(pickerTile)}
              </div>
            </section>
          ) : null}
          <div className="gap-x-6 pl-3.5 md:columns-2 xl:columns-3">
            {groups.map(([label, groupSets]) => (
              <div key={label} className="flex break-inside-avoid items-center gap-2.5 pb-2">
                <span className="w-8 shrink-0 font-display text-[20px] leading-none tracking-[0.04em] text-subtle">
                  {label}
                </span>
                <div
                  className={cn("grid min-w-0 flex-1 gap-1.5", groupSets.length === 5 ? "grid-cols-5" : "grid-cols-4")}
                >
                  {groupSets.map(pickerTile)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

interface NonArenaSearch extends SetSearch {
  query: string;
  setQuery: (query: string) => void;
}

const useNonArenaSearch = (arenaSets: SetSummary[]): NonArenaSearch => {
  const [query, setQuery] = useState("");
  const found = useMemo(() => searchNonArenaSets(query, arenaSets), [query, arenaSets]);
  return { ...found, query, setQuery };
};

const noMatchHint = (query: string, arenaSets: SetSummary[]): string => {
  const code = query.trim().toUpperCase();
  if (arenaSets.some((set) => set.code === code)) {
    return `${code} is already in the Arena sets`;
  }
  return "Custom codes have 3 to 5 letters or numbers";
};

const SetSearchField = ({ query, onChange }: { query: string; onChange: (query: string) => void }) => (
  <label className="flex h-10 shrink-0 items-center gap-2 border border-border2 bg-bg px-3 text-subtle focus-within:border-green">
    <Search size={16} className="shrink-0" />
    <input
      type="search"
      value={query}
      onChange={(event) => onChange(event.target.value)}
      placeholder="Search or add a code"
      aria-label="Search or add a code"
      className="min-w-0 flex-1 bg-transparent text-[16px] text-text outline-none placeholder:text-subtle lg:text-[14px]"
    />
  </label>
);

const PickerInstructions = () => (
  <dl className="grid grid-cols-[auto_auto] items-baseline gap-x-2 gap-y-1 text-[13px] md:flex md:text-[14px] leading-tight text-text">
    <dt className={INSTRUCTION_ACTION}>
      <span className="[@media(pointer:coarse)]:hidden">DRAG</span>
      <span className="hidden [@media(pointer:coarse)]:inline">HOLD & DRAG</span>
    </dt>
    <dd>Add to a tier</dd>
    <dt className={cn(INSTRUCTION_ACTION, "md:ml-5")}>
      <span className="[@media(pointer:coarse)]:hidden">CLICK</span>
      <span className="hidden [@media(pointer:coarse)]:inline">TAP</span>
    </dt>
    <dd>Add without a tier</dd>
  </dl>
);

const INSTRUCTION_ACTION = "font-display tracking-[0.1em] text-green";

const PickerTile = memo(
  ({
    set,
    added,
    tooltipOff,
    onToggle,
    onPointerDown,
  }: {
    set: SetSummary;
    added: boolean;
    tooltipOff: boolean;
    onToggle: (code: string) => void;
    onPointerDown: (code: string, event: PointerEvent<HTMLElement>, onTap: () => void) => void;
  }) => (
    <button
      type="button"
      aria-pressed={added}
      onPointerDown={(event) => onPointerDown(set.code, event, () => onToggle(set.code))}
      onClick={(event) => {
        if (event.detail === 0) {
          onToggle(set.code);
        }
      }}
      className={cn(
        "relative h-[58px] md:h-[64px] cursor-grab touch-pan-y select-none border transition-colors [-webkit-touch-callout:none]",
        added ? "border-green ring-1 ring-green" : "border-black/40 hover:border-white/60",
      )}
    >
      <GlyphFace set={set} glyphSize={28} className="absolute inset-0" />
      <SetNameTooltip set={set} disabled={tooltipOff} />
      {added ? <Check size={16} className="absolute right-1 top-1 text-green" /> : null}
    </button>
  ),
);
