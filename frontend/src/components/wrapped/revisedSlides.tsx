import { useState, type ReactNode } from "react";
import { Trophy } from "../Brand";
import { Pip, Pips } from "../ManaPips";
import { guildLogoTransform, guildSvgUrl } from "../../data/guild-art";
import { colorsDisplayName } from "../../data/filters";
import type { WrappedContext } from "./context";
import { Tappable, useDetail, withPair, type DetailRequest } from "./detail";
import { GLASS_BOX, GlassLabel } from "./panels";
import { CONTENT_START_MS, STOP_TAP, SideStage, Stage, delay, useArmed, useWideFrame } from "./parts";

export function HeroTitle({
  value,
  label,
  eyebrow,
  color = "var(--w-num)",
  lead,
  inline = false,
}: {
  value: ReactNode;
  label?: ReactNode;
  eyebrow?: ReactNode;
  color?: string;
  lead?: ReactNode;
  inline?: boolean;
}) {
  const labelNode = label && <TitleLabel>{label}</TitleLabel>;
  return (
    <>
      {eyebrow && <TitleEyebrow>{eyebrow}</TitleEyebrow>}
      <span className={`w-pop flex justify-center gap-3 ${inline ? "items-baseline" : "items-end"}`} style={delay(150)}>
        <span className="relative font-display leading-[0.85] text-[72px] lg:text-[length:clamp(72px,12.2vh,110px)]" style={{ color }}>
          {lead && <span className="absolute right-full bottom-0 mr-3 w-max">{lead}</span>}
          {value}
        </span>
        {inline && labelNode}
      </span>
      {!inline && <span className="mt-2">{labelNode}</span>}
    </>
  );
}

export function TitleEyebrow({ children }: { children: ReactNode }) {
  return (
    <span className="w-rise font-display uppercase tracking-[0.12em] text-[20px] text-subtle mb-1.5">{children}</span>
  );
}

export function TitleLabel({ children }: { children: ReactNode }) {
  return (
    <span
      className="w-rise font-display uppercase tracking-[0.06em] leading-[0.9] text-[32px] lg:text-[length:clamp(32px,4.9vh,44px)] text-[var(--w-num)]/85"
      style={delay(350)}
    >
      {children}
    </span>
  );
}

export function Fact({
  label,
  value,
  delayMs,
  valueFirst = false,
}: {
  label: string;
  value: ReactNode;
  delayMs: number;
  valueFirst?: boolean;
}) {
  const order = valueFirst ? "flex-col-reverse pt-3 pb-2.5" : "flex-col pt-2.5 pb-3";
  return (
    <div className={`w-rise ${GLASS_BOX} px-2 ${order} flex items-center gap-1.5`} style={delay(delayMs)}>
      <GlassLabel>{label}</GlassLabel>
      <span className="font-display text-[30px] lg:text-[36px] leading-none text-[var(--w-num)] whitespace-nowrap">
        {value}
      </span>
    </div>
  );
}

const WUBRG = ["W", "U", "B", "R", "G"] as const;
export const MANA_TONES = ["#f3ecc4", "#9cc8ec", "#b3a8a4", "#ec9a77", "#93c48f"];
const WHEEL = 300;
const WHEEL_RADIUS = 112;
const WHEEL_STEP_MS = 50;
const WHEEL_DRAW_MS = 800;
const HOVER_WIDEN = 4;

interface PairLine {
  pair: string;
  from: number;
  to: number;
  events: number;
  trophies: number;
}

export function ColorWheelSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const lines = pairLinesOf(context);
  let top = lines[0];
  for (const line of lines) {
    if (line.events > top.events) {
      top = line;
    }
  }
  const art = guildSvgUrl(top.pair);
  const gridMs = CONTENT_START_MS + lines.length * WHEEL_STEP_MS + WHEEL_DRAW_MS * 0.6;
  const title = (
    <HeroTitle
      eyebrow="Most played colors"
      lead={
        art && (
          <span className="w-spin-hero" style={delay(100)}>
            <img
              src={art}
              alt=""
              className="w-[64px] h-[64px] lg:w-[96px] lg:h-[96px] object-contain"
              style={{ transform: guildLogoTransform(top.pair) }}
            />
          </span>
        )
      }
      value={
        <span
          className="uppercase bg-clip-text text-transparent"
          style={{ backgroundImage: `linear-gradient(90deg, ${MANA_TONES[top.from]} 15%, ${MANA_TONES[top.to]} 85%)` }}
        >
          {colorsDisplayName(top.pair)}
        </span>
      }
    />
  );
  const grid = <PairGrid lines={lines} delayMs={gridMs} />;
  const wheel = <PairWheel lines={lines} topPair={top.pair} maxWidth={wide ? 460 : 250} />;
  if (wide) {
    return (
      <SideStage title={title}>
        <div className="flex items-center gap-12">
          <div className="flex-1 min-w-0">{wheel}</div>
          <div className="w-[480px] shrink-0">{grid}</div>
        </div>
      </SideStage>
    );
  }
  return (
    <Stage roomy title={title}>
      {wheel}
      {grid}
    </Stage>
  );
}

function PairWheel({ lines, topPair, maxWidth }: { lines: PairLine[]; topPair: string; maxWidth: number }) {
  const { open } = useDetail();
  const center = WHEEL / 2;
  const points = WUBRG.map((_, i) => {
    const angle = ((-90 + i * 72) * Math.PI) / 180;
    return { x: center + Math.cos(angle) * WHEEL_RADIUS, y: center + Math.sin(angle) * WHEEL_RADIUS };
  });
  let max = 1;
  for (const line of lines) {
    max = Math.max(max, line.events);
  }
  const drawOrder = [...lines].sort((a, b) => a.events - b.events);
  const armed = useArmed(delay(CONTENT_START_MS + lines.length * WHEEL_STEP_MS));
  const [hovered, setHovered] = useState<string | null>(null);
  return (
    <div className="relative w-full mx-auto aspect-square" style={{ maxWidth }}>
      <svg viewBox={`0 0 ${WHEEL} ${WHEEL}`} className="absolute inset-0 w-full h-full overflow-visible">
        <defs>
          {lines.map((line) => (
            <linearGradient
              key={line.pair}
              id={`pair-${line.pair}`}
              gradientUnits="userSpaceOnUse"
              x1={points[line.from].x}
              y1={points[line.from].y}
              x2={points[line.to].x}
              y2={points[line.to].y}
            >
              <stop offset="0.15" stopColor={MANA_TONES[line.from]} />
              <stop offset="0.85" stopColor={MANA_TONES[line.to]} />
            </linearGradient>
          ))}
        </defs>
        <polygon
          points={points.map((point) => `${point.x},${point.y}`).join(" ")}
          fill="none"
          stroke="var(--w-tile-border)"
          strokeDasharray="3 5"
          className="w-fade"
        />
        {drawOrder.map((line) => {
          const share = line.events / max;
          const order = lines.length - 1 - lines.indexOf(line);
          return (
            <line
              key={line.pair}
              x1={points[line.from].x}
              y1={points[line.from].y}
              x2={points[line.to].x}
              y2={points[line.to].y}
              pathLength={1}
              strokeDasharray="1"
              strokeLinecap="round"
              stroke={`url(#pair-${line.pair})`}
              strokeOpacity={line.pair === topPair || line.pair === hovered ? 1 : 0.25 + share * 0.5}
              strokeWidth={2 + share * 10 + (line.pair === hovered ? HOVER_WIDEN : 0)}
              className="w-draw transition-[stroke-width,stroke-opacity] duration-150"
              style={{ ...delay(CONTENT_START_MS + order * WHEEL_STEP_MS), animationDuration: `${WHEEL_DRAW_MS}ms` }}
            />
          );
        })}
        {lines.map((line) => (
          <line
            key={`hit-${line.pair}`}
            x1={points[line.from].x}
            y1={points[line.from].y}
            x2={points[line.to].x}
            y2={points[line.to].y}
            stroke="transparent"
            strokeWidth={22}
            className={armed ? "cursor-pointer" : "pointer-events-none"}
            onMouseEnter={() => setHovered(line.pair)}
            onMouseLeave={() => setHovered(null)}
            {...STOP_TAP}
            onClick={(e) => {
              e.stopPropagation();
              open(pairDetail(line.pair));
            }}
          />
        ))}
      </svg>
      {WUBRG.map((color, i) => (
        <span
          key={color}
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${(points[i].x / WHEEL) * 100}%`, top: `${(points[i].y / WHEEL) * 100}%` }}
        >
          <span
            className="w-pop flex items-center justify-center w-11 h-11 rounded-full bg-[#0a0c10]"
            style={delay(250 + i * 70)}
          >
            <Pip c={color} size={30} />
          </span>
        </span>
      ))}
    </div>
  );
}

function PairGrid({ lines, delayMs }: { lines: PairLine[]; delayMs: number }) {
  const cells = allPairsOf(lines);
  return (
    <div className="w-full flex flex-col gap-3">
      <div className="w-full grid grid-cols-5 gap-x-1 lg:gap-x-3 gap-y-6 lg:gap-y-8">
        {cells.map((cell, i) => {
          const body = (
            <>
              <span className={cell.line ? "" : "opacity-25 grayscale"}>
                <GuildIcon pair={cell.pair} />
              </span>
              <span className="h-[20px] lg:h-[26px] flex items-center justify-center gap-2 font-display text-[20px] lg:text-[26px] leading-none">
                {cell.line && (
                  <>
                    <span className="text-[var(--w-num)]">{cell.line.events}</span>
                    {cell.line.trophies > 0 && (
                      <span className="flex items-center gap-0.5 text-[var(--w-gold)]">
                        <Trophy size={12} color="currentColor" className="lg:w-[15px] lg:h-[15px]" />
                        {cell.line.trophies}
                      </span>
                    )}
                  </>
                )}
              </span>
            </>
          );
          const className = "w-rise flex flex-col items-center gap-1.5";
          const style = delay(delayMs + 100 + i * 50);
          return cell.line ? (
            <Tappable key={cell.pair} detail={pairDetail(cell.line.pair)} className={className} style={style}>
              {body}
            </Tappable>
          ) : (
            <div key={cell.pair} className={className} style={style}>
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function allPairsOf(lines: PairLine[]): { pair: string; line: PairLine | null }[] {
  const cells: { pair: string; line: PairLine | null }[] = [];
  for (let from = 0; from < 5; from++) {
    for (let to = from + 1; to < 5; to++) {
      const line = lines.find((candidate) => candidate.from === from && candidate.to === to) ?? null;
      cells.push({ pair: `${WUBRG[from]}${WUBRG[to]}`, line });
    }
  }
  return cells.sort((a, b) => (b.line?.events ?? 0) - (a.line?.events ?? 0));
}

function GuildIcon({ pair }: { pair: string }) {
  const art = guildSvgUrl(pair);
  if (!art) {
    return <Pips colors={pair} size={14} />;
  }
  return (
    <img
      src={art}
      alt={colorsDisplayName(pair)}
      className="w-[40px] h-[40px] lg:w-[52px] lg:h-[52px] object-contain"
      style={{ transform: guildLogoTransform(pair) }}
    />
  );
}

export function pairLinesOf(context: WrappedContext): PairLine[] {
  const lines: PairLine[] = [];
  for (let from = 0; from < 5; from++) {
    for (let to = from + 1; to < 5; to++) {
      const pair = `${WUBRG[from]}${WUBRG[to]}`;
      const tally = context.stats.pairs.find((candidate) => sameColors(candidate.key, pair));
      if (tally && tally.events > 0) {
        lines.push({ pair: tally.key, from, to, events: tally.events, trophies: tally.trophies });
      }
    }
  }
  return lines.sort((a, b) => b.events - a.events);
}

export function hasPairLines(context: WrappedContext): boolean {
  return pairLinesOf(context).length > 0;
}

function sameColors(a: string, b: string): boolean {
  return a.length === b.length && [...a].every((color) => b.includes(color));
}

function pairDetail(pair: string): DetailRequest {
  return { title: colorsDisplayName(pair), filter: withPair(pair), hide: ["colors"] };
}
