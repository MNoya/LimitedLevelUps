export const TILE_ASPECT = 1.7;

export function fitTileHeight({
  boardHeight,
  rowGap,
  boxWidth,
  boxChrome,
  tileGap,
  counts,
}: {
  boardHeight: number;
  rowGap: number;
  boxWidth: number;
  boxChrome: number;
  tileGap: number;
  counts: number[];
}): number {
  const available = boardHeight - rowGap * (counts.length - 1);
  for (let height = Math.floor(available / counts.length - boxChrome); height > 0; height--) {
    const perLine = Math.max(1, Math.floor((boxWidth + tileGap) / (height * TILE_ASPECT + tileGap)));
    let used = 0;
    for (const count of counts) {
      const lines = Math.max(1, Math.ceil(count / perLine));
      used += lines * height + (lines - 1) * tileGap + boxChrome;
    }
    if (used <= available) {
      return height;
    }
  }
  return 0;
}
