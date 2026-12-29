import { useLayoutEffect, useState, type RefObject } from "react";
import { TRAY } from "../setPoll/tierParts";
import { fitTileHeight } from "../setPoll/tileFit";

interface TileFit {
  tray: number;
  tier: number;
}

export const useTileFit = (
  rootRef: RefObject<HTMLDivElement>,
  rowsRef: RefObject<HTMLDivElement>,
  rowCounts: number[],
  trayGroups: number[],
  editable: boolean,
  phone: boolean,
): TileFit | null => {
  const [tileFit, setTileFit] = useState<TileFit | null>(null);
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
        ? fitPhoneTiles(rows, rowCounts)
        : fitDesktopTiles(root, rows, rowCounts, trayGroups, editable);
      setTileFit((current) => (current?.tray === next.tray && current.tier === next.tier ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    if (phone) {
      observer.observe(rows);
    }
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
    return tierTileHeight(rows, tierBox, boxWidth, rowCounts);
  };
  if (!trayBox || !trayTiles) {
    return { tray: MIN_TILE, tier: Math.max(MIN_TILE, tierFor(currentTray)) };
  }
  const tray = boxMetrics(trayBox);
  const trayTileGap = boxMetrics(trayTiles).gap;
  const addSetsButton = trayBox.querySelector<HTMLElement>(":scope > button");
  const buttonHeight = addSetsButton ? addSetsButton.offsetHeight + tray.gap : 0;
  for (let candidate = MAX_TRAY_TILE; candidate > MIN_TILE; candidate--) {
    if (trayHeight(candidate, trayGroups, tray.chromeY + buttonHeight, trayTileGap, tray.gap) > height) {
      continue;
    }
    const tier = tierFor(candidate);
    if (tier >= candidate) {
      return { tray: candidate, tier };
    }
  }
  return { tray: MIN_TILE, tier: Math.max(MIN_TILE, tierFor(MIN_TILE)) };
};

const fitPhoneTiles = (rows: HTMLElement, rowCounts: number[]): TileFit => {
  const tierBox = boxMetrics(rows.querySelector<HTMLElement>("[data-tiles]")!);
  const fitted = tierTileHeight(rows, tierBox, tierBox.contentWidth, rowCounts);
  return { tray: PHONE_TRAY_TILE, tier: Math.max(MIN_PHONE_TILE, fitted) };
};

const tierTileHeight = (rows: HTMLElement, tierBox: BoxMetrics, boxWidth: number, rowCounts: number[]): number => {
  const fitted = fitTileHeight({
    boardHeight: rows.clientHeight - FIT_SAFETY_PX,
    rowGap: parseFloat(getComputedStyle(rows).rowGap) || 0,
    boxWidth,
    boxChrome: tierBox.chromeY,
    tileGap: tierBox.gap,
    counts: rowCounts,
    aspect: 1,
  });
  return Math.min(MAX_TIER_TILE, fitted);
};

type BoxMetrics = ReturnType<typeof boxMetrics>;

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
const MAX_TIER_TILE = 160;
const MIN_TILE = 32;
const TRAY_COLUMNS = 7;
const FIT_SAFETY_PX = 4;
const PHONE_TRAY_TILE = 46;
const MIN_PHONE_TILE = 36;
