import { SetGlyph } from "../Brand";
import { CLEAN_TROPHY_SPRITE, PixelFrame } from "../draftGames/trophy/SpriteStrip";
import type { PlayerDraftEvent } from "../../types/leaderboard";
import { seasonTallies, setName, type WrappedContext } from "./context";
import { Tappable, isPerfectRun, isTrophyRun, onDay } from "./detail";
import { GlassStat } from "./panels";
import { HeroTitle } from "./revisedSlides";
import { CONTENT_START_MS, MageTrophy, SideStage, Stage, dayLabel, delay, useWideFrame } from "./parts";
import { SEASON_WHITE, SET_TONES } from "./timeline";

const PLACE_STEP_MS = 55;
const PLACE_SPAN_MS = 1500;
const SHELF_SLOTS = 11;
const OWN_SHELF_TROPHIES = 3;
const OWN_SHELF_SHARE = 0.1;
const CUBE_CODES = new Set(["CUBE", "PEASANT"]);
const OTHER_TONE = `${SEASON_WHITE}66`;

interface Shelf {
  key: string;
  label: string;
  glyph: string;
  trophies: number;
  color: string;
  filter: (event: PlayerDraftEvent) => boolean;
}

const SHELF_LEAD_MS = 160;
const LABEL_W = 76;
const LEAD_BUDGET_MS = 800;

export function TrophyCabinetSlide({ context }: { context: WrappedContext }) {
  const { stats } = context;
  const wide = useWideFrame();
  const shelves = shelvesOf(context);
  const trophyRate = stats.events ? Math.round((stats.trophies / stats.events) * 100) : 0;
  let slots = 0;
  for (const shelf of shelves) {
    slots += trophiesShown(shelf);
  }
  const step = Math.min(PLACE_STEP_MS, PLACE_SPAN_MS / Math.max(1, slots));
  const lead = Math.min(SHELF_LEAD_MS, LEAD_BUDGET_MS / Math.max(1, shelves.length));
  let cursor = CONTENT_START_MS;
  const shelfStarts = shelves.map((shelf) => {
    const start = cursor + lead;
    cursor = start + trophiesShown(shelf) * step;
    return start;
  });
  const tilesMs = cursor + 300;
  const trophiesDetail = { title: "YOUR TROPHIES", filter: isTrophyRun };
  const bestDay = stats.bestDay;
  const cabinetStats = [
    { label: "Trophy rate", value: `${trophyRate}%`, detail: trophiesDetail },
    {
      label: "Max streak",
      value: `${stats.trophyStreak}`,
      detail: { title: "MAX STREAK", filter: inLongestStreak(context.events) },
    },
    { label: "7-0 runs", value: `${stats.perfectRuns}`, detail: { title: "7-0 RUNS", filter: isPerfectRun } },
    {
      label: "Best day",
      value: bestDay ? `${bestDay.trophies}` : "-",
      detail: bestDay ? { title: dayLabel(bestDay.day).toUpperCase(), filter: onDay(bestDay.day) } : trophiesDetail,
    },
  ];
  const title = (
    <HeroTitle
      lead={<MageTrophy scale={5} />}
      value={stats.trophies.toLocaleString("en-US")}
      label={stats.trophies === 1 ? "Trophy" : "Trophies"}
      color="var(--w-gold)"
    />
  );
  const tiles = stats.trophies > 0 && (
    <div className="w-full grid grid-cols-2 gap-2">
      {cabinetStats.map((stat, i) => (
        <GlassStat key={stat.label} {...stat} delayMs={tilesMs + i * 80} />
      ))}
    </div>
  );
  const cabinet =
    shelves.length > 0 ? (
      <div className="px-1">
        {shelves.map((shelf, i) => (
          <ShelfRow key={shelf.key} shelf={shelf} startMs={shelfStarts[i]} stepMs={step} lead={lead} />
        ))}
      </div>
    ) : (
      <div className="w-rise text-center text-[16px] text-subtle" style={delay(450)}>
        Your first Trophy is still out there
      </div>
    );
  if (wide) {
    return (
      <SideStage
        title={
          <>
            {title}
            <div className="mt-10 w-full max-w-[340px]">{tiles}</div>
          </>
        }
      >
        <div className="w-full max-w-[720px] mx-auto">{cabinet}</div>
      </SideStage>
    );
  }
  return (
    <Stage roomy title={title}>
      {cabinet}
      {tiles}
    </Stage>
  );
}

function ShelfRow({ shelf, startMs, stepMs, lead }: { shelf: Shelf; startMs: number; stepMs: number; lead: number }) {
  const shown = trophiesShown(shelf);
  const iconMs = startMs - lead * 0.6;
  return (
    <Tappable
      detail={{
        title: `${shelf.label.toUpperCase()} TROPHIES`,
        filter: (event) => event.isTrophy && shelf.filter(event),
      }}
      className="grid items-end gap-2 pt-2"
      style={{ gridTemplateColumns: `${LABEL_W}px minmax(0, 1fr) 36px`, ...delay(startMs - lead) }}
    >
      <span className="w-pop flex items-center gap-1.5 -mb-px" style={delay(iconMs)}>
        <span className="w-[28px] flex justify-center">
          <SetGlyph code={shelf.glyph} size={26} className="text-[var(--w-num)]" />
        </span>
        <span className="font-display leading-none tracking-[0.06em] text-white/80 pt-[2px]" style={{ fontSize: 16 }}>
          {shelf.key}
        </span>
      </span>
      <span className="flex flex-col">
        <span className="flex items-end gap-[2px] h-[24px]">
          {Array.from({ length: shown }, (_, i) => (
            <span key={i} className="w-place" style={delay(startMs + i * stepMs)}>
              <PixelFrame sheet={CLEAN_TROPHY_SPRITE} scale={1.5} />
            </span>
          ))}
        </span>
        <span className="w-snap h-[3px] w-full" style={{ backgroundColor: shelf.color, ...delay(startMs - lead) }} />
      </span>
      <span
        className="w-fade -mb-px text-right font-display text-[22px] leading-none text-[var(--w-num)]"
        style={delay(startMs + shown * stepMs)}
      >
        {shelf.trophies}
      </span>
    </Tappable>
  );
}

function shelvesOf(context: WrappedContext): Shelf[] {
  const shelves: Shelf[] = [];
  const seasonCodes = new Set<string>();
  for (const tally of seasonTallies(context)) {
    seasonCodes.add(tally.key);
    if (tally.trophies > 0) {
      shelves.push({
        key: tally.key,
        label: setName(context, tally.key),
        glyph: tally.key,
        trophies: tally.trophies,
        color: SET_TONES[tally.key] ?? SEASON_WHITE,
        filter: (event) => event.setCode === tally.key,
      });
    }
  }
  const cube = (event: PlayerDraftEvent) => CUBE_CODES.has(event.setCode);
  const flashback = (event: PlayerDraftEvent) => !seasonCodes.has(event.setCode) && !CUBE_CODES.has(event.setCode);
  const groups = [
    { key: "CUBE", label: "Cube", glyph: "CUBE", filter: cube, trophies: 0 },
    { key: "FBACK", label: "Flashback", glyph: "FLASHBACK", filter: flashback, trophies: 0 },
  ];
  for (const event of context.events) {
    for (const group of groups) {
      if (event.isTrophy && group.filter(event)) {
        group.trophies += 1;
      }
    }
  }
  const ownShelf = (trophies: number) =>
    trophies >= OWN_SHELF_TROPHIES || trophies >= context.stats.trophies * OWN_SHELF_SHARE;
  const merged = groups.filter((group) => group.trophies > 0 && !ownShelf(group.trophies));
  for (const group of groups) {
    if (ownShelf(group.trophies)) {
      shelves.push({ ...group, color: OTHER_TONE });
    }
  }
  if (merged.length === 1) {
    shelves.push({ ...merged[0], color: OTHER_TONE });
  } else if (merged.length === 2) {
    let trophies = 0;
    for (const group of merged) {
      trophies += group.trophies;
    }
    shelves.push({
      key: "OTHER",
      label: "Cube and Flashback",
      glyph: "CUBE",
      trophies,
      color: OTHER_TONE,
      filter: (event) => cube(event) || flashback(event),
    });
  }
  return shelves;
}

function trophiesShown(shelf: Shelf): number {
  return Math.min(shelf.trophies, SHELF_SLOTS);
}

function inLongestStreak(events: PlayerDraftEvent[]): (event: PlayerDraftEvent) => boolean {
  const ordered = [...events].sort((a, b) => instantOf(a) - instantOf(b));
  let best: PlayerDraftEvent[] = [];
  let current: PlayerDraftEvent[] = [];
  for (const event of ordered) {
    current = event.isTrophy ? [...current, event] : [];
    if (current.length > best.length) {
      best = current;
    }
  }
  const ids = new Set(best.map((event) => event.eventId));
  return (event) => ids.has(event.eventId);
}

function instantOf(event: PlayerDraftEvent): number {
  const iso = event.finishedAt ?? event.startedAt;
  return iso ? Date.parse(iso) : 0;
}
