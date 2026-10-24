import type { PlayerDraftEvent } from "../types/leaderboard";
import { FORMAT_BUCKETS } from "./format-buckets";
import { colorsOf } from "./utils";

export interface Tally {
  key: string;
  events: number;
  trophies: number;
}

export interface RankPoint {
  at: string;
  step: number;
  rank: string;
}

export interface DayTally {
  day: string;
  events: number;
  trophies: number;
}

export interface WrappedStats {
  events: number;
  matchWins: number;
  matchLosses: number;
  trophies: number;
  podEvents: number;
  podTrophies: number;
  pairs: Tally[];
  buckets: Tally[];
  sets: Tally[];
  days: Map<string, DayTally>;
  monthPeaks: (RankPoint | null)[];
  peakRank: RankPoint | null;
  bestDay: DayTally | null;
  trophyStreak: number;
  startHours: number[];
  busiestHour: number | null;
}

export const RANK_TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Mythic"] as const;

export function buildWrapped(events: PlayerDraftEvent[]): WrappedStats {
  const chronological = [...events].sort((a, b) => eventInstant(a) - eventInstant(b));
  let matchWins = 0;
  let matchLosses = 0;
  let trophies = 0;
  let podEvents = 0;
  let podTrophies = 0;
  for (const event of chronological) {
    matchWins += event.wins;
    matchLosses += event.losses;
    if (event.isTrophy) {
      trophies += 1;
    }
    if (event.format === "PodDraft") {
      podEvents += 1;
      if (event.isTrophy) {
        podTrophies += 1;
      }
    }
  }
  const monthPeaks = monthPeaksOf(chronological);
  const days = tallyDays(chronological);
  const startHours = startHoursOf(chronological);
  return {
    events: chronological.length,
    matchWins,
    matchLosses,
    trophies,
    podEvents,
    podTrophies,
    pairs: byEvents(tallyBy(chronological, (event) => colorsOf(event.colors))),
    buckets: byEvents(tallyBy(chronological, bucketOf)),
    sets: tallyBy(chronological, (event) => event.setCode),
    days,
    monthPeaks,
    peakRank: highest(monthPeaks),
    bestDay: bestDayOf(days),
    trophyStreak: longestTrophyStreak(chronological),
    startHours,
    busiestHour: busiestHourOf(startHours),
  };
}

export function rankStep(endRank: string | null | undefined): number | null {
  if (!endRank) {
    return null;
  }
  const [tier, division] = endRank.split("-");
  if (tier === "Mythic") {
    return (RANK_TIERS.length - 1) * 4;
  }
  const tierIndex = RANK_TIERS.indexOf(tier as (typeof RANK_TIERS)[number]);
  const div = Number(division);
  if (tierIndex < 0 || !(div >= 1 && div <= 4)) {
    return null;
  }
  return tierIndex * 4 + (4 - div);
}

export function localDay(iso: string): string {
  const date = new Date(iso);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function eventInstant(event: PlayerDraftEvent): number {
  const iso = event.finishedAt ?? event.startedAt;
  return iso ? Date.parse(iso) : 0;
}

function bucketOf(event: PlayerDraftEvent): string {
  if (event.format === "PodDraft") {
    return "Pod";
  }
  return FORMAT_BUCKETS[event.format] ?? "Other";
}

function tallyBy(events: PlayerDraftEvent[], keyOf: (event: PlayerDraftEvent) => string): Tally[] {
  const byKey = new Map<string, Tally>();
  for (const event of events) {
    const key = keyOf(event);
    if (!key) {
      continue;
    }
    const tally = byKey.get(key) ?? { key, events: 0, trophies: 0 };
    tally.events += 1;
    if (event.isTrophy) {
      tally.trophies += 1;
    }
    byKey.set(key, tally);
  }
  return [...byKey.values()];
}

function byEvents(tallies: Tally[]): Tally[] {
  return tallies.sort((a, b) => b.events - a.events || b.trophies - a.trophies);
}

function tallyDays(events: PlayerDraftEvent[]): Map<string, DayTally> {
  const byDay = new Map<string, DayTally>();
  for (const event of events) {
    const iso = event.finishedAt ?? event.startedAt;
    if (!iso) {
      continue;
    }
    const day = localDay(iso);
    const tally = byDay.get(day) ?? { day, events: 0, trophies: 0 };
    tally.events += 1;
    if (event.isTrophy) {
      tally.trophies += 1;
    }
    byDay.set(day, tally);
  }
  return byDay;
}

function monthPeaksOf(events: PlayerDraftEvent[]): (RankPoint | null)[] {
  const peaks: (RankPoint | null)[] = new Array(12).fill(null);
  for (const event of events) {
    const step = rankStep(event.endRank);
    const at = event.finishedAt ?? event.startedAt;
    if (step === null || !at || !event.endRank) {
      continue;
    }
    const month = new Date(at).getMonth();
    const current = peaks[month];
    if (!current || step > current.step) {
      peaks[month] = { at, step, rank: event.endRank };
    }
  }
  return peaks;
}

function highest(points: (RankPoint | null)[]): RankPoint | null {
  let peak: RankPoint | null = null;
  for (const point of points) {
    if (point && (!peak || point.step > peak.step)) {
      peak = point;
    }
  }
  return peak;
}

function bestDayOf(days: Map<string, DayTally>): DayTally | null {
  let best: DayTally | null = null;
  for (const tally of days.values()) {
    if (!best || tally.trophies > best.trophies || (tally.trophies === best.trophies && tally.events > best.events)) {
      best = tally;
    }
  }
  return best && best.trophies > 0 ? best : null;
}

function longestTrophyStreak(events: PlayerDraftEvent[]): number {
  let longest = 0;
  let current = 0;
  for (const event of events) {
    current = event.isTrophy ? current + 1 : 0;
    if (current > longest) {
      longest = current;
    }
  }
  return longest;
}

function startHoursOf(events: PlayerDraftEvent[]): number[] {
  const hours = new Array<number>(24).fill(0);
  for (const event of events) {
    if (event.startedAt) {
      hours[new Date(event.startedAt).getHours()] += 1;
    }
  }
  return hours;
}

function busiestHourOf(hours: number[]): number | null {
  let busiest: number | null = null;
  for (let hour = 0; hour < hours.length; hour++) {
    if (hours[hour] > 0 && (busiest === null || hours[hour] > hours[busiest])) {
      busiest = hour;
    }
  }
  return busiest;
}
