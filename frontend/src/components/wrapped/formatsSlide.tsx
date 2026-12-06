import { useState, type CSSProperties } from "react";
import type { Tally } from "../../data/wrapped";
import type { WrappedContext } from "./context";
import { Tappable, inFormat, type DetailRequest } from "./detail";
import { CONTENT_START_MS, SideStage, Stage, delay, spreadLabels, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";

export function MostPlayedSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const buckets = context.stats.buckets;
  const box = wide ? WIDE_BOX : TALL_BOX;
  const top = buckets[0];
  const title = (
    <HeroTitle
      eyebrow="Most played"
      value={<span className="uppercase">{top.key}</span>}
      label={`${top.events} events`}
      color={FORMAT_TONES[0]}
    />
  );
  const grid = <EventGrid buckets={buckets} box={box} scale={wide ? 1.25 : 1} />;
  if (wide) {
    return <SideStage title={title}>{grid}</SideStage>;
  }
  return (
    <Stage roomy title={title}>
      {grid}
    </Stage>
  );
}

const TALL_BOX = { w: 360, h: 330 };
const WIDE_BOX = { w: 640, h: 380 };
const FORMAT_TONES = ["#5fae62", "#ad86d6", "#e07c3c", "#d9b45f", "#5fb0ee", "#e08fb0", "#7fd3c4", "#b8c0cc"];
const MAX_CELL = 40;
const FILL_MS = 1400;
const MAX_ROW_STEP_MS = 110;
const LABEL_AFTER_ROW_MS = 200;
const LABEL_FADE_MS = 350;
const MAX_LABEL_PX = 34;
const MIN_LABEL_PX = 13;
const CALLOUT_PX = 14;
const CALLOUT_ROW_H = 26;
const GLYPH_WIDTH = 0.52;

interface Grid {
  cell: number;
  pitch: number;
  columns: number;
  rows: number;
  x: number;
  height: number;
}

interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Segment {
  bucket: number;
  row: number;
  from: number;
  to: number;
}

function EventGrid({ buckets, box, scale }: { buckets: Tally[]; box: { w: number; h: number }; scale: number }) {
  const total = totalEvents(buckets);
  const grid = gridFor(total, box);
  const starts = bucketStarts(buckets);
  const segments = segmentsOf(buckets, starts, grid);
  const [hovered, setHovered] = useState<number | null>(null);
  const spots = clearSpots(buckets, starts, grid, scale);
  const callouts = buckets.map((_, i) => i).filter((i) => spots[i] === null);
  const calloutLefts = spreadLabels(
    callouts.map((i) => runCenter(starts[i], buckets[i].events, grid) / box.w),
    callouts.map((i) => textWidth(buckets[i].key, CALLOUT_PX * scale)),
    box.w,
    10,
  );
  const height = grid.height + (callouts.length > 0 ? CALLOUT_ROW_H * scale : 0);
  const rowStepMs = Math.min(MAX_ROW_STEP_MS, FILL_MS / grid.rows);
  const rowMs = (row: number) => CONTENT_START_MS + row * rowStepMs;
  const labelStyle = (i: number) => ({
    ...delay(rowMs(lastRowOf(starts[i], buckets[i].events, grid)) + LABEL_AFTER_ROW_MS),
    animationDuration: `${LABEL_FADE_MS}ms`,
  });
  const percentX = (x: number) => `${(x / box.w) * 100}%`;
  const percentY = (y: number) => `${(y / height) * 100}%`;
  return (
    <div className="relative w-full" style={{ aspectRatio: `${box.w} / ${height}` }}>
      <svg viewBox={`0 0 ${box.w} ${height}`} className="absolute inset-0 w-full h-full">
        <defs>
          {buckets.map((bucket, i) => (
            <pattern
              key={bucket.key}
              id={`w-format-cells-${i}`}
              x={grid.x}
              y={0}
              width={grid.pitch}
              height={grid.pitch}
              patternUnits="userSpaceOnUse"
            >
              <rect width={grid.cell} height={grid.cell} fill={toneOf(i)} fillOpacity={0.85} />
            </pattern>
          ))}
        </defs>
        {Array.from({ length: grid.rows }, (_, row) => (
          <g
            key={row}
            className="w-cell"
            style={{ transformBox: "fill-box", transformOrigin: "left center", ...delay(rowMs(row)) }}
          >
            {segments
              .filter((segment) => segment.row === row)
              .map((segment) => (
                <rect
                  key={segment.bucket}
                  x={grid.x + segment.from * grid.pitch}
                  y={row * grid.pitch}
                  width={(segment.to - segment.from) * grid.pitch - (grid.pitch - grid.cell)}
                  height={grid.cell}
                  fill={`url(#w-format-cells-${segment.bucket})`}
                  className="transition-[opacity,filter] duration-150"
                  style={hoverStyle(hovered, segment.bucket)}
                />
              ))}
          </g>
        ))}
      </svg>
      {segments.map((segment) => (
        <Tappable
          key={`tap-${segment.bucket}-${segment.row}`}
          detail={formatDetail(buckets[segment.bucket])}
          className="absolute"
          style={{
            left: percentX(grid.x + segment.from * grid.pitch),
            width: percentX((segment.to - segment.from) * grid.pitch),
            top: percentY(segment.row * grid.pitch),
            height: percentY(grid.pitch),
          }}
        >
          <span
            className="block w-full h-full"
            onMouseEnter={() => setHovered(segment.bucket)}
            onMouseLeave={() => setHovered(null)}
          />
        </Tappable>
      ))}
      {buckets.map((bucket, i) => {
        const spot = spots[i];
        if (!spot) {
          return null;
        }
        return (
          <span
            key={`label-${bucket.key}`}
            className="w-fade absolute flex items-center justify-center pointer-events-none font-display uppercase tracking-[0.08em] leading-none text-white whitespace-nowrap [text-shadow:0_1px_8px_rgba(0,0,0,0.9),0_0_2px_rgba(0,0,0,0.95)]"
            style={{
              left: percentX(spot.x),
              width: percentX(spot.w),
              top: percentY(spot.y),
              height: percentY(spot.h),
              fontSize: spotFont(bucket.key, spot, scale),
              ...labelStyle(i),
            }}
          >
            {bucket.key}
          </span>
        );
      })}
      {callouts.map((bucketIndex, i) => (
        <Tappable
          key={`callout-${buckets[bucketIndex].key}`}
          detail={formatDetail(buckets[bucketIndex])}
          className="absolute flex items-center font-display uppercase tracking-[0.08em] leading-none whitespace-nowrap"
          style={{
            left: percentX(calloutLefts[i]),
            top: percentY(grid.height),
            height: percentY(CALLOUT_ROW_H * scale),
            fontSize: CALLOUT_PX * scale,
            color: toneOf(bucketIndex),
          }}
        >
          <span className="w-fade" style={labelStyle(bucketIndex)}>
            {buckets[bucketIndex].key}
          </span>
        </Tappable>
      ))}
    </div>
  );
}

function hoverStyle(hovered: number | null, bucket: number): CSSProperties | undefined {
  if (hovered === null) {
    return undefined;
  }
  return hovered === bucket ? { filter: "brightness(1.45)" } : { opacity: 0.4 };
}

function gridFor(total: number, box: { w: number; h: number }): Grid {
  let cell = Math.min(MAX_CELL, Math.floor(Math.sqrt((box.w * box.h) / Math.max(1, total))));
  for (; cell > 2; cell--) {
    const grid = gridWithCell(total, box, cell);
    if (grid.height <= box.h) {
      return grid;
    }
  }
  return gridWithCell(total, box, 2);
}

function gridWithCell(total: number, box: { w: number; h: number }, cell: number): Grid {
  const gap = cell >= 14 ? 3 : cell >= 7 ? 2 : 1;
  const pitch = cell + gap;
  const columns = Math.max(1, Math.min(total, Math.floor((box.w + gap) / pitch)));
  const rows = Math.ceil(total / columns);
  const width = columns * pitch - gap;
  return { cell, pitch, columns, rows, x: (box.w - width) / 2, height: rows * pitch - gap };
}

function segmentsOf(buckets: Tally[], starts: number[], grid: Grid): Segment[] {
  const segments: Segment[] = [];
  buckets.forEach((bucket, i) => {
    const end = starts[i] + bucket.events;
    for (let index = starts[i]; index < end;) {
      const row = Math.floor(index / grid.columns);
      const rowEnd = Math.min(end, (row + 1) * grid.columns);
      segments.push({ bucket: i, row, from: index - row * grid.columns, to: rowEnd - row * grid.columns });
      index = rowEnd;
    }
  });
  return segments;
}

function clearSpots(buckets: Tally[], starts: number[], grid: Grid, scale: number): (Spot | null)[] {
  const taken: Spot[] = [];
  return buckets.map((bucket, i) => {
    const spot = labelSpot(bucket, starts[i], grid, scale);
    if (!spot) {
      return null;
    }
    const box = labelBox(bucket.key, spot, scale);
    if (taken.some((other) => overlaps(box, other))) {
      return null;
    }
    taken.push(box);
    return spot;
  });
}

function labelBox(text: string, spot: Spot, scale: number): Spot {
  const fontPx = spotFont(text, spot, scale);
  const w = textWidth(text, fontPx);
  return { x: spot.x + (spot.w - w) / 2, y: spot.y + spot.h / 2 - fontPx / 2, w, h: fontPx };
}

function overlaps(a: Spot, b: Spot): boolean {
  const margin = 4;
  return a.x < b.x + b.w + margin && b.x < a.x + a.w + margin && a.y < b.y + b.h + margin && b.y < a.y + a.h + margin;
}

function labelSpot(bucket: Tally, start: number, grid: Grid, scale: number): Spot | null {
  let best: Spot | null = null;
  let bestFont = 0;
  for (const spot of runSpots(start, bucket.events, grid)) {
    const font = spotFont(bucket.key, spot, scale);
    if (font > bestFont) {
      best = spot;
      bestFont = font;
    }
  }
  return bestFont >= MIN_LABEL_PX * scale ? best : null;
}

function runSpots(start: number, count: number, grid: Grid): Spot[] {
  const end = start + count - 1;
  const firstRow = Math.floor(start / grid.columns);
  const lastRow = Math.floor(end / grid.columns);
  const firstCol = start % grid.columns;
  const lastCol = end % grid.columns;
  const spot = (row: number, rows: number, from: number, to: number): Spot => ({
    x: grid.x + from * grid.pitch,
    y: row * grid.pitch,
    w: (to - from + 1) * grid.pitch - (grid.pitch - grid.cell),
    h: rows * grid.pitch - (grid.pitch - grid.cell),
  });
  if (firstRow === lastRow) {
    return [spot(firstRow, 1, firstCol, lastCol)];
  }
  if (lastRow - firstRow >= 2) {
    return [spot(firstRow, lastRow - firstRow + 1, 0, grid.columns - 1)];
  }
  const spots = [spot(firstRow, 1, firstCol, grid.columns - 1), spot(lastRow, 1, 0, lastCol)];
  if (firstCol <= lastCol) {
    spots.push(spot(firstRow, 2, firstCol, lastCol));
  }
  return spots;
}

function spotFont(text: string, spot: Spot, scale: number): number {
  const byWidth = (spot.w - 8) / (text.length * GLYPH_WIDTH);
  const byHeight = Math.max(spot.h * 0.6, 15 * scale);
  return Math.min(MAX_LABEL_PX * scale, byWidth, byHeight);
}

function lastRowOf(start: number, count: number, grid: Grid): number {
  return Math.floor((start + count - 1) / grid.columns);
}

function runCenter(start: number, count: number, grid: Grid): number {
  const end = start + count - 1;
  const lastRow = Math.floor(end / grid.columns);
  const from = Math.max(start, lastRow * grid.columns) % grid.columns;
  const to = end % grid.columns;
  return grid.x + ((from + to + 1) / 2) * grid.pitch;
}

function bucketStarts(buckets: Tally[]): number[] {
  const starts: number[] = [];
  let next = 0;
  for (const bucket of buckets) {
    starts.push(next);
    next += bucket.events;
  }
  return starts;
}

function totalEvents(buckets: Tally[]): number {
  let total = 0;
  for (const bucket of buckets) {
    total += bucket.events;
  }
  return total;
}

function textWidth(text: string, fontPx: number): number {
  return text.length * fontPx * GLYPH_WIDTH + 4;
}

function formatDetail(bucket: Tally): DetailRequest {
  return { title: bucket.key.toUpperCase(), filter: inFormat(bucket.key), hide: ["formats"] };
}

function toneOf(index: number): string {
  return FORMAT_TONES[index % FORMAT_TONES.length];
}
