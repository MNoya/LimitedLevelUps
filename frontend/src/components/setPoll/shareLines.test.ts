import { expect, it } from "vitest";
import { evenLines, fitLines, type CanvasShape } from "./shareLines";

it("keeps the portrait picture for a normal list", () => {
  const { width, height, tileHeight } = fitLines(tiersOf(5, 8, 7, 10, 8, 4, 2), square, CANVAS);

  expect([width, height]).toEqual([CANVAS.width, CANVAS.height]);
  expect(tileHeight).toBeGreaterThanOrEqual(40);
});

it("turns into a wide picture when a huge list would shrink the tiles", () => {
  const layout = fitLines(tiersOf(16, 18, 15, 27, 27, 34, 11), square, CANVAS);

  expect(layout.tileHeight).toBe(40);
  expect(layout.width / layout.height).toBeGreaterThan(1.2);
  expect(layout.lines.flat(2)).toHaveLength(148);
});

it("spreads a tier evenly over its lines", () => {
  const lines = evenLines(range(27), () => 40, 18 * 44 - 4, 4);

  expect(lines.map((line) => line.length)).toEqual([14, 13]);
});

const range = (count: number) => Array.from({ length: count }, (_, index) => index);

const tiersOf = (...counts: number[]) => counts.map(range);

const square = (_tile: number, height: number) => height;

const CANVAS: CanvasShape = {
  width: 540,
  height: 675,
  chromeX: 96,
  chromeY: 96,
  rowGap: 5,
  rowChrome: 8,
  tileGap: 4,
};
