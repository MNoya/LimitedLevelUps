import type { ReactNode } from "react";
import { AAvatar } from "../Brand";
import type { WrappedContext } from "./context";
import { Gauge, Percent } from "./panels";
import { CONTENT_START_MS, Stage, delay } from "./parts";
import { HeroTitle } from "./revisedSlides";

const BELL_W = 360;
const BELL_H = 250;
const BELL_TOP = 30;
const BELL_SPAN = 3.2;
const BELL_FILL_MS = 1000;
const BELL_DRAW_MS = 1000;

export function BellCurveSlide({ context }: { context: WrappedContext }) {
  const { hero, rest } = standingRowsOf(context);
  const z = Math.min(BELL_SPAN - 0.25, normalQuantile(1 - hero.top / 100));
  const xOf = (value: number) => ((value + BELL_SPAN) / (2 * BELL_SPAN)) * BELL_W;
  const yOf = (value: number) => BELL_H - Math.exp((-value * value) / 2) * (BELL_H - BELL_TOP);
  let curve = "";
  for (let step = 0; step <= 120; step++) {
    const value = -BELL_SPAN + (step / 120) * 2 * BELL_SPAN;
    curve += `${step === 0 ? "M" : "L"} ${xOf(value).toFixed(1)} ${yOf(value).toFixed(1)} `;
  }
  const area = `${curve} L ${BELL_W} ${BELL_H} L 0 ${BELL_H} Z`;
  const youX = xOf(z);
  const youY = yOf(z);
  const youMs = CONTENT_START_MS + BELL_FILL_MS;
  return (
    <StandingLayout hero={hero} rest={rest} factsMs={youMs + 400}>
      <div className="relative w-full max-w-[360px] lg:max-w-[300px] mx-auto" style={{ aspectRatio: `${BELL_W} / ${BELL_H}` }}>
        <svg viewBox={`0 0 ${BELL_W} ${BELL_H}`} className="absolute inset-0 w-full h-full overflow-visible">
          <defs>
            <linearGradient id="wrapped-bell-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--w-accent)" stopOpacity={0.55} />
              <stop offset="100%" stopColor="var(--w-accent)" stopOpacity={0.05} />
            </linearGradient>
            <clipPath id="wrapped-bell-beaten">
              <rect
                className="w-reveal"
                x={0}
                y={0}
                width={youX}
                height={BELL_H}
                style={{ ...delay(CONTENT_START_MS), animationDuration: `${BELL_FILL_MS}ms` }}
              />
            </clipPath>
          </defs>
          <path d={area} fill="rgba(230,236,245,0.06)" className="w-fade" style={delay(CONTENT_START_MS - 200)} />
          <path d={area} fill="url(#wrapped-bell-fill)" clipPath="url(#wrapped-bell-beaten)" />
          <path
            d={curve}
            fill="none"
            stroke="var(--w-num)"
            strokeOpacity={0.7}
            strokeWidth={2}
            pathLength={1}
            strokeDasharray={1}
            className="w-draw"
            style={{ ...delay(CONTENT_START_MS - 200), animationDuration: `${BELL_DRAW_MS}ms` }}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={youX}
            x2={youX}
            y1={youY}
            y2={BELL_H}
            stroke="rgba(230,236,245,0.6)"
            strokeWidth={1.5}
            strokeDasharray="4 4"
            className="w-fade"
            style={delay(youMs)}
          />
          <line x1={0} x2={BELL_W} y1={BELL_H} y2={BELL_H} stroke="rgba(230,236,245,0.25)" strokeWidth={1} />
        </svg>
        <AvatarPin
          left={`${(youX / BELL_W) * 100}%`}
          top={`${(youY / BELL_H) * 100}%`}
          delayMs={youMs}
          avatar={
            <AAvatar displayName={context.identity.displayName} avatarUrl={context.identity.avatarUrl} size={40} />
          }
        />
      </div>
    </StandingLayout>
  );
}

function AvatarPin({ left, top, delayMs, avatar }: { left: string; top: string; delayMs: number; avatar: ReactNode }) {
  return (
    <span className="absolute -translate-x-1/2 -translate-y-full flex flex-col items-center" style={{ left, top }}>
      <span
        className="w-pop block rounded-full overflow-hidden ring-1 ring-white/30 shadow-[0_4px_14px_rgba(0,0,0,0.5)]"
        style={delay(delayMs)}
      >
        {avatar}
      </span>
      <span className="w-fade block w-[2px] h-[12px] bg-white/60" style={delay(delayMs + 150)} />
      <span
        className="w-pop block w-[10px] h-[10px] -mb-[5px] rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
        style={delay(delayMs)}
      />
    </span>
  );
}

interface StandingRow {
  label: string;
  top: number;
}

function standingRowsOf(context: WrappedContext): { hero: StandingRow; rest: StandingRow[] } {
  const standing = context.standing!;
  const rows = [
    { label: "Trophies", top: standing.trophiesTop },
    { label: "# Events", top: standing.draftsTop },
    { label: "Winrate", top: standing.winRateTop },
    { label: "Trophy rate", top: standing.trophyRateTop },
  ].filter((row): row is StandingRow => row.top !== null);
  let hero = rows[0];
  for (const row of rows) {
    if (row.top < hero.top) {
      hero = row;
    }
  }
  return { hero, rest: rows.filter((row) => row !== hero) };
}

function StandingLayout({
  hero,
  rest,
  factsMs,
  children,
}: {
  hero: StandingRow;
  rest: StandingRow[];
  factsMs: number;
  children: ReactNode;
}) {
  return (
    <Stage
      roomy
      title={
        <HeroTitle
          value={
            <>
              TOP <Percent value={hero.top} />
            </>
          }
          label={hero.label}
        />
      }
    >
      <div className="w-full flex flex-col items-center gap-4 lg:pt-8">
        {children}
        <span
          className="w-rise font-display uppercase tracking-[0.12em] text-[20px] text-subtle"
          style={delay(factsMs - 200)}
        >
          Among LLU drafters
        </span>
      </div>
      {rest.length > 0 && (
        <div className="w-full grid gap-1.5" style={{ gridTemplateColumns: `repeat(${rest.length}, minmax(0, 1fr))` }}>
          {rest.map((row, i) => (
            <Gauge key={row.label} fill={(100 - row.top) / 100} label={row.label} delayMs={factsMs + i * 80}>
              <span className="font-display uppercase tracking-[0.1em] text-[13px] leading-none text-white/75">
                Top
              </span>
              <span className="font-display text-[28px] leading-none text-[var(--w-num)]">
                <Percent value={row.top} />
              </span>
            </Gauge>
          ))}
        </div>
      )}
    </Stage>
  );
}

function normalQuantile(probability: number): number {
  let low = -6;
  let high = 6;
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (normalCdf(middle) < probability) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return (low + high) / 2;
}

function normalCdf(value: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(value / Math.SQRT2));
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-(value * value) / 2);
  return value >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
