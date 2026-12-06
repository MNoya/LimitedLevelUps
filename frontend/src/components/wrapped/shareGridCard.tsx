import type { ReactNode } from "react";
import { ALogo, SetGlyph, rarityFill } from "../Brand";
import { ArenaRankIcon, parseArenaRank } from "../ArenaRankIcon";
import { GiRoundTable } from "../Icons";
import { Pips } from "../ManaPips";
import { colorsDisplayName } from "../../data/filters";
import { guildLogoTransform, guildSvgUrl } from "../../data/guild-art";
import { bestFinish, favoriteSetOf, setName, type WrappedContext } from "./context";
import { TopDirectBoxes, directBoxCount, directSetCount } from "./directSlide";
import { MageTrophy, PixelCrown, SetLogo, ordinalSuffix, setLogoSrc } from "./parts";
import { pairLinesOf } from "./revisedSlides";
import { splitSharesOf } from "./setsSlide";
import { CHAMFER, CardCanvas, CardFooter, CardHeader, cardTonesOf } from "./shareCanvas";

const GRID_SIZE = 9;
const MIN_STREAK = 3;
const REPEAT_PEAK_MONTHS = 2;
const TOP_FINISH_RANK = 100;
const TOP_STANDING = 25;
const WHITE = "#ffffff";
const ROOMY_SCALE = 1.5;
const STACK_OVERLAP = 26;
const WIDE_STACK_OVERLAP = 38;
const STRIP_PX = 3;
const STRIP_PATH = `polygon(0 6px, 6px 0, 100% 0, 100% ${STRIP_PX}px, ${6 + STRIP_PX * (Math.SQRT2 - 1)}px ${STRIP_PX}px, 0 ${6 + STRIP_PX * Math.SQRT2}px)`;

const STRIPS = {
  gold: "#d9b45f",
  sky: "#9cc8ec",
  green: "#5fae62",
  lavender: "#ad86d6",
  orange: "#e07c3c",
  red: "#e0614f",
  teal: "#57b7ad",
  pink: "#e599c2",
  silver: "#b8c0cc",
};

const GOLD_TEXT = "linear-gradient(180deg, #fff4c9 0%, #f0cf74 45%, #b98a2c 100%)";

const PODIUM_FILLS: Record<number, string> = {
  1: rarityFill("mythic"),
  2: rarityFill("rare"),
  3: rarityFill("uncommon"),
};

type TileLayout = "stack" | "side" | "sideRight";

interface GridTileSpec {
  key: string;
  layout: TileLayout;
  art: ((scale: number) => ReactNode) | null;
  value: ReactNode;
  valueColor?: string;
  valueFill?: string;
  wordValue?: boolean;
  overlap?: number;
  label: ReactNode;
}

type TileBuilder = (context: WrappedContext) => GridTileSpec | null;

export function GridCard({ context }: { context: WrappedContext }) {
  const tones = cardTonesOf(context);
  const tiles = gridTilesOf(context);
  const columns = tiles.length === 4 ? 2 : 3;
  const scale = columns === 2 ? ROOMY_SCALE : 1;
  const strips = stripsFor(tiles);
  return (
    <CardCanvas context={context} tones={tones}>
      <div className="relative flex-1 min-h-0 flex flex-col px-[18px] pt-[20px] pb-[14px] gap-3">
        <CardHeader context={context} tones={tones} />
        <div
          className="flex-1 min-h-0 grid gap-[6px]"
          style={{
            gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${Math.ceil(tiles.length / columns)}, minmax(0, 1fr))`,
          }}
        >
          {tiles.map((tile, i) => (
            <GridTile key={tile.key} tile={tile} strip={strips[i]} scale={scale} />
          ))}
        </div>
        <CardFooter />
      </div>
    </CardCanvas>
  );
}

function gridTilesOf(context: WrappedContext): GridTileSpec[] {
  const tiles: GridTileSpec[] = [];
  for (const build of TILE_ORDER) {
    const tile = build(context);
    if (tile && tiles.length < GRID_SIZE) {
      tiles.push(tile);
    }
  }
  if (tiles.length < GRID_SIZE && tiles.length !== 4) {
    const split = splitTile(context);
    if (split) {
      tiles.push(split);
    }
  }
  if (tiles.length % 3 !== 0 && tiles.length !== 4) {
    const streak = streakTile(context);
    if (streak) {
      tiles.push(streak);
    }
  }
  return tiles;
}

function stripsFor(tiles: GridTileSpec[]): string[] {
  const used = new Set<string>();
  const palette = Object.values(STRIPS);
  return tiles.map((tile) => {
    let strip = PREFERRED_STRIPS[tile.key];
    if (!strip || used.has(strip)) {
      strip = palette.find((color) => !used.has(color)) ?? palette[0];
    }
    used.add(strip);
    return strip;
  });
}

const PREFERRED_STRIPS: Record<string, string> = {
  champion: STRIPS.gold,
  qualified: STRIPS.sky,
  standing: STRIPS.green,
  finish: STRIPS.orange,
  qualis: STRIPS.red,
  direct: STRIPS.orange,
  trophies: STRIPS.gold,
  events: STRIPS.teal,
  pods: STRIPS.green,
  rank: STRIPS.lavender,
  perfect: STRIPS.pink,
  colors: STRIPS.lavender,
  set: STRIPS.silver,
  split: STRIPS.teal,
  streak: STRIPS.gold,
};

const championTile: TileBuilder = (context) => {
  const won = (context.pod?.championships ?? []).filter((run) => run.result === "champion");
  if (won.length === 0) {
    return null;
  }
  return {
    key: "champion",
    layout: "stack",
    art: (scale) => <ChampionArt codes={won.map((run) => run.setCode)} scale={scale} />,
    value: null,
    label: won.length > 1 ? <TimesBefore count={won.length}>Champion</TimesBefore> : `${won[0].label} Champion`,
  };
};

const qualifiedTile: TileBuilder = (context) => {
  if (context.stats.road.invites === 0) {
    return null;
  }
  return {
    key: "qualified",
    layout: "stack",
    art: (scale) => (
      <img src="/premier-badges/championship.webp" alt="" style={{ height: 48 * scale, width: "auto" }} />
    ),
    value: "Qualified",
    valueColor: STRIPS.gold,
    label: "Arena Champs",
  };
};

const standingTile: TileBuilder = (context) => {
  const { standing } = context;
  if (!standing) {
    return null;
  }
  const tops = [
    { top: standing.trophiesTop, label: "Trophies" },
    { top: standing.draftsTop, label: "Events" },
    { top: standing.winRateTop, label: "Winrate" },
    { top: standing.trophyRateTop, label: "Trophy rate" },
  ];
  let best: { top: number; label: string } | null = null;
  for (const entry of tops) {
    if (entry.top !== null && (!best || entry.top < best.top)) {
      best = { top: entry.top, label: entry.label };
    }
  }
  if (!best || best.top > TOP_STANDING) {
    return null;
  }
  return {
    key: "standing",
    layout: "stack",
    art: (scale) => <ALogo size={34 * scale} />,
    value: (
      <>
        Top {best.top}
        <span className="text-[0.75em]">%</span>
      </>
    ),
    label: best.label,
  };
};

const finishTile: TileBuilder = (context) => {
  const best = bestFinish(context.finishes);
  if (!best || best.rank > TOP_FINISH_RANK) {
    return null;
  }
  return {
    key: "finish",
    layout: "stack",
    art: (scale) => <SetGlyph code={best.code} size={28 * scale} className="text-white" />,
    value: (
      <>
        {best.rank}
        <span className="text-[0.75em]">{ordinalSuffix(best.rank).toUpperCase()}</span>
      </>
    ),
    valueFill: PODIUM_FILLS[best.rank],
    label: "Best finish",
  };
};

const qualisTile: TileBuilder = (context) => {
  const dollars = context.stats.road.prizeDollars;
  if (dollars === 0) {
    return null;
  }
  return {
    key: "qualis",
    layout: "stack",
    art: (scale) => <Banknote dollars={dollars} scale={scale} />,
    value: null,
    label: "Won in Qualis",
  };
};

const directTile: TileBuilder = (context) => {
  const boxes = directBoxCount(context);
  if (boxes === 0) {
    return null;
  }
  return {
    key: "direct",
    layout: "side",
    art: (scale) => <TopDirectBoxes context={context} width={40 * scale} />,
    value: boxes,
    overlap: directSetCount(context) > 1 ? (boxes >= 100 ? WIDE_STACK_OVERLAP : STACK_OVERLAP) : undefined,
    label: boxes === 1 ? "Box" : "Boxes",
  };
};

const trophiesTile: TileBuilder = (context) => {
  const { trophies } = context.stats;
  if (trophies === 0) {
    return null;
  }
  return {
    key: "trophies",
    layout: "side",
    art: (scale) => <MageTrophy scale={pixelScale(scale)} animate={false} />,
    value: trophies,
    valueFill: GOLD_TEXT,
    label: trophies === 1 ? "Trophy" : "Trophies",
  };
};

const eventsTile: TileBuilder = (context) => {
  const { events } = context.stats;
  return { key: "events", layout: "stack", art: null, value: events, label: events === 1 ? "Event" : "Events" };
};

const podsTile: TileBuilder = (context) => {
  const pods = context.pod?.pods ?? 0;
  if (pods === 0) {
    return null;
  }
  return {
    key: "pods",
    layout: "sideRight",
    art: (scale) => <GiRoundTable size={36 * scale} className="text-white" />,
    value: pods,
    label: pods === 1 ? "Pod Draft" : "Pod Drafts",
  };
};

const rankTile: TileBuilder = (context) => {
  const peak = context.stats.peakRank;
  if (!peak) {
    return null;
  }
  let peakMonths = 0;
  for (const point of context.stats.monthPeaks) {
    if (point && point.step === peak.step) {
      peakMonths += 1;
    }
  }
  return {
    key: "rank",
    layout: "stack",
    art: (scale) => <ArenaRankIcon endRank={peak.rank} size={40 * scale} />,
    value: (parseArenaRank(peak.rank)?.label ?? peak.rank).toUpperCase(),
    label: peakMonths >= REPEAT_PEAK_MONTHS ? `${peakMonths} times` : "Peak rank",
  };
};

const perfectTile: TileBuilder = (context) => {
  const runs = context.stats.perfectRuns;
  if (runs === 0) {
    return null;
  }
  return {
    key: "perfect",
    layout: "stack",
    art: null,
    value: "7-0",
    label: runs === 1 ? "Undefeated" : <TimesAfter count={runs}>Undefeated</TimesAfter>,
  };
};

const colorsTile: TileBuilder = (context) => {
  const pair = pairLinesOf(context)[0];
  if (!pair) {
    return null;
  }
  return {
    key: "colors",
    layout: "stack",
    art: (scale) => <GuildMark pair={pair.pair} size={40 * scale} />,
    value: colorsDisplayName(pair.pair).toUpperCase(),
    wordValue: true,
    label: "Most played",
  };
};

const setTile: TileBuilder = (context) => {
  const favorite = favoriteSetOf(context);
  if (!favorite) {
    return null;
  }
  return {
    key: "set",
    layout: "stack",
    art: (scale) => <FavoriteSetArt context={context} code={favorite.key} scale={scale} />,
    value: null,
    label: "Most played",
  };
};

const TILE_ORDER: TileBuilder[] = [
  championTile,
  qualifiedTile,
  standingTile,
  finishTile,
  qualisTile,
  directTile,
  trophiesTile,
  colorsTile,
  podsTile,
  rankTile,
  perfectTile,
  setTile,
  eventsTile,
];

function splitTile(context: WrappedContext): GridTileSpec | null {
  if (splitSharesOf(context).length < 2) {
    return null;
  }
  return {
    key: "split",
    layout: "stack",
    art: () => <SplitArt context={context} />,
    value: null,
    label: "Sets played",
  };
}

function streakTile(context: WrappedContext): GridTileSpec | null {
  const streak = context.stats.trophyStreak;
  if (streak < MIN_STREAK) {
    return null;
  }
  return {
    key: "streak",
    layout: "side",
    art: (scale) => <MageTrophy scale={pixelScale(scale)} animate={false} />,
    value: streak,
    valueFill: GOLD_TEXT,
    label: "In a row",
  };
}

function GridTile({ tile, strip, scale }: { tile: GridTileSpec; strip: string; scale: number }) {
  const value = tile.value !== null && (
    <span
      className={`relative font-display uppercase leading-[0.9] whitespace-nowrap pt-[3px] ${tile.valueFill ? "bg-clip-text text-transparent" : ""}`}
      style={{
        color: tile.valueFill ? undefined : (tile.valueColor ?? WHITE),
        backgroundImage: tile.valueFill,
        fontSize: valueSize(tile) * scale,
      }}
    >
      {tile.value}
    </span>
  );
  return (
    <div
      className="relative min-h-0 min-w-0 flex flex-col items-center px-1 bg-white/[0.07] overflow-hidden text-center"
      style={{ clipPath: CHAMFER }}
    >
      <span className="absolute inset-0" style={{ background: strip, clipPath: STRIP_PATH }} />
      <div className="relative flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1 pt-[6px]">
        {tile.layout === "stack" && tile.art && (
          <span className="flex items-center justify-center">{tile.art(scale)}</span>
        )}
        {tile.layout === "stack" && value}
        {tile.layout === "side" && (
          <span className="flex items-end" style={{ gap: tile.overlap ? -tile.overlap * scale : 7 }}>
            <span className="mb-[3px]">{tile.art?.(scale)}</span>
            <span className={tile.overlap ? "relative [text-shadow:0_2px_6px_rgba(0,0,0,0.85)]" : "relative"}>
              {value}
            </span>
          </span>
        )}
        {tile.layout === "sideRight" && (
          <span className="flex items-end gap-[6px]">
            {value}
            <span className="mb-[2px]">{tile.art?.(scale)}</span>
          </span>
        )}
      </div>
      <span className="relative h-[14px] mb-[9px] max-w-full whitespace-nowrap font-display uppercase text-[14px] leading-none tracking-[0.06em] text-white">
        {tile.label}
      </span>
    </div>
  );
}

function valueSize(tile: GridTileSpec): number {
  const digits = String(tile.value).length;
  if (tile.layout !== "stack") {
    return digits >= 4 ? 30 : digits === 3 ? 36 : 42;
  }
  if (!tile.art) {
    return digits >= 5 ? 40 : 46;
  }
  return tile.wordValue || typeof tile.value === "string" ? 22 : 28;
}

function pixelScale(scale: number): number {
  return Math.round(2 * scale);
}

function TimesBefore({ count, children }: { count: number; children: ReactNode }) {
  return (
    <>
      {count}
      <span className="text-[0.75em]">X</span> {children}
    </>
  );
}

function TimesAfter({ count, children }: { count: number; children: ReactNode }) {
  return (
    <>
      {children} {count}
      <span className="text-[0.75em]">X</span>
    </>
  );
}

function ChampionArt({ codes, scale }: { codes: string[]; scale: number }) {
  const single = codes.length === 1;
  return (
    <span className="flex items-end justify-center gap-1.5">
      {codes.map((code) => (
        <span key={code} className="flex flex-col items-center gap-1">
          <PixelCrown scale={pixelScale(scale)} />
          <SetLogo
            code={code}
            glyphSize={(single ? 40 : 26) * scale}
            style={single ? { height: 48 * scale, width: 98 * scale } : { height: 32 * scale, width: 48 * scale }}
          />
        </span>
      ))}
    </span>
  );
}

function Banknote({ dollars, scale }: { dollars: number; scale: number }) {
  return (
    <span
      className="relative flex items-center justify-center"
      style={{ width: 88 * scale, height: 46 * scale, transform: `translateY(${5 * scale}px) rotate(-6deg)` }}
    >
      <span
        className="absolute inset-0 rounded-[3px]"
        style={{
          background: "linear-gradient(135deg, #8fd49a 0%, #5fae62 45%, #3f8f4f 100%)",
          boxShadow: "0 3px 0 rgba(0,0,0,0.35)",
        }}
      />
      <span className="absolute inset-[4px] rounded-[2px] border border-[#2a5f35]/70" />
      <span
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[50%] bg-[#d6f0d6]/35 border border-[#2a5f35]/50"
        style={{ width: 40 * scale, height: 30 * scale }}
      />
      {BILL_CORNERS.map((corner) => (
        <span
          key={corner}
          className={`absolute ${corner} font-display leading-none text-[#1f4a29]`}
          style={{ fontSize: 9 * scale }}
        >
          $
        </span>
      ))}
      <span
        className="relative font-display leading-none text-white -mt-[3px] [text-shadow:0_2px_0_rgba(20,60,30,0.6)]"
        style={{ fontSize: 28 * scale }}
      >
        {dollars / 1000}
        <span className="text-[0.75em]">K</span>
      </span>
    </span>
  );
}

const BILL_CORNERS = [
  "left-[7px] top-[6px]",
  "right-[7px] top-[6px]",
  "left-[7px] bottom-[5px]",
  "right-[7px] bottom-[5px]",
];

function GuildMark({ pair, size }: { pair: string; size: number }) {
  const art = guildSvgUrl(pair);
  if (!art) {
    return <Pips colors={pair} size={Math.round(size / 2)} />;
  }
  return (
    <img
      src={art}
      alt=""
      style={{ width: size, height: size, transform: guildLogoTransform(pair) }}
      className="object-contain"
    />
  );
}

function FavoriteSetArt({ context, code, scale }: { context: WrappedContext; code: string; scale: number }) {
  if (setLogoSrc(code)) {
    return <SetLogo code={code} style={{ height: 58 * scale, width: 98 * scale }} />;
  }
  return (
    <span className="flex flex-col items-center gap-1.5">
      <SetGlyph code={code} size={36 * scale} className="text-white" />
      <span className="font-display uppercase text-[15px] leading-[1.05] tracking-[0.04em] text-white line-clamp-2">
        {setName(context, code)}
      </span>
    </span>
  );
}

function SplitArt({ context }: { context: WrappedContext }) {
  const shares = splitSharesOf(context);
  return (
    <span className="w-[92px] flex flex-col gap-[4px] -mt-[6px]">
      {shares.map((share) => (
        <span key={share.key} className="flex flex-col gap-[2px]">
          <span className="flex items-baseline gap-[6px] font-display uppercase leading-none">
            <span className="w-[30px] text-right text-[15px]" style={{ color: share.tone }}>
              {share.percent}
              <span className="text-[0.75em]">%</span>
            </span>
            <span className="text-[13px] tracking-[0.04em] text-white">{share.label}</span>
          </span>
          <span className="h-[3px] w-full bg-white/10">
            <span className="block h-full" style={{ width: `${share.percent}%`, backgroundImage: share.fill }} />
          </span>
        </span>
      ))}
    </span>
  );
}
