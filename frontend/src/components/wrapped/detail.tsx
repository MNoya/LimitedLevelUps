import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { ExternalLink, X } from "lucide-react";
import { openDiscordInApp } from "../../lib/discord-link";
import { Trophy } from "../Brand";
import { Pips } from "../ManaPips";
import { colorsOf, prettyFormat, winPct } from "../../data/utils";
import { eventRecordLabel, formatBucketOf, localDay } from "../../data/wrapped";
import type { PlayerDraftEvent } from "../../types/leaderboard";
import { GLASS_BOX } from "./panels";
import { STOP_TAP, SetLogo, dayLabel, setLogoSrc, useArmed, useWideFrame } from "./parts";
import { MANA_TONES } from "./revisedSlides";
import { SET_TONES } from "./timeline";

export type DetailFacet = "formats" | "sets" | "colors" | "events";

export interface DetailRequest {
  title: ReactNode;
  filter: (event: PlayerDraftEvent) => boolean;
  hide?: DetailFacet[];
  extra?: ReactNode;
}

interface DetailControls {
  open: (request: DetailRequest) => void;
}

const DetailContext = createContext<DetailControls>({ open: () => undefined });

export const DetailProvider = DetailContext.Provider;

export function useDetail(): DetailControls {
  return useContext(DetailContext);
}

const TAPPABLE_CLASS =
  "cursor-pointer transition-[transform,filter] duration-150 ease-out active:scale-[0.97] [@media(hover:hover)]:hover:scale-[1.04] [@media(hover:hover)]:hover:brightness-125";

export function Tappable({
  detail,
  className,
  style,
  children,
}: {
  detail: DetailRequest;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { open } = useContext(DetailContext);
  const armed = useArmed(style);
  return (
    <div
      role="button"
      tabIndex={0}
      {...STOP_TAP}
      onClick={(e) => {
        e.stopPropagation();
        open(detail);
      }}
      onKeyDown={(e) => e.key === "Enter" && open(detail)}
      className={`${TAPPABLE_CLASS} ${armed ? "" : "pointer-events-none"} ${className ?? ""}`}
      style={style}
    >
      {children}
    </div>
  );
}

export function EventLink({
  event,
  player,
  className,
  style,
  children,
}: {
  event: PlayerDraftEvent;
  player: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const armed = useArmed(style);
  const href = eventHref(event, player);
  if (!href) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      {...STOP_TAP}
      onClick={(e) => {
        e.stopPropagation();
        openDiscordInApp(e, href);
      }}
      className={`${TAPPABLE_CLASS} ${armed ? "" : "pointer-events-none"} ${className ?? ""}`}
      style={style}
    >
      {children}
    </a>
  );
}

function eventHref(event: PlayerDraftEvent, player: string): string | null {
  if (event.podEventSlug) {
    return `/pods/${event.podEventSlug}?player=${encodeURIComponent(player)}`;
  }
  return event.externalUrl ?? null;
}

export function DetailSheet({
  request,
  events,
  onClose,
}: {
  request: DetailRequest;
  events: PlayerDraftEvent[];
  onClose: () => void;
}) {
  const wide = useWideFrame();
  const matching = events.filter(request.filter);
  let wins = 0;
  let losses = 0;
  let trophies = 0;
  for (const event of matching) {
    wins += event.wins;
    losses += event.losses;
    trophies += event.isTrophy ? 1 : 0;
  }
  const hidden = new Set(request.hide ?? []);
  const listsEveryEvent = matching.length <= RUN_LIST_LIMIT;
  const runs = matching
    .filter((event) => listsEveryEvent || event.isTrophy)
    .sort((a, b) => (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""));
  return (
    <div className={`absolute inset-0 z-40 flex ${wide ? "justify-end" : "flex-col justify-end"}`} {...STOP_TAP}>
      <button
        type="button"
        aria-label="Close details"
        className="w-fade absolute inset-0 bg-black/65 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        className={`relative overflow-y-auto flex flex-col gap-5 text-left bg-[#0e1218] ${
          wide
            ? "w-sheet-side w-[44%] h-full border-l border-white/10 px-7 pt-6 pb-8"
            : "w-sheet-up max-h-[80%] border-t border-white/10 px-5 pt-5 pb-7"
        }`}
      >
        <span className="absolute inset-x-0 top-0 h-[3px] bg-[linear-gradient(90deg,#2f8a4f,#5fae62_40%,#d9b45f)]" />
        <div className="flex items-start gap-3">
          <div className="flex-1 font-display uppercase text-[30px] lg:text-[38px] leading-[0.9] tracking-[0.03em] text-white pt-[3px]">
            {request.title}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1.5 -mr-1.5 text-white/70 hover:text-white transition-colors"
          >
            <X size={22} />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <DetailStat label={matching.length === 1 ? "Event" : "Events"} value={`${matching.length}`} />
          <DetailStat label={trophies === 1 ? "Trophy" : "Trophies"} value={`${trophies}`} tone={GOLD} />
          <DetailStat
            label="Match wins"
            value={matching.length ? `${winPct(wins, losses, 0)}%` : "-"}
            note={`${wins}-${losses}`}
          />
        </div>
        {request.extra}
        {!hidden.has("formats") && (
          <Breakdown
            title="Formats"
            tallies={tallyOf(matching, formatBucketOf)}
            fill={(_, index) => FORMAT_FILLS[index % FORMAT_FILLS.length]}
          />
        )}
        {!hidden.has("sets") && (
          <Breakdown
            title="Sets"
            tallies={tallyOf(matching, (event) => event.setCode)}
            labelWidth="w-[150px]"
            label={(code) => (
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-[80px] shrink-0 flex items-center">
                  <SetLogo code={code} glyphSize={20} className="h-[22px] w-auto max-w-[80px]" />
                </span>
                <SetCode code={code} />
              </span>
            )}
            fill={(code) => solidFill(SET_TONES[code] ?? NEUTRAL_TONE)}
          />
        )}
        {!hidden.has("colors") && (
          <Breakdown
            title="Colors"
            tallies={tallyOf(matching, (event) => colorsOf(event.colors))}
            label={(pair) => <Pips colors={pair} size={17} />}
            fill={pairFill}
          />
        )}
        {!hidden.has("events") && runs.length > 0 && (
          <div className="flex flex-col">
            <SectionLabel>{listsEveryEvent ? "Events" : "Trophy runs"}</SectionLabel>
            <div className="mt-2 flex flex-col">
              {runs.slice(0, RUN_LIST_LIMIT).map((event) => (
                <EventRun key={event.eventId} event={event} markTrophy={listsEveryEvent} />
              ))}
            </div>
            {runs.length > RUN_LIST_LIMIT && (
              <span className="mt-2 text-[14px] text-white/70">And {runs.length - RUN_LIST_LIMIT} more</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const RUN_LIST_LIMIT = 12;
const GOLD = "#d9b45f";
const NEUTRAL_TONE = "#b8c0cc";
const FORMAT_FILLS = [
  "linear-gradient(90deg, #2f8a4f, #5fae62)",
  "linear-gradient(90deg, #8361bd, #ad86d6)",
  "linear-gradient(90deg, #c0541f, #e07c3c)",
  "linear-gradient(90deg, #9c7a2c, #d9b45f)",
  "linear-gradient(90deg, #2f6f9c, #5fb0ee)",
];

function solidFill(tone: string): string {
  return `linear-gradient(90deg, ${tone}cc, ${tone})`;
}

function pairFill(pair: string): string {
  const tones = [...pair].map((color) => MANA_TONES["WUBRG".indexOf(color)] ?? NEUTRAL_TONE);
  return tones.length > 1 ? `linear-gradient(90deg, ${tones.join(", ")})` : solidFill(tones[0] ?? NEUTRAL_TONE);
}

function DetailStat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className={`${GLASS_BOX} px-3 pt-2.5 pb-2 flex flex-col gap-1`}>
      <span className="font-display uppercase tracking-[0.12em] text-[14px] leading-none text-white/80">{label}</span>
      <span className="font-display text-[32px] leading-[0.9] pt-[3px]" style={{ color: tone ?? "#ffffff" }}>
        {value}
      </span>
      {note && <span className="font-display text-[15px] leading-none text-white/70">{note}</span>}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <span className="font-display uppercase tracking-[0.14em] text-[16px] leading-none text-white/85">{children}</span>
  );
}

interface FacetTally {
  key: string;
  events: number;
  trophies: number;
}

function tallyOf(events: PlayerDraftEvent[], keyOf: (event: PlayerDraftEvent) => string): FacetTally[] {
  const byKey = new Map<string, FacetTally>();
  for (const event of events) {
    const key = keyOf(event);
    if (!key) {
      continue;
    }
    const tally = byKey.get(key) ?? { key, events: 0, trophies: 0 };
    tally.events += 1;
    tally.trophies += event.isTrophy ? 1 : 0;
    byKey.set(key, tally);
  }
  return [...byKey.values()].sort((a, b) => b.events - a.events);
}

function Breakdown({
  title,
  tallies,
  fill,
  label = (key) => <span className="text-[14px] text-white truncate">{key}</span>,
  labelWidth = "w-[100px]",
}: {
  title: string;
  tallies: FacetTally[];
  fill: (key: string, index: number) => string;
  label?: (key: string) => ReactNode;
  labelWidth?: string;
}) {
  if (tallies.length < 2) {
    return null;
  }
  const shown = tallies.slice(0, 5);
  const max = shown[0].events;
  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>{title}</SectionLabel>
      {shown.map((tally, index) => (
        <div key={tally.key} className="flex items-center gap-3">
          <div className={`${labelWidth} shrink-0 flex items-center`}>{label(tally.key)}</div>
          <div className="flex-1 h-[18px] bg-white/[0.06]">
            <div
              className="h-full"
              style={{ width: `${Math.max(4, (tally.events / max) * 100)}%`, backgroundImage: fill(tally.key, index) }}
            />
          </div>
          <span className="w-9 text-right font-display text-[18px] leading-none text-white pt-[2px]">
            {tally.events}
          </span>
          <span
            className={`w-10 flex items-center justify-end gap-1 font-display text-[18px] leading-none pt-[2px] ${
              tally.trophies > 0 ? "text-gold" : "text-white/35"
            }`}
          >
            {tally.trophies}
            <Trophy size={12} />
          </span>
        </div>
      ))}
    </div>
  );
}

function EventRun({ event, markTrophy }: { event: PlayerDraftEvent; markTrophy: boolean }) {
  const when = event.finishedAt ?? event.startedAt;
  const colors = colorsOf(event.colors);
  const body = (
    <>
      <span className="w-14 shrink-0 font-display text-[15px] leading-none text-white/75 pt-[2px]">
        {when ? dayLabel(when) : "-"}
      </span>
      <span className="w-[70px] shrink-0 flex items-center">
        <SetLogo code={event.setCode} glyphSize={18} className="h-[20px] w-auto max-w-[70px]" />
      </span>
      <SetCode code={event.setCode} />
      <span className="flex-1 min-w-0 text-[14px] text-white truncate">{eventFormatLabel(event.format)}</span>
      {markTrophy && event.isTrophy && <Trophy size={15} color={GOLD} />}
      <span className="font-display text-[18px] leading-none text-white pt-[2px]">{eventRecordLabel(event)}</span>
      {colors && <Pips colors={colors} size={14} />}
      {event.externalUrl && <ExternalLink size={14} className="text-green shrink-0" />}
    </>
  );
  const row = "flex items-center gap-2.5 py-2 border-b border-white/[0.07]";
  if (!event.externalUrl) {
    return <div className={row}>{body}</div>;
  }
  return (
    <a
      href={event.externalUrl}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => openDiscordInApp(e, event.externalUrl!)}
      className={`${row} no-underline -mx-2 px-2 transition-colors hover:bg-white/[0.06]`}
    >
      {body}
    </a>
  );
}

function SetCode({ code }: { code: string }) {
  if (setLogoSrc(code)) {
    return null;
  }
  return <span className="shrink-0 font-mono font-bold text-[13px] tracking-[0.06em] text-white/80">{code}</span>;
}

function eventFormatLabel(format: string): string {
  return format.startsWith("MidWeek") ? `Midweek ${prettyFormat(format)}` : prettyFormat(format);
}

export function eventInstant(event: PlayerDraftEvent): string | null {
  return event.finishedAt ?? event.startedAt;
}

export const inMonth = (month: number) => (event: PlayerDraftEvent) => {
  const iso = eventInstant(event);
  return iso !== null && new Date(iso).getMonth() === month;
};

export const inSet = (code: string) => (event: PlayerDraftEvent) => event.setCode === code;

export const withPair = (pair: string) => (event: PlayerDraftEvent) => colorsOf(event.colors) === pair;

export const inFormat = (bucket: string) => (event: PlayerDraftEvent) => formatBucketOf(event) === bucket;

export const onDay = (day: string) => (event: PlayerDraftEvent) => {
  const iso = eventInstant(event);
  return iso !== null && localDay(iso) === day;
};

export const isTrophyRun = (event: PlayerDraftEvent) => event.isTrophy;

export const isPerfectRun = (event: PlayerDraftEvent) => event.wins >= 7 && event.losses === 0;

export const isChampionshipInvite = (event: PlayerDraftEvent) =>
  event.format === "Qualifier_D2_Sealed" && event.isTrophy;
