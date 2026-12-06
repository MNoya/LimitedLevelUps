import { useEffect, useMemo, useRef } from "react";
import { SetGlyph } from "../Brand";
import { winPct } from "../../data/utils";
import { setName, type WrappedContext } from "./context";
import { Tappable, eventInstant, inMonth, inSet, useDetail } from "./detail";
import { CONTENT_START_MS, Stage, delay } from "./parts";
import { ChartPanel, GlassStat, MonthAxis } from "./panels";
import { HeroTitle } from "./revisedSlides";
import { SEASON_WHITE, SET_TONES, axisDays, releaseWeeks, weekIndexOf, weeksElapsed, type Week } from "./timeline";

const CHART_W = 360;
const CHART_H = 190;
const MARKER_HEADROOM = 44;
const REVEAL_MS = 2400;
const TILES_MS = CONTENT_START_MS + REVEAL_MS + 150;

export function YearSlide({ context }: { context: WrappedContext }) {
  const { stats, year } = context;
  const perWeek = stats.events / weeksElapsed(year);
  const series = useMemo(() => weeklySeries(context), [context]);
  const yearDetail = { title: `YOUR ${year}`, filter: () => true };
  const rated = stats.ratedEvents > 0;
  return (
    <Stage
      roomy
      title={<HeroTitle eyebrow={`Your ${year}`} value={stats.events.toLocaleString("en-US")} label="Events" />}
    >
      <WeekChart context={context} series={series} />
      <div className="w-full grid grid-cols-3 gap-2">
        <GlassStat
          label="Record"
          value={rated ? `${stats.matchWins}-${stats.matchLosses}` : "-"}
          delayMs={TILES_MS}
          detail={yearDetail}
        />
        <GlassStat
          label="Win %"
          value={rated ? `${winPct(stats.matchWins, stats.matchLosses)}%` : "-"}
          delayMs={TILES_MS + 80}
          detail={yearDetail}
        />
        <GlassStat
          label="Events p/week"
          value={perWeek.toFixed(perWeek < 10 ? 1 : 0)}
          delayMs={TILES_MS + 160}
          detail={yearDetail}
        />
      </div>
    </Stage>
  );
}

interface WeekSeries {
  days: number;
  weeks: Week[];
  counts: number[];
}

function weeklySeries(context: WrappedContext): WeekSeries {
  const days = axisDays(context.year);
  const weeks = releaseWeeks(context.year, days);
  const counts = new Array<number>(weeks.length).fill(0);
  for (const event of context.events) {
    const week = weekIndexOf(weeks, eventInstant(event), context.year);
    if (week !== null) {
      counts[week] += 1;
    }
  }
  return { days, weeks, counts };
}

function WeekChart({ context, series }: { context: WrappedContext; series: WeekSeries }) {
  const { year } = context;
  const { open } = useDetail();
  const { days, weeks, counts } = series;
  let max = 1;
  for (const count of counts) {
    max = Math.max(max, count);
  }
  const points = weeks.map((week, i) => ({
    x: ((week.start + week.end) / 2 / days) * CHART_W,
    y: CHART_H - 4 - (counts[i] / max) * (CHART_H - 4 - MARKER_HEADROOM),
  }));
  const segments = curveSegments(points, CHART_H - 4);
  const line = pathOf(points, segments);
  const area = `${line} L ${points[points.length - 1].x} ${CHART_H} L ${points[0].x} ${CHART_H} Z`;
  const releases: Release[] = [];
  for (const set of context.seasonSets) {
    const week = weekIndexOf(weeks, `${set.startDate.slice(0, 10)}T12:00:00`, year);
    if (week !== null) {
      const base = week > 0 && counts[week - 1] <= counts[week] ? week - 1 : week;
      const at = points[base].x / CHART_W;
      releases.push({ code: set.code, at, edge: at, base, peak: points[base] });
    }
  }
  releases.sort((a, b) => a.at - b.at);
  releases.forEach((release, i) => {
    const end = releases[i + 1]?.base ?? points.length;
    for (let week = release.base; week < end; week++) {
      if (points[week].y < release.peak.y) {
        release.peak = points[week];
      }
    }
  });
  const revealStart = CONTENT_START_MS;
  const revealAt = (at: number) => revealDelay(at, revealStart);
  const plotRef = useRef<HTMLDivElement>(null);
  const openMonth = (e: React.MouseEvent<HTMLDivElement>) => {
    const plot = plotRef.current;
    if (!plot) {
      return;
    }
    const bounds = plot.getBoundingClientRect();
    const dayIndex = Math.floor(((e.clientX - bounds.left) / bounds.width) * days);
    const month = new Date(year, 0, 1 + Math.min(364, Math.max(0, dayIndex))).getMonth();
    const name = new Date(year, month, 1).toLocaleDateString("en-US", { month: "long" });
    open({ title: name.toUpperCase(), filter: inMonth(month) });
  };
  return (
    <ChartPanel delayMs={CONTENT_START_MS - 100} onClick={openMonth}>
      <div ref={plotRef} className="relative mt-2 h-[190px] lg:h-[240px]">
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full overflow-visible"
        >
          <defs>
            <clipPath id="wrapped-reveal">
              <rect
                className="w-reveal"
                style={{ animationDelay: `${revealStart}ms` }}
                x={0}
                y={-50}
                width={CHART_W}
                height={CHART_H + 100}
              />
            </clipPath>
          </defs>
          <g clipPath="url(#wrapped-reveal)">
            {seasonBands(releases).map((band, i) => (
              <g key={i}>
                <defs>
                  <clipPath id={`wrapped-band-${i}`}>
                    <rect
                      x={band.from * CHART_W}
                      y={-50}
                      width={(band.to - band.from) * CHART_W}
                      height={CHART_H + 100}
                    />
                  </clipPath>
                  <linearGradient
                    id={`wrapped-fill-${i}`}
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    y1={MARKER_HEADROOM}
                    x2="0"
                    y2={CHART_H}
                  >
                    <stop offset="0%" stopColor={band.color} stopOpacity={0.6} />
                    <stop offset="100%" stopColor={band.color} stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient
                    id={`wrapped-stroke-${i}`}
                    gradientUnits="userSpaceOnUse"
                    x1="0"
                    y1={MARKER_HEADROOM}
                    x2="0"
                    y2={CHART_H}
                  >
                    <stop offset="0%" stopColor={band.color} stopOpacity={1} />
                    <stop offset="100%" stopColor={band.color} stopOpacity={0.35} />
                  </linearGradient>
                </defs>
                <g clipPath={`url(#wrapped-band-${i})`}>
                  <path d={area} fill={`url(#wrapped-fill-${i})`} />
                  <path
                    d={line}
                    fill="none"
                    stroke={`url(#wrapped-stroke-${i})`}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              </g>
            ))}
          </g>
        </svg>
        <Rider segments={segments} releases={releases} startMs={revealStart} />
        <LineMarkers context={context} releases={releases} segments={segments} revealAt={revealAt} />
      </div>
      <MonthAxis year={year} days={days} revealAt={revealAt} />
    </ChartPanel>
  );
}

interface Band {
  from: number;
  to: number;
  color: string;
}

function seasonBands(releases: Release[]): Band[] {
  const bands: Band[] = [{ from: 0, to: releases[0]?.edge ?? 1, color: SEASON_WHITE }];
  releases.forEach((release, i) => {
    bands.push({ from: release.edge, to: releases[i + 1]?.edge ?? 1, color: SET_TONES[release.code] ?? SEASON_WHITE });
  });
  return bands;
}

function Rider({ segments, releases, startMs }: { segments: Segment[]; releases: Release[]; startMs: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const bands = seasonBands(releases);
    const start = performance.now() + startMs;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / REVEAL_MS));
      const at = revealEase(progress);
      const y = curveHeightAt(segments, at * CHART_W);
      if (y !== null) {
        element.style.left = `${at * 100}%`;
        element.style.top = `${(y / CHART_H) * 100}%`;
      }
      let color = SEASON_WHITE;
      for (const band of bands) {
        if (at >= band.from) {
          color = band.color;
        }
      }
      element.style.backgroundColor = color;
      element.style.boxShadow = `0 0 12px 3px ${color}`;
      element.style.opacity = y !== null && progress > 0 && progress < 1 ? "1" : "0";
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [segments, releases, startMs]);
  return (
    <span
      ref={ref}
      className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-0 transition-opacity duration-200 pointer-events-none"
    />
  );
}

function revealEase(progress: number): number {
  return (1 - Math.cos(Math.PI * progress)) / 2;
}

function revealDelay(at: number, start: number): number {
  return start + (Math.acos(1 - 2 * at) / Math.PI) * REVEAL_MS;
}

interface Release {
  code: string;
  at: number;
  edge: number;
  base: number;
  peak: { x: number; y: number };
}

function LineMarkers({
  context,
  releases,
  segments,
  revealAt,
}: {
  context: WrappedContext;
  releases: Release[];
  segments: Segment[];
  revealAt: (at: number) => number;
}) {
  return (
    <>
      {releases.map((release) => {
        const x = release.at * CHART_W;
        const y = curveHeightAt(segments, x);
        if (y === null) {
          return null;
        }
        const top = `${(y / CHART_H) * 100}%`;

        return (
          <div key={release.code}>
            <span
              className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
              style={{ left: `${release.at * 100}%`, top }}
            >
              <span className="w-pop block" style={delay(revealAt(release.at))}>
                <span className="block h-[7px] w-[7px] rotate-45 bg-[var(--w-num)]" />
              </span>
            </span>
            <span
              className="w-fade absolute bottom-0 w-px border-l border-dashed border-white/30 pointer-events-none"
              style={{ left: `${release.at * 100}%`, top, ...delay(revealAt(release.at)) }}
            />
            <Tappable
              detail={{
                title: setName(context, release.code).toUpperCase(),
                filter: inSet(release.code),
                hide: ["sets"],
              }}
              className="absolute -translate-x-1/2 -translate-y-full"
              style={{ left: `${(release.peak.x / CHART_W) * 100}%`, top: `${(release.peak.y / CHART_H) * 100}%` }}
            >
              <span className="w-pop mb-3 flex flex-col items-center gap-0.5" style={delay(revealAt(release.at))}>
                <SetGlyph code={release.code} size={17} className="text-[var(--w-num)]" />
                <span className="font-display text-[11px] leading-none tracking-[0.06em] text-subtle">
                  {release.code}
                </span>
              </span>
            </Tappable>
          </div>
        );
      })}
    </>
  );
}

interface Segment {
  from: { x: number; y: number };
  to: { x: number; y: number };
  c1: { x: number; y: number };
  c2: { x: number; y: number };
}

function curveSegments(points: { x: number; y: number }[], floor: number): Segment[] {
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const before = points[Math.max(0, i - 1)];
    const from = points[i];
    const to = points[i + 1];
    const after = points[Math.min(points.length - 1, i + 2)];
    segments.push({
      from,
      to,
      c1: { x: from.x + (to.x - before.x) / 6, y: Math.min(floor, from.y + (to.y - before.y) / 6) },
      c2: { x: to.x - (after.x - from.x) / 6, y: Math.min(floor, to.y - (after.y - from.y) / 6) },
    });
  }
  return segments;
}

function pathOf(points: { x: number; y: number }[], segments: Segment[]): string {
  let path = `M ${points[0].x} ${points[0].y}`;
  for (const { c1, c2, to } of segments) {
    path += ` C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${to.x} ${to.y}`;
  }
  return path;
}

function curveHeightAt(segments: Segment[], x: number): number | null {
  for (const { from, to, c1, c2 } of segments) {
    if (x >= from.x && x <= to.x) {
      const t = (x - from.x) / (to.x - from.x);
      const u = 1 - t;
      return u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * to.y;
    }
  }
  return null;
}
