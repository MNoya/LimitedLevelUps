export interface LineMetrics {
  width: number;
  height: number;
  tileHeight: number;
  boardHeight: number;
}

export interface LineLayout<T> extends LineMetrics {
  lines: T[][][];
}

export interface CanvasShape {
  width: number;
  height: number;
  chromeX: number;
  chromeY: number;
  rowGap: number;
  rowChrome: number;
  tileGap: number;
}

type WidthOf<T> = (tile: T, tileHeight: number) => number;

export const fitLines = <T>(rows: T[][], widthOf: WidthOf<T>, canvas: CanvasShape): LineLayout<T> => {
  const boardHeight = canvas.height - canvas.chromeY;
  const tallest = Math.floor((boardHeight - chromeOfRows(rows.length, canvas)) / rows.length);
  for (let tileHeight = tallest; tileHeight >= SMALLEST_TILE; tileHeight--) {
    const lines = wrapRows(rows, widthOf, tileHeight, canvas.width - canvas.chromeX, canvas.tileGap);
    if (heightOfRows(lines, tileHeight, canvas) <= boardHeight) {
      return { width: canvas.width, height: canvas.height, tileHeight, boardHeight, lines };
    }
  }
  return widestInChat(rows, widthOf, canvas);
};

const widestInChat = <T>(rows: T[][], widthOf: WidthOf<T>, canvas: CanvasShape): LineLayout<T> => {
  const tileHeight = SMALLEST_TILE;
  const step = tileHeight + canvas.tileGap;
  let best: LineLayout<T> | null = null;
  let bestScale = 0;
  for (let width = canvas.width; width <= canvas.width * WIDEST_CANVAS; width += step) {
    const lines = wrapRows(rows, widthOf, tileHeight, width - canvas.chromeX, canvas.tileGap);
    const boardHeight = heightOfRows(lines, tileHeight, canvas);
    const height = boardHeight + canvas.chromeY;
    const scale = Math.min(CHAT_PREVIEW.width / width, CHAT_PREVIEW.height / height);
    if (scale > bestScale) {
      bestScale = scale;
      best = { width, height, tileHeight, boardHeight, lines };
    }
  }
  return best!;
};

const wrapRows = <T>(rows: T[][], widthOf: WidthOf<T>, tileHeight: number, lineWidth: number, tileGap: number) =>
  rows.map((row) => evenLines(row, (tile) => widthOf(tile, tileHeight), lineWidth, tileGap));

export const evenLines = <T>(tiles: T[], widthOf: (tile: T) => number, lineWidth: number, tileGap: number): T[][] => {
  const fewest = wrap(tiles, widthOf, lineWidth, tileGap);
  if (fewest.length <= 1) {
    return fewest;
  }
  const total = tiles.reduce((sum, tile) => sum + widthOf(tile) + tileGap, 0);
  for (let width = total / fewest.length; width < lineWidth; width += EVEN_STEP_PX) {
    const lines = wrap(tiles, widthOf, width, tileGap);
    if (lines.length === fewest.length) {
      return lines;
    }
  }
  return fewest;
};

const wrap = <T>(tiles: T[], widthOf: (tile: T) => number, lineWidth: number, tileGap: number): T[][] => {
  const lines: T[][] = [[]];
  let used = 0;
  for (const tile of tiles) {
    const width = widthOf(tile);
    if (used > 0 && used + width > lineWidth) {
      lines.push([]);
      used = 0;
    }
    lines[lines.length - 1].push(tile);
    used += width + tileGap;
  }
  return lines;
};

const heightOfRows = (lines: unknown[][][], tileHeight: number, canvas: CanvasShape): number => {
  let height = chromeOfRows(lines.length, canvas);
  for (const row of lines) {
    height += row.length * tileHeight + (row.length - 1) * canvas.tileGap;
  }
  return height;
};

const chromeOfRows = (rows: number, { rowGap, rowChrome }: CanvasShape) => rowGap * (rows - 1) + rowChrome * rows;

const SMALLEST_TILE = 40;
const WIDEST_CANVAS = 4;
const CHAT_PREVIEW = { width: 550, height: 350 };
const EVEN_STEP_PX = 4;
