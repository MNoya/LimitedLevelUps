import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SetGlyph } from "../Brand";
import { CUBE_VARIANTS, cubeBoardCode } from "../../data/cubeVariants";
import type { PlayerDraftEvent } from "../../types/leaderboard";
import type { WrappedContext } from "./context";
import { Tappable, type DetailRequest } from "./detail";
import { Percent } from "./panels";
import { CONTENT_START_MS, SetLogo, SideStage, Stage, delay, spreadLabels, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";
import { SET_TONES } from "./timeline";

export function SetsPlayedSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const shares = useMemo(() => splitSharesOf(context), [context]);
  const tiles = setTilesOf(context);
  const box = wide ? WIDE_BOX : TALL_BOX;
  const rects = squarify(flooredValues(tiles), { x: 0, y: 0, w: box.w, h: box.h });
  const stepMs = Math.min(70, 900 / Math.max(1, tiles.length));
  const splitMs = CONTENT_START_MS + tiles.length * stepMs + 200;
  const title = (
    <HeroTitle
      value={context.stats.sets.length}
      label={context.stats.sets.length === 1 ? "Set played" : "Sets played"}
    />
  );
  const buckets = <SplitBar shares={shares} delayMs={splitMs} />;
  const mosaic = (
    <div className="relative w-full" style={{ aspectRatio: `${box.w} / ${box.h}` }}>
      {tiles.map((tile, i) => {
        const rect = rects[i];
        const side = Math.min(rect.w, rect.h);
        const tileMs = CONTENT_START_MS + i * stepMs;
        return (
          <Tappable
            key={tile.key}
            detail={tileDetail(context, tile)}
            className="absolute"
            style={{
              left: `${(rect.x / box.w) * 100}%`,
              top: `${(rect.y / box.h) * 100}%`,
              width: `calc(${(rect.w / box.w) * 100}% - ${TILE_GAP}px)`,
              height: `calc(${(rect.h / box.h) * 100}% - ${TILE_GAP}px)`,
              ...delay(tileMs),
            }}
          >
            <div
              className="w-pop relative w-full h-full flex flex-col items-center justify-center gap-1 overflow-hidden border"
              style={{ ...tileFill(tile), ...delay(tileMs) }}
            >
              <TileContent tile={tile} side={side} />
            </div>
          </Tappable>
        );
      })}
    </div>
  );
  if (wide) {
    return (
      <SideStage
        title={
          <>
            {title}
            <div className="w-full mt-12">{buckets}</div>
          </>
        }
      >
        {mosaic}
      </SideStage>
    );
  }
  return (
    <Stage roomy title={title}>
      <div className="w-full flex flex-col gap-6">
        {mosaic}
        {buckets}
      </div>
    </Stage>
  );
}

const TALL_BOX = { w: 360, h: 390 };
const WIDE_BOX = { w: 640, h: 380 };
const TILE_GAP = 2;
const MIN_TILE_SHARE = 0.01;
const CUBE_WORD_MAX_PX = 30;
const PODIUM_TONES = ["#e8752a", "#d9b45f", "#b8c0cc"];

const CUBE_WORDS: Record<string, string> = {
  [cubeBoardCode("POWERED")]: "Powered",
  [cubeBoardCode("PLANAR")]: "Planar",
  [cubeBoardCode("ARENA")]: "Arena",
  PEASANT: "Peasant",
};

interface SetTile {
  key: string;
  events: number;
  codes: string[];
  name?: string;
  tone?: string;
  match?: (event: PlayerDraftEvent) => boolean;
}

function TileContent({ tile, side }: { tile: SetTile; side: number }) {
  const showLogo = SET_TONES[tile.key] && side >= 56;
  const word = CUBE_WORDS[tile.key];
  const showWord = word && side >= 56;
  return (
    <>
      {showLogo ? (
        <SetLogo code={tile.key} className="max-h-[64%] w-[88%]" />
      ) : (
        <SetGlyph
          code={tile.key}
          size={Math.max(8, Math.min(64, side * (showWord ? 0.46 : 0.62)))}
          className="text-[var(--w-num)]"
        />
      )}
      {showWord && (
        <span
          className="font-display uppercase tracking-[0.08em] leading-none text-[var(--w-num)]"
          style={{ fontSize: Math.max(12, Math.min(CUBE_WORD_MAX_PX, side * 0.2)) }}
        >
          {word}
        </span>
      )}
      {side >= (showWord ? 96 : 64) && (
        <span className="absolute right-1.5 bottom-1 font-display text-[18px] leading-none text-white/85">
          {tile.events}
        </span>
      )}
    </>
  );
}

function setTilesOf(context: WrappedContext): SetTile[] {
  const tiles = new Map<string, SetTile>();
  for (const event of context.events) {
    const variant = event.setCode === "CUBE" ? CUBE_VARIANTS.find((v) => v.expansion === event.expansion) : undefined;
    const key = variant ? cubeBoardCode(variant.slug) : event.setCode;
    let tile = tiles.get(key);
    if (!tile) {
      tile = variant
        ? {
            key,
            events: 0,
            codes: [event.setCode],
            name: variant.name,
            match: (candidate) => candidate.setCode === "CUBE" && candidate.expansion === variant.expansion,
          }
        : { key, events: 0, codes: [event.setCode] };
      tiles.set(key, tile);
    }
    tile.events += 1;
  }
  const sorted = [...tiles.values()].sort((a, b) => b.events - a.events);
  let podium = 0;
  for (const tile of sorted) {
    if (podium < PODIUM_TONES.length && !SET_TONES[tile.key]) {
      tile.tone = PODIUM_TONES[podium];
      podium += 1;
    }
  }
  return sorted;
}

function flooredValues(tiles: SetTile[]): number[] {
  let total = 0;
  for (const tile of tiles) {
    total += tile.events;
  }
  return tiles.map((tile) => Math.max(tile.events, total * MIN_TILE_SHARE));
}

function tileFill(tile: SetTile): CSSProperties {
  const tone = tile.tone ?? SET_TONES[tile.key];
  return {
    borderColor: tone ? `${tone}88` : "rgba(230,236,245,0.22)",
    backgroundClip: "padding-box",
    backgroundImage: tone
      ? `linear-gradient(135deg, ${tone}99 0%, ${tone}1a 100%)`
      : "linear-gradient(135deg, rgba(230,236,245,0.3) 0%, rgba(230,236,245,0.04) 100%)",
  };
}

function tileDetail(context: WrappedContext, tile: SetTile): DetailRequest {
  const name = tile.name ?? context.allSets.find((set) => set.code === tile.key)?.name ?? tile.key;
  return {
    title: name.toUpperCase(),
    filter: tile.match ?? ((event) => tile.codes.includes(event.setCode)),
    hide: ["sets"],
  };
}

const CUBE_CODES = new Set(["CUBE", "PEASANT"]);

const SPLIT_BUCKETS = [
  { key: "new", label: "New sets", tone: "#7cc47a", fill: "linear-gradient(90deg, #2f8a4f 0%, #5fae62 100%)" },
  { key: "flashback", label: "Flashback", tone: "#c9a0e6", fill: "linear-gradient(90deg, #8361bd 0%, #ad86d6 100%)" },
  { key: "cube", label: "Cube", tone: "#f0904e", fill: "linear-gradient(90deg, #c0541f 0%, #e07c3c 100%)" },
] as const;

type SplitKey = (typeof SPLIT_BUCKETS)[number]["key"];

interface SplitShare {
  key: SplitKey;
  label: string;
  tone: string;
  fill: string;
  events: number;
  percent: number;
  detail: DetailRequest;
}

function SplitBar({ shares, delayMs }: { shares: SplitShare[]; delayMs: number }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [lefts, setLefts] = useState<number[] | null>(null);
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) {
      return;
    }
    const place = () => {
      const widths = labelRefs.current.map((label) => label?.offsetWidth ?? 0);
      setLefts(spreadLabels(segmentCenters(shares), widths, row.offsetWidth, 12));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(row);
    return () => observer.disconnect();
  }, [shares]);
  return (
    <div className="w-full flex flex-col gap-3">
      <div className="flex h-3 w-full gap-[3px]">
        {shares.map((share, i) => (
          <span
            key={share.key}
            className="w-grow-x h-full min-w-[6px]"
            style={{ flexGrow: share.events, backgroundImage: share.fill, ...delay(delayMs + i * 120) }}
          />
        ))}
      </div>
      <div ref={rowRef} className="relative w-full h-[52px]">
        {shares.map((share, i) => (
          <span
            key={share.key}
            ref={(label) => {
              labelRefs.current[i] = label;
            }}
            className="absolute top-0"
            style={{ left: lefts ? lefts[i] : 0, visibility: lefts ? "visible" : "hidden" }}
          >
            <Tappable
              detail={share.detail}
              className="w-rise flex flex-col items-center gap-1.5"
              style={delay(delayMs + 200 + i * 80)}
            >
              <span className="font-display text-[30px] leading-none" style={{ color: share.tone }}>
                <Percent value={share.percent} />
              </span>
              <span
                className="font-display uppercase tracking-[0.1em] text-[15px] leading-none whitespace-nowrap"
                style={{ color: share.tone }}
              >
                {share.label}
              </span>
            </Tappable>
          </span>
        ))}
      </div>
    </div>
  );
}

function segmentCenters(shares: SplitShare[]): number[] {
  let total = 0;
  for (const share of shares) {
    total += share.events;
  }
  const centers: number[] = [];
  let before = 0;
  for (const share of shares) {
    centers.push((before + share.events / 2) / Math.max(1, total));
    before += share.events;
  }
  return centers;
}

export function splitSharesOf(context: WrappedContext): SplitShare[] {
  const season = new Set(context.seasonSets.map((set) => set.code));
  const bucketOf = (event: PlayerDraftEvent): SplitKey =>
    CUBE_CODES.has(event.setCode) ? "cube" : season.has(event.setCode) ? "new" : "flashback";
  const counts: Record<SplitKey, number> = { new: 0, flashback: 0, cube: 0 };
  for (const event of context.events) {
    counts[bucketOf(event)] += 1;
  }
  const total = Math.max(1, context.events.length);
  const shares: SplitShare[] = [];
  for (const bucket of SPLIT_BUCKETS) {
    if (counts[bucket.key] > 0) {
      shares.push({
        ...bucket,
        events: counts[bucket.key],
        percent: Math.max(1, Math.round((counts[bucket.key] / total) * 100)),
        detail: { title: bucket.label.toUpperCase(), filter: (event) => bucketOf(event) === bucket.key },
      });
    }
  }
  return shares.sort((a, b) => b.events - a.events);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function squarify(values: number[], box: Rect): Rect[] {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  const scale = (box.w * box.h) / Math.max(1, total);
  const areas = values.map((value) => value * scale);
  const rects: Rect[] = [];
  let rest = { ...box };
  let i = 0;
  while (i < areas.length) {
    const short = Math.min(rest.w, rest.h);
    const row = [areas[i]];
    let j = i + 1;
    while (j < areas.length && worstRatio([...row, areas[j]], short) <= worstRatio(row, short)) {
      row.push(areas[j]);
      j += 1;
    }
    let rowArea = 0;
    for (const area of row) {
      rowArea += area;
    }
    const thick = rowArea / short;
    let offset = 0;
    for (const area of row) {
      const length = area / thick;
      if (rest.w >= rest.h) {
        rects.push({ x: rest.x, y: rest.y + offset, w: thick, h: length });
      } else {
        rects.push({ x: rest.x + offset, y: rest.y, w: length, h: thick });
      }
      offset += length;
    }
    if (rest.w >= rest.h) {
      rest = { x: rest.x + thick, y: rest.y, w: rest.w - thick, h: rest.h };
    } else {
      rest = { x: rest.x, y: rest.y + thick, w: rest.w, h: rest.h - thick };
    }
    i = j;
  }
  return rects;
}

function worstRatio(row: number[], short: number): number {
  let sum = 0;
  let largest = 0;
  let smallest = Infinity;
  for (const area of row) {
    sum += area;
    largest = Math.max(largest, area);
    smallest = Math.min(smallest, area);
  }
  const side = short * short;
  return Math.max((side * largest) / (sum * sum), (sum * sum) / (side * smallest));
}
