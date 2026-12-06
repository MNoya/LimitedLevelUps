import type { ReactNode } from "react";
import { SetGlyph } from "../Brand";
import { Pips } from "../ManaPips";
import { colorsOf } from "../../data/utils";
import { eventRecordLabel } from "../../data/wrapped";
import type { PlayerDraftEvent } from "../../types/leaderboard";
import type { WrappedContext } from "./context";
import { EventLink } from "./detail";
import { firstTrophyOf } from "./extraSlides";
import { firstDraftOf } from "./firstsSlides";
import { GLASS_BOX, GlassLabel, Unit } from "./panels";
import { CONTENT_START_MS, SideStage, Stage, dayLabel, delay, useWideFrame } from "./parts";
import { HeroTitle } from "./revisedSlides";

const DAY_MS = 86400000;
const CALENDAR_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

export function FirstsSlide({ context }: { context: WrappedContext }) {
  const first = firstDraftOf(context)!;
  const trophy = firstTrophyOf(context);
  const firstAt = first.startedAt!;
  const trophyAt = trophy ? (trophy.finishedAt ?? trophy.startedAt)! : null;
  const months = calendarMonths(firstAt, trophyAt);
  const rowsMs = CONTENT_START_MS + months.length * 500 + 300;
  const fastest = fastestTrophyOf(context);
  const player = context.identity.displayName;
  const wide = useWideFrame();
  const title =
    trophy && trophyAt ? (
      <EventLink event={trophy} player={player} className="relative isolate flex flex-col items-center">
        <span className="w-sunburst" style={delay(200)} />
        <HeroTitle
          eyebrow="First Trophy"
          lead={<SetGlyph code={trophy.setCode} size={64} className="w-sunrise text-[#ffc861]" />}
          value={<span className="w-sunrise">{dayLabel(trophyAt).toUpperCase()}</span>}
          label={<RecordWithPips event={trophy} pipSize={24} />}
        />
      </EventLink>
    ) : (
      <HeroTitle eyebrow="First event" value={dayLabel(firstAt).toUpperCase()} />
    );
  const calendars = (
    <div
      className={`w-full grid gap-4 ${months.length === 2 ? "grid-cols-2" : `grid-cols-1 mx-auto ${wide ? "max-w-[380px]" : "max-w-[300px]"}`}`}
    >
      {months.map((month, i) => (
        <MonthCalendar
          key={month.getTime()}
          month={month}
          firstAt={firstAt}
          trophyAt={trophyAt}
          delayMs={CONTENT_START_MS + i * 500}
        />
      ))}
    </div>
  );
  const rows = (
    <div className="w-full max-w-[320px] mx-auto flex flex-col gap-3">
      {trophy && trophy.eventId !== first.eventId && (
        <EventRow event={first} player={player} label="First event" at={firstAt} delayMs={rowsMs} />
      )}
      {fastest && (
        <EventRow
          event={fastest.event}
          player={player}
          label="Fastest Trophy"
          value={elapsedLabel(fastest.ms)}
          note="after set release"
          at={fastest.event.finishedAt!}
          delayMs={rowsMs + 100}
        />
      )}
    </div>
  );
  if (wide) {
    return (
      <SideStage
        title={
          <>
            {title}
            <div className="mt-10 w-full">{rows}</div>
          </>
        }
      >
        {calendars}
      </SideStage>
    );
  }
  return (
    <Stage roomy title={title}>
      {calendars}
      {rows}
    </Stage>
  );
}

function MonthCalendar({
  month,
  firstAt,
  trophyAt,
  delayMs,
}: {
  month: Date;
  firstAt: string;
  trophyAt: string | null;
  delayMs: number;
}) {
  const firstKey = dayKey(new Date(firstAt));
  const trophyKey = trophyAt ? dayKey(new Date(trophyAt)) : null;
  const start = startOfDay(new Date(firstAt));
  const end = trophyAt ? startOfDay(new Date(trophyAt)) : start;
  const lead = (month.getDay() + 6) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return (
    <div className="w-rise flex flex-col gap-1.5" style={delay(delayMs)}>
      <span className="font-display uppercase tracking-[0.24em] text-[13px] text-subtle text-left">
        {month.toLocaleDateString("en-US", { month: "long" })}
      </span>
      <div className="grid grid-cols-7 gap-[3px]">
        {CALENDAR_LETTERS.map((letter, i) => (
          <span key={i} className="font-display text-[11px] leading-none text-muted text-center pb-1">
            {letter}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {Array.from({ length }, (_, i) => {
          const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
          const key = dayKey(date);
          const time = date.getTime();
          const inSpan = time >= start && time <= end;
          const isFirst = key === firstKey;
          const isTrophy = key === trophyKey;
          const order = Math.max(0, Math.round((time - start) / DAY_MS));
          return (
            <span
              key={key}
              className={`relative aspect-square flex items-center justify-center font-display text-[14px] leading-none ${
                isTrophy
                  ? "bg-[var(--w-gold)] text-black"
                  : isFirst
                    ? "bg-[var(--w-num)] text-black"
                    : inSpan
                      ? "bg-white/[0.08] text-[var(--w-num)]"
                      : "text-white/30"
              } ${isFirst || isTrophy || inSpan ? "w-cell" : ""}`}
              style={isFirst || isTrophy || inSpan ? delay(delayMs + 200 + Math.min(order, 40) * 30) : undefined}
            >
              {i + 1}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function EventRow({
  event,
  player,
  label,
  value,
  note,
  at,
  delayMs,
}: {
  event: PlayerDraftEvent;
  player: string;
  label: string;
  value?: ReactNode;
  note?: string;
  at: string;
  delayMs: number;
}) {
  return (
    <EventLink
      event={event}
      player={player}
      className={`w-rise ${GLASS_BOX} px-4 py-3 grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 text-left`}
      style={delay(delayMs)}
    >
      <SetGlyph code={event.setCode} size={28} className="text-[var(--w-num)]" />
      <span className="flex flex-col gap-1.5 min-w-0">
        <GlassLabel>{label}</GlassLabel>
        <span className="flex items-baseline gap-2">
          <span className="font-display text-[26px] leading-none text-[var(--w-num)] whitespace-nowrap">
            {value ? value : <RecordWithPips event={event} pipSize={15} />}
          </span>
          {note && (
            <span className="font-display uppercase tracking-[0.06em] text-[14px] leading-none text-white/60 whitespace-nowrap">
              {note}
            </span>
          )}
        </span>
      </span>
      <span className="font-display uppercase tracking-[0.06em] text-[20px] leading-none text-white/75 whitespace-nowrap">
        {dayLabel(at)}
      </span>
    </EventLink>
  );
}

function RecordWithPips({ event, pipSize }: { event: PlayerDraftEvent; pipSize: number }) {
  const pair = colorsOf(event.colors);
  return (
    <span className="inline-flex items-center gap-2">
      {eventRecordLabel(event)}
      {pair && <Pips colors={pair} size={pipSize} />}
    </span>
  );
}

interface FastestTrophy {
  event: PlayerDraftEvent;
  ms: number;
}

function fastestTrophyOf(context: WrappedContext): FastestTrophy | null {
  let fastest: FastestTrophy | null = null;
  for (const set of context.seasonSets) {
    const release = noonEasternOf(set.startDate.slice(0, 10));
    for (const event of context.events) {
      if (event.setCode !== set.code || !event.isTrophy || !event.finishedAt) {
        continue;
      }
      const ms = Date.parse(event.finishedAt) - release;
      if (ms >= 0 && (!fastest || ms < fastest.ms)) {
        fastest = { event, ms };
      }
    }
  }
  return fastest;
}

function noonEasternOf(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  const daylightNoon = Date.UTC(year, month - 1, date, 16);
  const easternHour = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    hour12: false,
  }).format(daylightNoon);
  return Number(easternHour) === 12 ? daylightNoon : daylightNoon + 3600000;
}

function elapsedLabel(ms: number): ReactNode {
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    return (
      <>
        {hours} <Unit>HOURS</Unit>
      </>
    );
  }
  if (hours === 0) {
    return (
      <>
        {minutes}
        <Unit>M</Unit>
      </>
    );
  }
  return (
    <>
      {hours}
      <Unit>H</Unit> {minutes % 60}
      <Unit>M</Unit>
    </>
  );
}

function calendarMonths(firstAt: string, trophyAt: string | null): Date[] {
  const first = new Date(firstAt);
  const months = [new Date(first.getFullYear(), first.getMonth(), 1)];
  if (trophyAt) {
    const trophy = new Date(trophyAt);
    const last = new Date(trophy.getFullYear(), trophy.getMonth(), 1);
    if (last.getTime() !== months[0].getTime()) {
      months.push(last);
    }
  }
  return months;
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
