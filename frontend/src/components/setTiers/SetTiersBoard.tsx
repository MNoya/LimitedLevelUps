import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { SKIP_TIER, TIERS } from "../../data/setPoll";
import { isPlaced, tierMembers, type SetTiers, type SetTiersEdit } from "../../data/setTiers";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsMobile } from "../../lib/use-is-mobile";
import { cn } from "../../lib/utils";
import type { SetSummary } from "../../types/leaderboard";
import {
  DragGhost,
  GlideBox,
  SetTile,
  TRAY,
  TierRow,
  dropNeighbors,
  rowEntries,
  usePointerDrag,
  type DropTarget,
} from "../setPoll/tierParts";
import { fitTileHeight } from "../setPoll/tileFit";
import { DIDNT_PLAY_CAPTION, GlyphFace } from "./parts";

export function SetTiersBoard({
  sets,
  tiers,
  edit,
  header,
}: {
  sets: SetSummary[];
  tiers: SetTiers;
  edit: SetTiersEdit | null;
  header: ReactNode;
}) {
  const [held, setHeld] = useState<string | null>(null);
  const toggleHeld = (code: string) => setHeld((current) => (current === code ? null : code));
  const { drag, dragRef, ghostRef, startDrag } = usePointerDrag({
    onDrop: (code, target) => place(code, target),
    onTap: toggleHeld,
  });
  const members = tierMembers(sets, tiers);
  const unrankedCount = sets.filter((set) => !isPlaced(tiers, set.code)).length;
  const target = drag?.active ? drag.target : null;
  const choosing = held !== null || Boolean(drag?.active);
  const dragged = drag?.active ? sets.find((set) => set.code === drag.code) : undefined;
  const rows = edit || members.get(SKIP_TIER)!.length > 0 ? [...TIERS, SKIP_TIER] : TIERS;
  const phone = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);
  const trayYears = setsByYear(phone ? sets.filter((set) => !isPlaced(tiers, set.code)) : sets);

  const place = (code: string, target: DropTarget | null) => {
    setHeld(null);
    if (!target || !edit) {
      return;
    }
    if (target.zone === TRAY) {
      edit.clear(code);
      return;
    }
    const tier = rows.find((candidate) => candidate.label === target.zone)!;
    const { before, after } = dropNeighbors(members.get(tier)!, code, target.index);
    edit.place(code, tier.score, before, after);
  };

  const tile = (set: SetSummary) =>
    edit ? (
      <SetTile
        key={set.code}
        code={set.code}
        sizeClass={SQUARE_TILE}
        held={held === set.code}
        lifted={dragged?.code === set.code}
        onPointerDown={(event) => startDrag(set.code, event)}
        onKeyPick={() => toggleHeld(set.code)}
      >
        <BoardFace set={set} />
      </SetTile>
    ) : (
      <span key={set.code} className={cn(SQUARE_TILE, "relative shrink-0 overflow-hidden border border-black/40")}>
        <BoardFace set={set} />
      </span>
    );

  const rowCounts = rows.map(
    (tier) =>
      members.get(tier)!.filter((set) => set.code !== dragged?.code).length + (target?.zone === tier.label ? 1 : 0),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const tileFit = useTileFit(
    rootRef,
    rowsRef,
    rowCounts,
    trayYears.map(([, yearSets]) => yearSets.length),
    edit !== null,
    phone,
  );

  return (
    <div
      ref={rootRef}
      className="flex select-none flex-col gap-3 [--tile-h:52px] lg:min-h-0 lg:flex-1 lg:flex-row lg:gap-4"
      style={
        tileFit ? ({ "--tile-h": `${tileFit.tray}px`, "--tier-h": `${tileFit.tier}px` } as CSSProperties) : undefined
      }
    >
      <div className="flex min-w-0 flex-1 flex-col gap-3 lg:gap-[14px]">
        <div className={HEADER_ROW}>{header}</div>
        <div
          ref={rowsRef}
          className="flex min-h-0 flex-1 flex-col gap-[5px] lg:overflow-y-auto"
          style={tileFit ? ({ "--tile-h": "var(--tier-h)" } as CSSProperties) : undefined}
        >
          {rows.map((tier) => (
            <TierRow
              key={tier.label}
              tier={tier}
              caption={tier === SKIP_TIER ? DIDNT_PLAY_CAPTION : tier.label}
              targeted={target?.zone === tier.label}
              choosing={choosing}
              onClick={() => held && place(held, { zone: tier.label, index: Number.MAX_SAFE_INTEGER })}
            >
              {rowEntries({
                tier,
                members: members.get(tier)!,
                draggedCode: dragged?.code,
                target,
                tile,
                sizeClass: SQUARE_TILE,
              })}
            </TierRow>
          ))}
        </div>
      </div>
      {edit ? (
        <div className="flex shrink-0 flex-col gap-1.5 lg:h-full lg:w-max lg:gap-[14px]">
          <div
            className={cn(
              HEADER_ROW,
              "relative justify-center font-display text-[15px] leading-none tracking-[0.14em] max-lg:min-h-[15px] lg:items-end lg:pb-[2px] lg:text-[17px]",
            )}
          >
            {unrankedCount > 0 ? <span className="text-center text-text">DRAG EACH SET INTO A TIER</span> : null}
            <span className="absolute right-0 tabular-nums text-subtle">
              {sets.length - unrankedCount}/{sets.length}
            </span>
          </div>
          <div
            data-drop={TRAY}
            onClick={() => held && place(held, { zone: TRAY, index: 0 })}
            className={cn(
              "flex flex-col gap-2 border border-border bg-surface p-2 pr-1.5 max-lg:min-h-[calc(var(--tile-h)+1rem)] lg:min-h-0 lg:overflow-y-auto lg:overflow-x-hidden lg:p-3",
              target?.zone === TRAY && "ring-2 ring-inset ring-green",
            )}
          >
            {trayYears.map(([year, yearSets]) => (
              <div key={year} className="flex">
                <GlideBox className="flex flex-1 flex-wrap content-start gap-1 lg:grid lg:grid-cols-[repeat(7,var(--tile-h))] lg:gap-1.5">
                  {yearSets.map((set) => {
                    if (isPlaced(tiers, set.code)) {
                      return <PlacedSlot key={set.code} set={set} />;
                    }
                    if (dragged?.code === set.code) {
                      return [<LiftedSlot key={`${set.code}-slot`} />, tile(set)];
                    }
                    return tile(set);
                  })}
                </GlideBox>
                <span className="self-center px-1.5 font-display text-[20px] leading-none tracking-[0.04em] text-subtle lg:pl-[11px] lg:pr-0">
                  {`'${year.slice(2)}`}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {drag && dragged ? (
        <DragGhost drag={dragRef.current ?? drag} ghostRef={ghostRef}>
          <BoardFace set={dragged} />
        </DragGhost>
      ) : null}
    </div>
  );
}

function BoardFace({ set }: { set: SetSummary }) {
  return (
    <GlyphFace set={set} glyphSize="calc(var(--tile-h) * 0.46)" className="pointer-events-none absolute inset-0" />
  );
}

function LiftedSlot() {
  return <span className={cn(SQUARE_TILE, "shrink-0 border-2 border-dashed border-border2")} />;
}

function PlacedSlot({ set }: { set: SetSummary }) {
  return (
    <span
      className={cn(SQUARE_TILE, "relative shrink-0 overflow-hidden border border-dashed border-border2 opacity-30")}
    >
      <BoardFace set={set} />
    </span>
  );
}

const HEADER_ROW = "flex items-center gap-3 lg:h-11";
const SQUARE_TILE = "size-[var(--tile-h)]";

const setsByYear = (sets: SetSummary[]): [string, SetSummary[]][] => {
  const years = new Map<string, SetSummary[]>();
  for (const set of sets) {
    const year = set.startDate.slice(0, 4);
    const yearSets = years.get(year);
    if (yearSets) {
      yearSets.push(set);
    } else {
      years.set(year, [set]);
    }
  }
  return [...years.entries()];
};

interface TileFit {
  tray: number;
  tier: number;
}

const useTileFit = (
  rootRef: RefObject<HTMLDivElement>,
  rowsRef: RefObject<HTMLDivElement>,
  rowCounts: number[],
  trayGroups: number[],
  editable: boolean,
  phone: boolean,
): TileFit | null => {
  const [tileFit, setTileFit] = useState<TileFit | null>(null);
  const counts = useRef({ rowCounts, trayGroups });
  counts.current = { rowCounts, trayGroups };
  const key = `${rowCounts.join(",")}|${trayGroups.join(",")}`;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const rows = rowsRef.current;
    if (!root || !rows) {
      return;
    }
    const measure = () => {
      if (root.clientWidth === 0) {
        setTileFit(null);
        return;
      }
      const next = phone
        ? fitPhoneTiles(root)
        : fitDesktopTiles(root, rows, counts.current.rowCounts, counts.current.trayGroups, editable);
      setTileFit((current) => (current?.tray === next.tray && current.tier === next.tier ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [rootRef, rowsRef, key, editable, phone]);
  return tileFit;
};

const fitDesktopTiles = (
  root: HTMLElement,
  rows: HTMLElement,
  rowCounts: number[],
  trayGroups: number[],
  editable: boolean,
): TileFit => {
  const tierBox = boxMetrics(rows.querySelector<HTMLElement>("[data-tiles]")!);
  const trayBox = root.querySelector<HTMLElement>(`[data-drop="${TRAY}"]`);
  const trayTiles = trayBox?.querySelector<HTMLElement>("[data-tiles]");
  const currentTray = parseFloat(getComputedStyle(root).getPropertyValue("--tile-h"));
  const height = rows.clientHeight;
  const tierFor = (tray: number) => {
    const boxWidth = tierBox.contentWidth + (editable ? TRAY_COLUMNS * (currentTray - tray) : 0);
    const boardFit = fitTileHeight({
      boardHeight: height - FIT_SAFETY_PX,
      rowGap: parseFloat(getComputedStyle(rows).rowGap) || 0,
      boxWidth,
      boxChrome: tierBox.chromeY,
      tileGap: tierBox.gap,
      counts: rowCounts,
      aspect: 1,
    });
    return Math.min(MAX_TIER_TILE, boardFit);
  };
  if (!trayBox || !trayTiles) {
    return { tray: MIN_TILE, tier: Math.max(MIN_TILE, tierFor(currentTray)) };
  }
  const tray = boxMetrics(trayBox);
  const trayTileGap = boxMetrics(trayTiles).gap;
  for (let candidate = MAX_TRAY_TILE; candidate > MIN_TILE; candidate--) {
    if (trayHeight(candidate, trayGroups, tray.chromeY, trayTileGap, tray.gap) > height) {
      continue;
    }
    const tier = tierFor(candidate);
    if (tier >= candidate) {
      return { tray: candidate, tier };
    }
  }
  return { tray: MIN_TILE, tier: Math.max(MIN_TILE, tierFor(MIN_TILE)) };
};

const fitPhoneTiles = (root: HTMLElement): TileFit => {
  const tierBox = root.querySelector<HTMLElement>("[data-drop] [data-tiles]");
  const trayBox = root.querySelector<HTMLElement>(`[data-drop="${TRAY}"] [data-tiles]`);
  return {
    tray: trayBox ? fillRow(boxMetrics(trayBox), PHONE_TRAY_TARGET) : PHONE_TRAY_TARGET,
    tier: tierBox ? fillRow(boxMetrics(tierBox), PHONE_TIER_TARGET) : PHONE_TIER_TARGET,
  };
};

const boxMetrics = (box: HTMLElement) => {
  const style = getComputedStyle(box);
  const px = (value: string) => parseFloat(value) || 0;
  return {
    contentWidth: box.clientWidth - px(style.paddingLeft) - px(style.paddingRight),
    chromeY:
      px(style.marginTop) +
      px(style.marginBottom) +
      px(style.paddingTop) +
      px(style.paddingBottom) +
      px(style.borderTopWidth) +
      px(style.borderBottomWidth),
    gap: px(style.rowGap),
  };
};

const fillRow = ({ contentWidth, gap }: ReturnType<typeof boxMetrics>, target: number): number => {
  const perRow = Math.max(1, Math.floor((contentWidth + gap) / (target + gap)));
  return Math.floor((contentWidth - (perRow - 1) * gap) / perRow);
};

const trayHeight = (tile: number, groups: number[], chromeY: number, tileGap: number, groupGap: number): number => {
  if (groups.length === 0) {
    return 0;
  }
  let lines = 0;
  for (const count of groups) {
    lines += Math.ceil(count / TRAY_COLUMNS);
  }
  return chromeY + lines * tile + (lines - groups.length) * tileGap + (groups.length - 1) * groupGap;
};

const MAX_TRAY_TILE = 56;
const MAX_TIER_TILE = 88;
const MIN_TILE = 32;
const TRAY_COLUMNS = 7;
const FIT_SAFETY_PX = 4;
const PHONE_TIER_TARGET = 54;
const PHONE_TRAY_TARGET = 48;
