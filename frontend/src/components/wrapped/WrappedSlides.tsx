import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Play, Share2, User } from "lucide-react";
import { AAvatar, SetGlyph, Trophy } from "../Brand";
import { Pips } from "../ManaPips";
import { ArenaRankIcon, parseArenaRank } from "../ArenaRankIcon";
import { guildLogoTransform, guildSvgUrl } from "../../data/guild-art";
import { localDay, type Tally, type WrappedStats } from "../../data/wrapped";
import { PLAYER_BASE, winPct } from "../../data/utils";
import type { PlayerIdentity, SetSummary } from "../../types/leaderboard";

export interface SetFinish {
  code: string;
  rank: number;
  score: number;
}

export interface WrappedContext {
  year: number;
  identity: PlayerIdentity;
  stats: WrappedStats;
  sets: SetSummary[];
  finishes: SetFinish[];
}

export interface WrappedSlide {
  id: string;
  tones: [string, string, string];
  render: (controls: { restart: () => void }) => ReactNode;
}

export function wrappedSlides(context: WrappedContext): WrappedSlide[] {
  const { stats } = context;
  const pairTones = toneTriplet(stats.pairs[0]?.key ?? "");
  const slides: WrappedSlide[] = [
    { id: "cover", tones: [GREEN, "#1b6dff", "#6d6cf5"], render: () => <CoverSlide context={context} /> },
    { id: "calendar", tones: ["#1b6dff", GREEN, "#22d4c0"], render: () => <CalendarSlide context={context} /> },
    { id: "trophies", tones: [GOLD, "#ff9d42", "#ff5e5e"], render: () => <TrophySlide stats={stats} /> },
    { id: "sets", tones: ["#ff2cdf", "#6d6cf5", "#00e5ff"], render: () => <SetsSlide context={context} /> },
  ];
  if (stats.pairs.length > 0) {
    slides.push({ id: "colors", tones: pairTones, render: () => <ColorsSlide stats={stats} /> });
  }
  slides.push({ id: "formats", tones: ["#a98eff", "#ff2cdf", "#4aa8ff"], render: () => <FormatsSlide stats={stats} /> });
  if (stats.peakRank) {
    slides.push({ id: "ranks", tones: ["#22d4c0", "#a98eff", "#ff79c6"], render: () => <RanksSlide stats={stats} /> });
  }
  if (stats.busiestHour !== null) {
    slides.push({ id: "clock", tones: ["#6d6cf5", "#00e5ff", "#1b1f6b"], render: () => <ClockSlide stats={stats} /> });
  }
  if (stats.bestDay) {
    slides.push({ id: "best-day", tones: [GOLD, GREEN, "#ff9d42"], render: () => <BestDaySlide stats={stats} /> });
  }
  slides.push({
    id: "summary",
    tones: [pairTones[0], GREEN, pairTones[1]],
    render: ({ restart }) => <SummarySlide context={context} restart={restart} />,
  });
  return slides;
}

const GREEN = "#2ee85c";
const GOLD = "#ffc63a";
const MANA_TONES: Record<string, string> = {
  W: "#f3e3a6",
  U: "#3d8bff",
  B: "#9b6bff",
  R: "#ff4f4f",
  G: "#2ee85c",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toneTriplet(pair: string): [string, string, string] {
  const first = MANA_TONES[pair[0]] ?? GREEN;
  const second = MANA_TONES[pair[1]] ?? first;
  return [first, second, first];
}

function Split({ copy, visual, foot }: { copy: ReactNode; visual: ReactNode; foot?: ReactNode }) {
  return (
    <div className="flex-1 flex flex-col justify-center gap-5 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:content-center lg:gap-x-[6%] lg:gap-y-8">
      <div className="flex flex-col gap-5 lg:col-start-1 lg:row-start-1 lg:self-end">{copy}</div>
      <div className="flex flex-col gap-3 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-center">{visual}</div>
      {foot && <div className="mt-auto lg:mt-0 lg:col-start-1 lg:row-start-2 lg:self-start">{foot}</div>}
    </div>
  );
}

function CoverSlide({ context }: { context: WrappedContext }) {
  const { identity, stats, year } = context;
  const glyphs = byEventsDesc(stats.sets).slice(0, 7);
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-8 lg:gap-10">
      <div className="relative flex items-center justify-center">
        <div className="w-ring absolute w-52 h-52 lg:w-80 lg:h-80 rounded-full border-2 border-white/40" />
        <div className="w-ring absolute w-52 h-52 lg:w-80 lg:h-80 rounded-full border-2 border-white/30" style={delay(1200)} />
        <div className="w-spin-in font-num font-bold text-[120px] lg:text-[200px] leading-none drop-shadow-[0_0_40px_rgba(255,255,255,0.35)]">
          {year}
        </div>
      </div>
      <div className="w-rise font-display text-[56px] lg:text-[72px] leading-none tracking-[0.12em]" style={delay(600)}>
        WRAPPED
      </div>
      <div className="flex items-center justify-center gap-3 lg:gap-5 flex-wrap">
        {glyphs.map((set, i) => (
          <span key={set.key} className="w-pop" style={delay(900 + i * 110)}>
            <SetGlyph code={set.key} size={30} className="text-white lg:text-[40px]" />
          </span>
        ))}
      </div>
      <div className="w-rise flex items-center gap-3" style={delay(1700)}>
        <AAvatar displayName={identity.displayName} avatarUrl={identity.avatarUrl} size={44} />
        <span className="text-[18px] lg:text-[22px] font-semibold">{identity.displayName}</span>
      </div>
      <div className="w-fade absolute bottom-10 inset-x-0 text-center" style={delay(2400)}>
        <span className="w-hint inline-block text-[13px] text-subtle">Tap to continue</span>
      </div>
    </div>
  );
}

function CalendarSlide({ context }: { context: WrappedContext }) {
  const { stats, year } = context;
  const events = useCountUp(stats.events, 1400, 300);
  return (
    <Split
      copy={
        <>
          <Eyebrow>You played</Eyebrow>
          <div className="flex flex-col">
            <BigNumber className="text-[100px] lg:text-[150px]">{events}</BigNumber>
            <div className="w-rise text-[20px] lg:text-[24px] text-subtle -mt-1" style={delay(500)}>
              events in {year}
            </div>
          </div>
        </>
      }
      visual={<YearCalendar stats={stats} year={year} />}
      foot={
        <div className="grid grid-cols-2 gap-3">
          <StatTile label="Match record" value={`${stats.matchWins}–${stats.matchLosses}`} delayMs={2300} />
          <StatTile label="Match win rate" value={`${winPct(stats.matchWins, stats.matchLosses)}%`} delayMs={2450} />
        </div>
      }
    />
  );
}

function YearCalendar({ stats, year }: { stats: WrappedStats; year: number }) {
  const busiest = useMemo(() => {
    let max = 1;
    for (const day of stats.days.values()) {
      max = Math.max(max, day.events);
    }
    return max;
  }, [stats.days]);
  const today = localDay(new Date().toISOString());
  return (
    <div className="flex flex-col gap-[3px] lg:gap-1">
      {MONTHS.map((label, month) => {
        const length = new Date(year, month + 1, 0).getDate();
        return (
          <div key={label} className="flex items-center gap-2 lg:gap-3">
            <span className="w-7 lg:w-9 shrink-0 text-[11px] lg:text-[13px] text-subtle">{label}</span>
            <div className="flex-1 grid gap-[2px] lg:gap-1" style={{ gridTemplateColumns: "repeat(31, minmax(0, 1fr))" }}>
              {Array.from({ length }, (_, i) => {
                const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
                const day = stats.days.get(key);
                return (
                  <div
                    key={key}
                    className="w-cell aspect-square rounded-[2px] lg:rounded-[3px]"
                    style={{ ...dayStyle(day?.events ?? 0, day?.trophies ?? 0, busiest, key > today), ...delay(500 + month * 110 + i * 14) }}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
      <div className="w-fade flex items-center gap-4 mt-2 text-[12px] lg:text-[13px] text-subtle" style={delay(2000)}>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-green" /> Played
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-gold" /> Won a trophy
        </span>
      </div>
    </div>
  );
}

function dayStyle(events: number, trophies: number, busiest: number, future: boolean): CSSProperties {
  if (future) {
    return { backgroundColor: "rgba(255,255,255,0.04)" };
  }
  if (trophies > 0) {
    return { backgroundColor: GOLD, opacity: 0.55 + 0.45 * Math.min(1, trophies / 3), boxShadow: "0 0 6px rgba(255,198,58,0.6)" };
  }
  if (events > 0) {
    return { backgroundColor: GREEN, opacity: 0.3 + 0.7 * (events / busiest) };
  }
  return { backgroundColor: "rgba(255,255,255,0.1)" };
}

function TrophySlide({ stats }: { stats: WrappedStats }) {
  const trophies = useCountUp(stats.trophies, 1600, 400);
  return (
    <>
      <TrophyRain count={Math.min(stats.trophies, 40)} />
      <Split
        copy={<Eyebrow>Trophies won</Eyebrow>}
        visual={
          <div className="flex flex-col items-center justify-center gap-2 lg:flex-row lg:gap-10">
            <div className="w-pop text-gold drop-shadow-[0_0_30px_rgba(255,198,58,0.6)]" style={delay(150)}>
              <Trophy size={96} className="lg:w-[150px] lg:h-[150px]" />
            </div>
            <BigNumber className="text-[140px] lg:text-[220px] text-gold">{trophies}</BigNumber>
          </div>
        }
        foot={
          <div className="grid grid-cols-2 gap-3">
            <StatTile
              label="Trophy rate"
              value={`${winPct(stats.trophies, stats.events - stats.trophies, 0)}%`}
              delayMs={1600}
            />
            <StatTile label="Longest trophy streak" value={`${stats.trophyStreak} in a row`} delayMs={1750} />
            {stats.podEvents > 0 && (
              <StatTile
                label="Pod drafts"
                value={`${stats.podEvents}`}
                note={stats.podTrophies > 0 ? `${stats.podTrophies} won` : undefined}
                delayMs={1900}
                wide
              />
            )}
          </div>
        }
      />
    </>
  );
}

function TrophyRain({ count }: { count: number }) {
  const drops = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: `${(i * 37) % 100}%`,
        size: 14 + ((i * 7) % 18),
        duration: 3200 + ((i * 523) % 2600),
        delayMs: 600 + ((i * 311) % 3000),
        spin: `${i % 2 === 0 ? 1 : -1}${200 + ((i * 47) % 300)}deg`,
      })),
    [count],
  );
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
      {drops.map((drop, i) => (
        <div
          key={i}
          className="w-fall absolute top-0 text-gold/70"
          style={{
            left: drop.left,
            animationDuration: `${drop.duration}ms`,
            animationDelay: `${drop.delayMs}ms`,
            ["--w-spin" as string]: drop.spin,
          }}
        >
          <Trophy size={drop.size} />
        </div>
      ))}
    </div>
  );
}

function SetsSlide({ context }: { context: WrappedContext }) {
  const { stats, sets, finishes } = context;
  const shown = byEventsDesc(stats.sets).slice(0, 6);
  const best = bestFinish(finishes);
  const bestSet = best ? sets.find((s) => s.code === best.code) : undefined;
  return (
    <Split
      copy={
        <>
          <Eyebrow>Your sets</Eyebrow>
          <Headline>
            {stats.sets.length} {stats.sets.length === 1 ? "SET" : "SETS"}
          </Headline>
        </>
      }
      visual={shown.map((tally, i) => {
        const finish = finishes.find((f) => f.code === tally.key);
        return (
          <BarRow
            key={tally.key}
            label={
              <span className="flex items-center gap-2">
                <SetGlyph code={tally.key} size={20} />
                <span className="font-num text-[13px] text-subtle">{tally.key}</span>
              </span>
            }
            value={tally.events}
            max={shown[0].events}
            note={`${tally.trophies}`}
            tone={i === 0 ? "#ff2cdf" : "#6d6cf5"}
            badge={finish ? `#${finish.rank}` : undefined}
            delayMs={600 + i * 140}
          />
        );
      })}
      foot={
        best && (
          <div
            className="w-rise rounded-2xl bg-black/30 border border-white/10 p-4 flex items-center gap-4"
            style={delay(1700)}
          >
            <SetGlyph code={best.code} size={44} />
            <div className="flex flex-col">
              <span className="text-[13px] text-subtle">Best leaderboard finish</span>
              <span className="text-[17px]">
                <span className="font-num font-bold text-green text-[26px] mr-2">#{best.rank}</span>
                {bestSet?.name ?? best.code}
              </span>
            </div>
          </div>
        )
      }
    />
  );
}

function bestFinish(finishes: SetFinish[]): SetFinish | null {
  let best: SetFinish | null = null;
  for (const finish of finishes) {
    if (!best || finish.rank < best.rank) {
      best = finish;
    }
  }
  return best;
}

function byEventsDesc(tallies: Tally[]): Tally[] {
  return [...tallies].sort((a, b) => b.events - a.events);
}

function ColorsSlide({ stats }: { stats: WrappedStats }) {
  const top = stats.pairs[0];
  const shown = stats.pairs.slice(0, 5);
  const art = guildSvgUrl(top.key);
  const mostTrophies = mostTrophiedPair(stats);
  return (
    <Split
      copy={
        <>
          <Eyebrow>Your most-drafted colors</Eyebrow>
          <div className="flex items-center gap-5 lg:flex-col lg:items-start">
            <div className="w-spin-in relative w-28 h-28 lg:w-44 lg:h-44 shrink-0 flex items-center justify-center">
              {art ? (
                <img
                  src={art}
                  alt=""
                  className="w-full h-full object-contain"
                  style={{ transform: guildLogoTransform(top.key) }}
                />
              ) : (
                <Pips colors={top.key} size={48} />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <div className="w-rise" style={delay(500)}>
                <Pips colors={top.key} size={30} />
              </div>
              <div className="w-rise text-[16px] lg:text-[18px] text-subtle" style={delay(650)}>
                {top.events} events, {top.trophies} trophies
              </div>
            </div>
          </div>
        </>
      }
      visual={shown.map((tally, i) => (
        <BarRow
          key={tally.key}
          label={<Pips colors={tally.key} size={16} />}
          value={tally.events}
          max={shown[0].events}
          note={`${tally.trophies}`}
          tone={MANA_TONES[tally.key[0]] ?? GREEN}
          delayMs={900 + i * 140}
        />
      ))}
      foot={
        mostTrophies &&
        mostTrophies.key !== top.key && (
          <div className="w-rise text-[15px] text-subtle flex items-center gap-2 flex-wrap" style={delay(1900)}>
            Most trophies came from <Pips colors={mostTrophies.key} size={16} /> with {mostTrophies.trophies}
          </div>
        )
      }
    />
  );
}

function mostTrophiedPair(stats: WrappedStats) {
  let best = stats.pairs[0];
  for (const tally of stats.pairs) {
    if (tally.trophies > best.trophies) {
      best = tally;
    }
  }
  return best.trophies > 0 ? best : null;
}

function FormatsSlide({ stats }: { stats: WrappedStats }) {
  const shown = stats.buckets.slice(0, 6);
  const tones = ["#4aa8ff", "#ff2cdf", "#a98eff", "#22d4c0", "#ff9d42", GREEN];
  return (
    <Split
      copy={
        <>
          <Eyebrow>Where you played</Eyebrow>
          <Headline>{shown[0].key.toUpperCase()}</Headline>
          <div className="w-rise text-[16px] lg:text-[18px] text-subtle -mt-3" style={delay(400)}>
            {shown[0].events} of your {stats.events} events
          </div>
        </>
      }
      visual={
        <div className="flex flex-col gap-6">
          <div className="flex h-5 lg:h-8 w-full rounded-full overflow-hidden gap-[2px]">
            {shown.map((bucket, i) => (
              <div
                key={bucket.key}
                className="w-grow-x h-full"
                style={{ flexGrow: bucket.events, backgroundColor: tones[i], ...delay(700 + i * 120) }}
              />
            ))}
          </div>
          <div className="flex flex-col gap-3">
            {shown.map((bucket, i) => (
              <div
                key={bucket.key}
                className="w-rise flex items-center gap-3 text-[15px] lg:text-[17px]"
                style={delay(1100 + i * 120)}
              >
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: tones[i] }} />
                <span className="text-text">{bucket.key}</span>
                <span className="ml-auto font-num text-subtle">{bucket.events}</span>
                <span className="w-14 flex items-center justify-end gap-1 font-num text-gold">
                  {bucket.trophies}
                  <Trophy size={12} />
                </span>
              </div>
            ))}
          </div>
        </div>
      }
    />
  );
}

function RanksSlide({ stats }: { stats: WrappedStats }) {
  const peak = stats.peakRank!;
  let mythicMonths = 0;
  for (const point of stats.monthPeaks) {
    if (point?.rank.startsWith("Mythic")) {
      mythicMonths += 1;
    }
  }
  return (
    <Split
      copy={
        <>
          <Eyebrow>Your peak rank each month</Eyebrow>
          <div className="flex items-center gap-4">
            <div className="w-pop" style={delay(200)}>
              <ArenaRankIcon endRank={peak.rank} size={76} className="lg:!h-[110px]" />
            </div>
            <div className="flex flex-col">
              <span className="w-rise text-[14px] text-subtle" style={delay(350)}>
                Highest rank of the year
              </span>
              <Headline>{(parseArenaRank(peak.rank)?.label ?? peak.rank).toUpperCase()}</Headline>
            </div>
          </div>
        </>
      }
      visual={
        <div className="grid grid-cols-4 gap-2 lg:gap-3">
          {stats.monthPeaks.map((point, month) => (
            <div
              key={month}
              className={`w-pop rounded-xl px-1 py-2.5 lg:py-4 flex flex-col items-center gap-1.5 ${point ? "bg-white/[0.08]" : "bg-white/[0.03]"}`}
              style={delay(700 + month * 110)}
            >
              <span className="text-[12px] lg:text-[13px] text-subtle">{MONTHS[month]}</span>
              <div className="h-9 lg:h-12 flex items-center">
                {point ? (
                  <ArenaRankIcon endRank={point.rank} size={34} className="lg:!h-12" />
                ) : (
                  <span className="text-dim">–</span>
                )}
              </div>
            </div>
          ))}
        </div>
      }
      foot={
        mythicMonths > 0 && (
          <div className="w-rise text-[16px] lg:text-[18px] text-subtle" style={delay(2200)}>
            You reached Mythic in {mythicMonths} {mythicMonths === 1 ? "month" : "months"}
          </div>
        )
      }
    />
  );
}

function ClockSlide({ stats }: { stats: WrappedStats }) {
  const busiest = stats.busiestHour!;
  const max = Math.max(...stats.startHours);
  const size = 300;
  const center = size / 2;
  const inner = 58;
  const reach = 82;
  return (
    <Split
      copy={
        <>
          <Eyebrow>When you queued</Eyebrow>
          <Headline>{hourLabel(busiest).toUpperCase()}</Headline>
          <div className="w-rise text-[16px] lg:text-[18px] text-subtle -mt-2" style={delay(400)}>
            is when you started the most events
          </div>
        </>
      }
      visual={
        <div className="flex items-center justify-center">
          <svg viewBox={`0 0 ${size} ${size}`} className="w-full max-w-[320px] lg:max-w-[min(440px,58vh)] overflow-visible">
            <circle cx={center} cy={center} r={inner - 8} fill="none" stroke="rgba(255,255,255,0.15)" className="w-fade" />
            {stats.startHours.map((count, hour) => {
              const length = Math.max(3, (count / max) * reach);
              return (
                <g key={hour} transform={`rotate(${hour * 15} ${center} ${center})`}>
                  <rect
                    x={center - 4.5}
                    y={center - inner - length}
                    width={9}
                    height={length}
                    rx={4.5}
                    fill={hour === busiest ? "#00e5ff" : "rgba(255,255,255,0.55)"}
                    className="w-grow-y"
                    style={delay(600 + hour * 45)}
                  />
                </g>
              );
            })}
            {[0, 6, 12, 18].map((hour) => {
              const angle = (hour * 15 * Math.PI) / 180;
              const r = inner - 22;
              return (
                <text
                  key={hour}
                  x={center + Math.sin(angle) * r}
                  y={center - Math.cos(angle) * r + 4}
                  textAnchor="middle"
                  fontSize={12}
                  fill="rgba(255,255,255,0.6)"
                  className="w-fade"
                  style={delay(1600)}
                >
                  {hourLabel(hour)}
                </text>
              );
            })}
          </svg>
        </div>
      }
    />
  );
}

function BestDaySlide({ stats }: { stats: WrappedStats }) {
  const best = stats.bestDay!;
  const trophies = useCountUp(best.trophies, 1000, 900);
  return (
    <Split
      copy={
        <>
          <Eyebrow>Your best day</Eyebrow>
          <div className="w-spin-in font-display text-[88px] lg:text-[120px] leading-[0.95] tracking-[0.03em]">
            {dayLabel(best.day).toUpperCase()}
          </div>
          <div className="w-rise text-[18px] lg:text-[22px] text-subtle" style={delay(500)}>
            {weekdayLabel(best.day)}
          </div>
        </>
      }
      visual={
        <>
          <div className="flex items-baseline gap-3">
            <BigNumber className="text-[96px] lg:text-[160px] text-gold">{trophies}</BigNumber>
            <span className="w-rise text-[20px] lg:text-[24px] text-subtle" style={delay(900)}>
              {best.trophies === 1 ? "trophy" : "trophies"} from {best.events} events
            </span>
          </div>
          <div className="flex gap-2 flex-wrap">
            {Array.from({ length: Math.min(best.trophies, 16) }, (_, i) => (
              <span key={i} className="w-pop text-gold" style={delay(1100 + i * 90)}>
                <Trophy size={26} className="lg:w-9 lg:h-9" />
              </span>
            ))}
          </div>
        </>
      }
    />
  );
}

function SummarySlide({ context, restart }: { context: WrappedContext; restart: () => void }) {
  const { identity, stats, year, finishes } = context;
  const [copied, setCopied] = useState(false);
  const topPair = stats.pairs[0]?.key;
  const best = bestFinish(finishes);
  const share = async () => {
    const url = window.location.href;
    if (navigator.share) {
      await navigator.share({ title: `${identity.displayName} ${year} Wrapped`, url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
  };
  return (
    <Split
      copy={
        <div className="w-rise flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <AAvatar displayName={identity.displayName} avatarUrl={identity.avatarUrl} size={48} />
            <div className="flex flex-col min-w-0">
              <span className="text-[18px] lg:text-[22px] font-semibold truncate">{identity.displayName}</span>
              <span className="text-[13px] lg:text-[15px] text-subtle">{year} Wrapped</span>
            </div>
          </div>
          <div className="flex items-end gap-3 lg:flex-col lg:items-start lg:gap-1">
            <span
              className="w-pop font-num font-bold text-[84px] lg:text-[150px] leading-[0.85] text-gold"
              style={delay(300)}
            >
              {stats.trophies}
            </span>
            <span className="pb-1 text-[16px] lg:text-[20px] text-subtle">trophies in {stats.events} events</span>
          </div>
        </div>
      }
      visual={
        <div className="grid grid-cols-3 gap-2 lg:gap-3">
          <SummaryTile label="Win rate" delayMs={500}>
            {winPct(stats.matchWins, stats.matchLosses, 0)}%
          </SummaryTile>
          <SummaryTile label="Sets" delayMs={580}>
            {stats.sets.length}
          </SummaryTile>
          <SummaryTile label="Best streak" delayMs={660}>
            {stats.trophyStreak}
          </SummaryTile>
          <SummaryTile label="Top colors" delayMs={740}>
            {topPair ? <Pips colors={topPair} size={18} /> : "–"}
          </SummaryTile>
          <SummaryTile label="Peak rank" delayMs={820}>
            {stats.peakRank ? <ArenaRankIcon endRank={stats.peakRank.rank} size={30} className="lg:!h-11" /> : "–"}
          </SummaryTile>
          <SummaryTile label="Best finish" delayMs={900}>
            {best ? (
              <span className="flex items-center gap-1">
                <span className="text-green">#{best.rank}</span>
                <SetGlyph code={best.code} size={16} />
              </span>
            ) : (
              "–"
            )}
          </SummaryTile>
        </div>
      }
      foot={
        <div className="w-rise flex flex-col gap-3" style={delay(1100)}>
          <button
            type="button"
            onClick={share}
            {...STOP_TAP}
            className="h-12 rounded-full bg-green text-black font-semibold text-[15px] flex items-center justify-center gap-2"
          >
            <Share2 size={18} />
            {copied ? "Link copied" : "Share"}
          </button>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={restart}
              {...STOP_TAP}
              className="h-11 rounded-full border border-white/25 text-[14px] flex items-center justify-center gap-2"
            >
              <Play size={16} />
              Replay
            </button>
            <Link
              to={`${PLAYER_BASE}/${identity.slug}`}
              {...STOP_TAP}
              className="h-11 rounded-full border border-white/25 text-[14px] text-text flex items-center justify-center gap-2 no-underline"
            >
              <User size={16} />
              Profile
            </Link>
          </div>
        </div>
      }
    />
  );
}

const STOP_TAP = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
};

function SummaryTile({ label, delayMs, children }: { label: string; delayMs: number; children: ReactNode }) {
  return (
    <div
      className="w-pop rounded-xl bg-white/[0.06] px-2 py-3 lg:py-6 flex flex-col items-center gap-1.5 lg:gap-3"
      style={delay(delayMs)}
    >
      <div className="h-8 lg:h-12 flex items-center font-num text-[22px] lg:text-[34px] leading-none">{children}</div>
      <span className="text-[12px] lg:text-[14px] text-subtle">{label}</span>
    </div>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <div className="w-rise text-[15px] lg:text-[18px] font-semibold text-subtle">{children}</div>;
}

function Headline({ children }: { children: ReactNode }) {
  return (
    <div
      className="w-rise font-display text-[44px] lg:text-[72px] leading-[1.05] tracking-[0.04em]"
      style={delay(250)}
    >
      {children}
    </div>
  );
}

function BigNumber({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`w-pop font-num font-bold leading-[0.9] ${className ?? ""}`}>{children}</div>;
}

function StatTile({
  label,
  value,
  note,
  delayMs,
  wide = false,
}: {
  label: string;
  value: string;
  note?: string;
  delayMs: number;
  wide?: boolean;
}) {
  return (
    <div
      className={`w-rise rounded-2xl bg-black/30 border border-white/10 px-4 py-3 flex flex-col gap-1 ${wide ? "col-span-2" : ""}`}
      style={delay(delayMs)}
    >
      <span className="text-[13px] lg:text-[14px] text-subtle">{label}</span>
      <span className="font-num text-[24px] lg:text-[28px] leading-none">
        {value}
        {note && <span className="text-[14px] text-gold ml-2">{note}</span>}
      </span>
    </div>
  );
}

function BarRow({
  label,
  value,
  max,
  note,
  tone,
  badge,
  delayMs,
}: {
  label: ReactNode;
  value: number;
  max: number;
  note: string;
  tone: string;
  badge?: string;
  delayMs: number;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-16 shrink-0">{label}</div>
      <div className="flex-1 h-7 lg:h-9 rounded-md bg-white/[0.06] overflow-hidden">
        <div
          className="w-grow-x h-full rounded-md flex items-center justify-end pr-2 font-num text-[13px] lg:text-[15px] text-black font-semibold"
          style={{ width: `${Math.max(10, (value / max) * 100)}%`, backgroundColor: tone, ...delay(delayMs) }}
        >
          {value}
        </div>
      </div>
      {badge !== undefined && <span className="w-11 text-right font-num text-[14px] lg:text-[16px] text-green">{badge}</span>}
      <span className="w-10 flex items-center justify-end gap-1 font-num text-[14px] lg:text-[16px] text-gold">
        {note}
        <Trophy size={12} />
      </span>
    </div>
  );
}

function useCountUp(target: number, durationMs: number, delayMs: number): string {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now() + delayMs;
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / durationMs));
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(target * eased));
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs, delayMs]);
  return value.toLocaleString("en-US");
}

function delay(ms: number): CSSProperties {
  return { animationDelay: `${Math.round(ms)}ms` };
}

function dayLabel(day: string): string {
  return parseDay(day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function weekdayLabel(day: string): string {
  return parseDay(day).toLocaleDateString("en-US", { weekday: "long" });
}

function parseDay(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

function hourLabel(hour: number): string {
  const suffix = hour < 12 ? "AM" : "PM";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve} ${suffix}`;
}
