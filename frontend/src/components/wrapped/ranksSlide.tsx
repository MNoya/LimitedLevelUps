import type { ReactNode } from "react";
import { ArenaRankIcon, parseArenaRank } from "../ArenaRankIcon";
import { RANK_TIERS, type RankPoint } from "../../data/wrapped";
import type { WrappedContext } from "./context";
import { Tappable, inMonth } from "./detail";
import { CONTENT_START_MS, MONTHS, SideStage, Stage, dayLabel, delay, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";

export function RanksSlide({ context }: { context: WrappedContext }) {
  const wide = useWideFrame();
  const peak = context.stats.peakRank!;
  const lastMonth = context.year === new Date().getFullYear() ? new Date().getMonth() : 11;
  const months = context.stats.monthPeaks.slice(0, lastMonth + 1);
  let peakMonths = 0;
  for (const point of months) {
    if (point && point.step === peak.step) {
      peakMonths += 1;
    }
  }
  const badge = (
    <span className="block" style={{ filter: `drop-shadow(0 0 10px ${TIER_TONES[tierOf(peak.rank)]}66)` }}>
      <ArenaRankIcon endRank={peak.rank} size={wide ? 104 : 60} />
    </span>
  );
  const title = (
    <>
      {wide && <span className="w-rise mb-3">{badge}</span>}
      <HeroTitle
        eyebrow="Highest rank"
        lead={wide ? undefined : badge}
        value={(parseArenaRank(peak.rank)?.label ?? peak.rank).toUpperCase().replace(" ", NBSP)}
      />
      <span
        className="w-rise mt-4 font-display uppercase tracking-[0.1em] text-[20px] lg:text-[26px] leading-none text-white/75"
        style={delay(350)}
      >
        {peakMonths >= REPEAT_PEAK_MONTHS ? `${peakMonths} times this year` : `Reached ${dayLabel(peak.at)}`}
      </span>
    </>
  );
  const visual = <IconCalendar months={months} peak={peak} wide={wide} />;
  if (wide) {
    return (
      <SideStage title={title} titleWidth="38%">
        {visual}
      </SideStage>
    );
  }
  return (
    <Stage roomy title={title}>
      {visual}
    </Stage>
  );
}

const REPEAT_PEAK_MONTHS = 2;
const NBSP = "\u00a0";
const TIER_TONES = ["#a8754f", "#9aa6b5", "#d8ae4c", "#57b7ad", "#8794ee", "#e2733f"];

interface ChartProps {
  months: (RankPoint | null)[];
  peak: RankPoint;
  wide: boolean;
}

function IconCalendar({ months, peak, wide }: ChartProps) {
  const columns = wide ? 6 : 4;
  return (
    <div
      className={`w-full grid ${wide ? "gap-x-4 gap-y-7 max-w-[640px] mx-auto" : "gap-x-2 gap-y-5"}`}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {months.map((point, month) => {
        const cellMs = CONTENT_START_MS + month * 70;
        const isPeak = point !== null && point.step === peak.step;
        const body = (
          <>
            <span className={`flex items-center justify-center ${wide ? "h-[72px]" : "h-[56px]"}`}>
              {point ? (
                <span className="w-pop" style={delay(cellMs)}>
                  <ArenaRankIcon endRank={point.rank} size={wide ? (isPeak ? 72 : 60) : isPeak ? 56 : 46} />
                </span>
              ) : (
                <span
                  className={`w-fade rounded-full border-2 border-dashed border-white/15 ${wide ? "w-[48px] h-[48px]" : "w-[38px] h-[38px]"}`}
                  style={delay(cellMs)}
                />
              )}
            </span>
            <MonthName month={month} active={point !== null} delayMs={cellMs} />
          </>
        );
        return point ? (
          <Tappable
            key={month}
            detail={{ title: MONTHS[month].toUpperCase(), filter: inMonth(month) }}
            className="flex flex-col items-center gap-1.5"
            style={delay(cellMs)}
          >
            {body}
          </Tappable>
        ) : (
          <div key={month} className="flex flex-col items-center gap-1.5">
            {body}
          </div>
        );
      })}
    </div>
  );
}

function MonthName({ month, active, delayMs }: { month: number; active: boolean; delayMs: number }): ReactNode {
  return (
    <span
      className={`w-fade font-display uppercase tracking-[0.1em] text-[13px] lg:text-[15px] leading-none ${active ? "text-white/75" : "text-white/30"}`}
      style={delay(delayMs)}
    >
      {MONTHS[month]}
    </span>
  );
}

function tierOf(rank: string): number {
  return RANK_TIERS.indexOf(rank.split("-")[0] as (typeof RANK_TIERS)[number]);
}
