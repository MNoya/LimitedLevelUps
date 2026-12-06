import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowUp } from "lucide-react";
import { isCollectorBoosterWindow } from "../../data/scoring";
import { directBoxesOf, isArenaDirect } from "../../data/wrapped";
import type { PlayerDraftEvent } from "../../types/leaderboard";
import type { WrappedContext } from "./context";
import { Tappable } from "./detail";
import { CONTENT_START_MS, PixelBox, SetLogo, SideStage, Stage, delay, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";

export function DirectSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const hauls = haulsOf(context);
  const slideRef = useRef<HTMLDivElement>(null);
  const visualRef = useRef<HTMLDivElement>(null);
  const [floor, setFloor] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (slideRef.current && visualRef.current) {
      setFloor(visualRef.current.getBoundingClientRect().bottom - slideRef.current.getBoundingClientRect().top);
    }
  }, [wide]);
  let total = 0;
  for (const haul of hauls) {
    total += haul.boxes;
  }
  const title = (
    <span className="flex flex-col items-center">
      <HeroTitle
        eyebrow="Arena Direct"
        lead={
          <span className={`block ${wide ? "mb-[7px]" : "mb-[6px]"}`}>
            <PixelBox scale={wide ? 5 : 3} />
          </span>
        }
        value={total}
        label={total === 1 ? "Box" : "Boxes"}
      />
    </span>
  );
  const visual = <Piles hauls={hauls} wide={wide} />;
  const framed = <div ref={visualRef}>{visual}</div>;
  return (
    <div ref={slideRef} className="relative isolate flex-1 flex flex-col">
      <GemRain wide={wide} floor={floor} />
      {wide ? (
        <SideStage title={title}>{framed}</SideStage>
      ) : (
        <Stage roomy title={title}>
          {framed}
        </Stage>
      )}
    </div>
  );
}

export function hasDirectBoxes(context: WrappedContext): boolean {
  return haulsOf(context).length > 0;
}

export function directSetCount(context: WrappedContext): number {
  return haulsOf(context).length;
}

export function directBoxCount(context: WrappedContext): number {
  let total = 0;
  for (const haul of haulsOf(context)) {
    total += haul.boxes;
  }
  return total;
}

export function TopDirectBoxes({ context, width }: { context: WrappedContext; width: number }) {
  const top = [...haulsOf(context)].sort((a, b) => b.boxes - a.boxes).slice(0, STACKED_BOXES);
  if (top.length === 0) {
    return null;
  }
  const height = width * BOX_RATIO;
  const shiftX = width * STACK_SHIFT_X;
  const shiftY = height * STACK_SHIFT_Y;
  const behind = top.length - 1;
  return (
    <span className="relative block" style={{ width: width + behind * shiftX, height: height + behind * shiftY }}>
      {[...top].reverse().map((haul, i) => {
        const depth = behind - i;
        const id = `top-direct-box-${haul.setCode}`;
        const collector = haul.collector * 2 >= haul.boxes;
        return (
          <span
            key={haul.setCode}
            className="absolute block"
            style={{ left: depth * shiftX, top: (behind - depth) * shiftY, width, height }}
          >
            <svg viewBox={`0 0 100 ${BOX_H}`} width={width} height={height} className="absolute inset-0">
              <defs>
                {collector ? <CollectorSymbol id={id} tone={haul.tone} /> : <BoxSymbol id={id} tone={haul.tone} />}
              </defs>
              <use href={`#${id}`} x={0} y={0} width={100} height={BOX_H} />
            </svg>
            <FrontLogo code={haul.setCode} size={width} />
          </span>
        );
      })}
    </span>
  );
}

const STACKED_BOXES = 3;
const STACK_SHIFT_X = 0.22;
const STACK_SHIFT_Y = 0.42;

interface Haul {
  setCode: string;
  boxes: number;
  collector: number;
  tone: string;
  events: PlayerDraftEvent[];
}

const BOX_TONES = ["#5fb0ee", "#e07c3c", "#ad86d6", "#5fae62", "#e08fb0", "#7fd3c4", "#d9b45f", "#e0614f"];

function haulsOf(context: WrappedContext): Haul[] {
  const bySet = new Map<string, PlayerDraftEvent[]>();
  for (const event of context.events) {
    if (isArenaDirect(event)) {
      bySet.set(event.setCode, [...(bySet.get(event.setCode) ?? []), event]);
    }
  }
  const releaseOf = (code: string) => context.allSets.find((set) => set.code === code)?.startDate ?? "";
  const codes = [...bySet.keys()].sort((a, b) => releaseOf(a).localeCompare(releaseOf(b)));
  const hauls: Haul[] = [];
  for (const code of codes) {
    const events = bySet.get(code)!;
    let boxes = 0;
    for (const event of events) {
      boxes += directBoxesOf(event);
    }
    if (boxes > 0) {
      let collector = 0;
      for (const event of events) {
        if (isCollectorDirect(event)) {
          collector += directBoxesOf(event);
        }
      }
      hauls.push({ setCode: code, boxes, collector, tone: BOX_TONES[hauls.length % BOX_TONES.length], events });
    }
  }
  return hauls;
}

function haulDetail(haul: Haul) {
  const keys = new Set(haul.events.map((event) => event.eventId));
  return {
    title: `ARENA DIRECT ${haul.setCode}`,
    filter: (event: PlayerDraftEvent) => keys.has(event.eventId),
  };
}

const BOX_H = 62;
const BOX_RATIO = BOX_H / 100;
const LID = 12;
const FRONT_W = 100 - LID;
const BAND_H = 11;
const STRIP_Y = LID + 5;
const STRIP_H = 7;

function BoxSymbol({ id, tone, solid = false }: { id: string; tone: string; solid?: boolean }) {
  return (
    <symbol id={id} viewBox={`0 0 100 ${BOX_H}`}>
      <polygon points={`0,${LID} ${LID},0 100,0 ${FRONT_W},${LID}`} fill={tone} />
      <polygon points={`0,${LID} ${LID},0 100,0 ${FRONT_W},${LID}`} fill="#fff" fillOpacity={0.3} />
      <polygon points={`${FRONT_W},${LID} 100,0 100,${BOX_H - LID} ${FRONT_W},${BOX_H}`} fill={tone} />
      <polygon
        points={`${FRONT_W},${LID} 100,0 100,${BOX_H - LID} ${FRONT_W},${BOX_H}`}
        fill="#000"
        fillOpacity={0.45}
      />
      <rect x={0} y={LID} width={FRONT_W} height={BOX_H - LID} fill={tone} />
      <rect x={0} y={LID} width={FRONT_W} height={BOX_H - LID} fill="#000" fillOpacity={0.1} />
      {!solid && <rect x={0} y={STRIP_Y} width={FRONT_W} height={STRIP_H} fill="#000" fillOpacity={0.35} />}
      {solid && <rect x={0} y={BOX_H - BAND_H} width={FRONT_W} height={BAND_H} fill="#000" fillOpacity={0.25} />}
      <rect x={0} y={LID} width={FRONT_W} height={1.5} fill="#fff" fillOpacity={0.3} />
    </symbol>
  );
}

function FrontLogo({ code, size }: { code: string; size: number }) {
  return (
    <span
      className="absolute flex items-center justify-center px-[6%] py-[3%] pointer-events-none"
      style={{
        left: 0,
        width: `${FRONT_W}%`,
        top: `${((STRIP_Y + STRIP_H) / BOX_H) * 100}%`,
        bottom: 0,
      }}
    >
      <SetLogo code={code} glyphSize={Math.round(size * 0.2)} className="max-w-full max-h-full" />
    </span>
  );
}

function Piles({ hauls, wide }: { hauls: Haul[]; wide: boolean }) {
  const perRow = wide ? (hauls.length > 6 ? 4 : 3) : hauls.length > 4 ? 3 : 2;
  const slotW = wide ? (perRow === 4 ? 170 : 200) : perRow === 3 ? 108 : 150;
  const rowCount = Math.ceil(hauls.length / perRow);
  const slotH = (wide ? 560 : 380) / rowCount - (wide ? 40 : 34);
  const bigW = Math.round(Math.min(slotW * 0.8, slotH * 0.9, wide ? 150 : 120));
  const bigH = bigW * BOX_RATIO;
  const columnsFor = (boxSize: number) => Math.max(1, Math.floor((slotW * 0.95) / boxSize));
  const pileHeight = (pile: number, boxSize: number) =>
    (displayTiers(pile, columnsFor(boxSize)).length - 1) * boxSize * TIER_RISE + boxSize * BOX_RATIO;
  const pileTuck = (boxSize: number) => Math.min(bigH * 0.2, boxSize * BOX_RATIO * 0.5);
  const fits = (pile: number, boxSize: number) => {
    const base = columnsFor(boxSize);
    return pile <= (base * (base + 1)) / 2 && pileHeight(pile, boxSize) - pileTuck(boxSize) <= slotH - bigH;
  };
  const sizeFor = (pile: number) => {
    let boxSize = Math.round(bigW * 0.5);
    while (boxSize > 6 && !fits(pile, boxSize)) {
      boxSize -= 1;
    }
    return boxSize;
  };
  const rows: Haul[][] = [];
  for (let i = 0; i < hauls.length; i += perRow) {
    rows.push(hauls.slice(i, i + perRow));
  }
  let order = 0;
  return (
    <div className={`w-full flex flex-col items-center ${wide ? "gap-5" : "gap-3"}`}>
      {rows.map((row, r) => (
        <ShelfRow
          key={r}
          wide={wide}
          rising={r === 0}
          items={row.map((haul) => {
            const ms = CONTENT_START_MS + order++ * 110;
            const pile = haul.boxes - 1;
            const size = sizeFor(pile);
            const pileH = pile > 0 ? pileHeight(pile, size) : 0;
            const lift = pile > 0 ? Math.max(0, pileH - pileTuck(size)) : 0;
            const height = bigH + lift;
            const spots: { x: number; y: number }[] = [];
            displayTiers(pile, columnsFor(size)).forEach((count, tier) => {
              for (let b = 0; b < count; b++) {
                spots.push({
                  x: (slotW - count * size) / 2 + b * size + tier * size * TIER_SHIFT,
                  y: pileH - size * BOX_RATIO - tier * size * TIER_RISE,
                });
              }
            });
            spots.reverse();
            const symbol = `w-pile-${haul.setCode}`;
            return {
              key: haul.setCode,
              width: slotW,
              count: haul.boxes,
              delayMs: ms,
              art: (
                <Tappable
                  detail={haulDetail(haul)}
                  className="w-fade flex flex-col items-center"
                  style={{ width: slotW, ...delay(ms) }}
                >
                  <span className="relative block" style={{ width: slotW, height }}>
                    <svg
                      viewBox={`0 0 ${slotW} ${height}`}
                      width={slotW}
                      height={height}
                      className="absolute inset-0 overflow-visible"
                    >
                      <defs>
                        <BoxSymbol id={`${symbol}-small`} tone={haul.tone} solid />
                        <CollectorSymbol id={`${symbol}-collector`} tone={haul.tone} />
                        <BoxSymbol id={symbol} tone={haul.tone} />
                      </defs>
                      {spots.map((spot, b) => (
                        <use
                          key={b}
                          href={b < haul.collector ? `#${symbol}-collector` : `#${symbol}-small`}
                          x={spot.x}
                          y={spot.y}
                          width={size}
                          height={size * BOX_RATIO}
                        />
                      ))}
                      <use href={`#${symbol}`} x={(slotW - bigW) / 2} y={height - bigH} width={bigW} height={bigH} />
                    </svg>
                    <span
                      className="absolute block"
                      style={{ left: (slotW - bigW) / 2, top: height - bigH, width: bigW, height: bigH }}
                    >
                      <FrontLogo code={haul.setCode} size={bigW} />
                    </span>
                  </span>
                </Tappable>
              ),
            };
          })}
        />
      ))}
    </div>
  );
}

const TIER_RISE = 0.4;
const TIER_SHIFT = 0.08;

function displayTiers(pile: number, base: number): number[] {
  const tiers: number[] = [];
  let left = pile;
  let width = base;
  while (left > 0) {
    const count = Math.min(left, width);
    tiers.push(count);
    left -= count;
    width = Math.max(1, width - 1);
  }
  return tiers;
}

interface ShelfItem {
  key: string;
  width: number;
  count: number;
  delayMs: number;
  art: ReactNode;
}

function ShelfRow({ items, wide, rising }: { items: ShelfItem[]; wide: boolean; rising: boolean }) {
  const gap = wide ? 24 : 12;
  return (
    <div className="w-full flex flex-col items-center">
      <div className="flex justify-center items-end" style={{ gap }}>
        {items.map((item) => (
          <span key={item.key} className="flex justify-center" style={{ width: item.width }}>
            {item.art}
          </span>
        ))}
      </div>
      <div className={`relative w-full ${wide ? "max-w-[780px]" : ""}`}>
        {rising && <CashRise wide={wide} />}
        <span
          className={`w-grow-x block w-full bg-[linear-gradient(180deg,#25282e,#3b3e44)] [clip-path:polygon(2%_0,98%_0,100%_100%,0_100%)] ${wide ? "h-[12px]" : "h-[9px]"}`}
          style={delay(CONTENT_START_MS)}
        />
        <span
          className={`w-grow-x block w-full border-t border-white/30 bg-[linear-gradient(180deg,#30333a,#1b1d22)] shadow-[0_8px_16px_rgba(0,0,0,0.45)] ${wide ? "h-[34px]" : "h-[28px]"}`}
          style={delay(CONTENT_START_MS)}
        />
        <div
          className={`absolute inset-x-0 bottom-0 flex justify-center items-center ${wide ? "h-[34px]" : "h-[28px]"}`}
          style={{ gap }}
        >
          {items.map((item) => (
            <span
              key={item.key}
              className={`w-fade text-center font-display leading-none text-white ${wide ? "text-[26px]" : "text-[21px]"}`}
              style={{ width: item.width, ...delay(item.delayMs) }}
            >
              <span className="text-[0.75em]">×</span>
              {item.count}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function isCollectorDirect(event: PlayerDraftEvent): boolean {
  if (event.setCode === "DFT") {
    return true;
  }
  return event.finishedAt !== null && isCollectorBoosterWindow(event.setCode, event.finishedAt);
}

function CollectorSymbol({ id, tone }: { id: string; tone: string }) {
  return (
    <symbol id={id} viewBox={`0 0 100 ${BOX_H}`}>
      <defs>
        <linearGradient id={`${id}-foil`} x1="0" y1="0" x2="1" y2="0.4">
          <stop offset="0" stopColor="#ff8fd0" />
          <stop offset="0.3" stopColor="#ffe28a" />
          <stop offset="0.55" stopColor="#8ff0c8" />
          <stop offset="0.8" stopColor="#8fb8ff" />
          <stop offset="1" stopColor="#d49bff" />
        </linearGradient>
      </defs>
      <polygon points={`0,${LID} ${LID},0 100,0 ${FRONT_W},${LID}`} fill={`url(#${id}-foil)`} />
      <polygon points={`${FRONT_W},${LID} 100,0 100,${BOX_H - LID} ${FRONT_W},${BOX_H}`} fill={tone} />
      <polygon
        points={`${FRONT_W},${LID} 100,0 100,${BOX_H - LID} ${FRONT_W},${BOX_H}`}
        fill="#000"
        fillOpacity={0.45}
      />
      <rect x={0} y={LID} width={FRONT_W} height={BOX_H - LID} fill={tone} />
      <rect x={0} y={LID} width={FRONT_W} height={BOX_H - LID} fill="#000" fillOpacity={0.1} />
      <rect x={0} y={STRIP_Y} width={FRONT_W} height={STRIP_H + 2} fill={`url(#${id}-foil)`} />
      <rect x={0} y={LID} width={FRONT_W} height={1.5} fill="#fff" fillOpacity={0.4} />
    </symbol>
  );
}

function GemRain({ wide, floor }: { wide: boolean; floor: number | null }) {
  if (floor === null) {
    return null;
  }
  return (
    <span className="absolute inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden>
      {GEM_DROPS.map((drop, i) => (
        <img
          key={i}
          src="/wrapped/gem.webp"
          alt=""
          draggable={false}
          className="w-gem-rain absolute -top-10 max-w-none"
          style={
            {
              left: `${drop.x}%`,
              width: drop.size * (wide ? 1.6 : 1.25),
              filter: "brightness(1.25) drop-shadow(0 0 5px rgba(130,210,255,0.75))",
              "--fall": `${(floor + 10) * drop.reach}px`,
              "--sway": `${drop.sway}px`,
              "--spin": `${drop.spin}deg`,
              ...delay(300 + drop.delayMs),
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}

const GEM_DROPS = [
  { x: 8, size: 15, reach: 0.95, sway: 10, spin: 40, delayMs: 0 },
  { x: 22, size: 18, reach: 1, sway: -12, spin: -35, delayMs: 380 },
  { x: 35, size: 13, reach: 0.9, sway: 8, spin: 30, delayMs: 160 },
  { x: 48, size: 17, reach: 1, sway: -8, spin: -25, delayMs: 620 },
  { x: 61, size: 14, reach: 0.92, sway: 12, spin: 45, delayMs: 260 },
  { x: 74, size: 19, reach: 1, sway: -10, spin: -40, delayMs: 520 },
  { x: 87, size: 15, reach: 0.95, sway: 9, spin: 30, delayMs: 80 },
  { x: 15, size: 12, reach: 0.88, sway: -6, spin: 20, delayMs: 860 },
  { x: 55, size: 12, reach: 0.9, sway: 6, spin: -20, delayMs: 980 },
  { x: 93, size: 13, reach: 0.9, sway: -9, spin: 35, delayMs: 740 },
];

function CashRise({ wide }: { wide: boolean }) {
  const rise = wide ? 300 : 210;
  return (
    <span className="absolute inset-x-0 top-0 h-0 pointer-events-none" aria-hidden>
      {RISERS.map((riser, i) => (
        <span
          key={i}
          className="w-cash-rise absolute top-0 flex text-[#7ee08a] [filter:drop-shadow(0_0_6px_rgba(110,230,130,0.8))]"
          style={
            {
              left: `${riser.x}%`,
              "--rise": `${rise * riser.reach}px`,
              "--sway": `${riser.sway}px`,
              ...delay(1100 + riser.delayMs),
            } as CSSProperties
          }
        >
          {riser.kind === "dollar" ? (
            <span className="font-display leading-none" style={{ fontSize: riser.size * (wide ? 1.5 : 1.2) }}>
              $
            </span>
          ) : (
            <ArrowUp size={riser.size * (wide ? 1.4 : 1.1)} strokeWidth={3.5} />
          )}
        </span>
      ))}
    </span>
  );
}

const RISERS = [
  { kind: "dollar", x: 10, size: 22, reach: 0.9, sway: -6, delayMs: 0 },
  { kind: "arrow", x: 24, size: 18, reach: 1, sway: 5, delayMs: 220 },
  { kind: "dollar", x: 38, size: 20, reach: 0.8, sway: 7, delayMs: 420 },
  { kind: "arrow", x: 52, size: 20, reach: 0.95, sway: -5, delayMs: 120 },
  { kind: "dollar", x: 66, size: 24, reach: 1, sway: 6, delayMs: 340 },
  { kind: "arrow", x: 80, size: 17, reach: 0.85, sway: -7, delayMs: 520 },
  { kind: "dollar", x: 92, size: 18, reach: 0.9, sway: 5, delayMs: 260 },
];
