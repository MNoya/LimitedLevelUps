import type {
  LeaderboardRow,
  PlayerDraftEvent,
  PodEventMatchRow,
  PodEventParticipantRow,
  PodEventSummary,
  SelfReportedEvent,
  SetSummary,
} from "../types/leaderboard";
import { FORMAT_BUCKETS } from "./format-buckets";
import { boxesForEvent } from "./scoring";
import { specialChampionshipOfSet, type SpecialChampionship } from "./specialChampionships";
import { colorsOf, isChampionshipEvent, isRealSeasonSet, lcqCashPrize } from "./utils";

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
  ratedEvents: number;
  ratedTrophies: number;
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
  months: Tally[];
  perfectRuns: number;
  qualifierEvents: number;
  firstTrophyAt: string | null;
  road: QualifierRoad;
  favoriteColor: string | null;
}

export interface QualifierRoad {
  playIns: number;
  playInWins: number;
  day1: number;
  day2: number;
  invites: number;
  lcqDraft1: number;
  lcqDraft2: number;
  prizeDollars: number;
  openDay1: number;
  openDay2: number;
}

export interface SetFinish {
  code: string;
  rank: number;
  score: number;
  players: number;
}

export interface YearTotal {
  trophies: number;
  events: number;
  wins: number;
  losses: number;
  ratedTrophies: number;
  ratedEvents: number;
}

export interface Standing {
  players: number;
  trophiesTop: number;
  draftsTop: number;
  winRateTop: number | null;
  trophyRateTop: number | null;
}

export const WRAPPED_YEAR = 2026;
export const FIRST_WRAPPED_YEAR = 2026;
export const WRAPPED_IN_NAV = true;

export const RANK_TIERS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Mythic"] as const;

export function buildWrapped(events: PlayerDraftEvent[]): WrappedStats {
  const chronological = [...events].sort((a, b) => eventInstant(a) - eventInstant(b));
  let matchWins = 0;
  let matchLosses = 0;
  let trophies = 0;
  let ratedEvents = 0;
  let ratedTrophies = 0;
  let podEvents = 0;
  let podTrophies = 0;
  let perfectRuns = 0;
  let qualifierEvents = 0;
  let firstTrophyAt: string | null = null;
  for (const event of chronological) {
    if (event.wins >= 7 && event.losses === 0) {
      perfectRuns += 1;
    }
    if (isQualifier(event)) {
      qualifierEvents += 1;
    }
    if (event.isTrophy && !firstTrophyAt) {
      firstTrophyAt = event.finishedAt ?? event.startedAt;
    }
    matchWins += event.wins;
    matchLosses += event.losses;
    if (event.isTrophy) {
      trophies += 1;
    }
    if (isRatedEvent(event)) {
      ratedEvents += 1;
      ratedTrophies += event.isTrophy ? 1 : 0;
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
  return {
    events: chronological.length,
    matchWins,
    matchLosses,
    trophies,
    ratedEvents,
    ratedTrophies,
    podEvents,
    podTrophies,
    pairs: byEvents(tallyBy(chronological, (event) => colorsOf(event.colors))),
    buckets: byEvents(tallyBy(chronological, formatBucketOf)),
    sets: tallyBy(chronological, (event) => event.setCode),
    days,
    monthPeaks,
    peakRank: highest(monthPeaks),
    bestDay: bestDayOf(days),
    trophyStreak: longestTrophyStreakOf(chronological).length,
    months: monthsOf(chronological),
    perfectRuns,
    qualifierEvents,
    firstTrophyAt,
    road: roadOf(chronological),
    favoriteColor: favoriteColorOf(chronological),
  };
}

export function selfReportedDraftEvent(report: SelfReportedEvent): PlayerDraftEvent {
  return {
    slug: "",
    setCode: report.setCode,
    eventId: `self-reported-${report.sourceMessageId}`,
    format: SELF_REPORTED_FORMATS[report.format ?? ""] ?? report.format ?? report.platform,
    expansion: report.setCode,
    wins: 0,
    losses: 0,
    selfReportedRecord: report.record,
    isTrophy: report.isTrophy,
    colors: report.colors,
    startedAt: null,
    finishedAt: report.reportedAt,
    externalUrl: report.sourceUrl,
  };
}

export const isRatedEvent = (event: PlayerDraftEvent): boolean => !event.selfReportedRecord;

export const eventRecordLabel = (event: PlayerDraftEvent): string =>
  event.selfReportedRecord ?? `${event.wins}-${event.losses}`;

export function longestTrophyStreakOf(events: PlayerDraftEvent[]): PlayerDraftEvent[] {
  const chronological = events.filter(isRatedEvent).sort((a, b) => eventInstant(a) - eventInstant(b));
  let longest: PlayerDraftEvent[] = [];
  let current: PlayerDraftEvent[] = [];
  for (const event of chronological) {
    current = event.isTrophy ? [...current, event] : [];
    if (current.length > longest.length) {
      longest = current;
    }
  }
  return longest;
}

const SELF_REPORTED_FORMATS: Record<string, string> = {
  Premier: "PremierDraft",
  Traditional: "TradDraft",
};

export interface WrappedStandings {
  finishes: SetFinish[];
  standing: Standing | null;
}

export function standingsOf(
  boards: LeaderboardRow[][],
  codes: string[],
  slug: string,
  totals: Map<string, YearTotal>,
): WrappedStandings {
  const finishes: SetFinish[] = [];
  boards.forEach((board, i) => {
    const row = board.find((r) => r.slug === slug);
    if (row && row.rank > 0) {
      finishes.push({ code: codes[i], rank: row.rank, score: row.score, players: board.length });
    }
  });
  return { finishes, standing: communityStanding(totals, slug) };
}

export function boardTotals(boards: LeaderboardRow[][]): Map<string, YearTotal> {
  const totals = new Map<string, YearTotal>();
  for (const board of boards) {
    for (const row of board) {
      const total = totals.get(row.slug) ?? {
        trophies: 0,
        events: 0,
        wins: 0,
        losses: 0,
        ratedTrophies: 0,
        ratedEvents: 0,
      };
      total.trophies += row.trophies;
      total.events += row.events;
      total.ratedTrophies += row.trophies;
      total.ratedEvents += row.events;
      total.wins += row.wins;
      total.losses += row.losses;
      totals.set(row.slug, total);
    }
  }
  return totals;
}

export function communityStanding(totals: Map<string, YearTotal>, slug: string): Standing | null {
  const mine = totals.get(slug);
  if (!mine) {
    return null;
  }
  const everyone = [...totals.values()].filter((total) => total.events > 0);
  const regulars = everyone.filter((total) => total.ratedEvents >= STANDING_MIN_EVENTS);
  const isRegular = mine.ratedEvents >= STANDING_MIN_EVENTS;
  return {
    players: everyone.length,
    trophiesTop: topPercent(
      everyone.map((t) => t.trophies),
      mine.trophies,
    ),
    draftsTop: topPercent(
      everyone.map((t) => t.events),
      mine.events,
    ),
    winRateTop: isRegular ? topPercent(regulars.map(winRateOf), winRateOf(mine)) : null,
    trophyRateTop: isRegular
      ? topPercent(
          regulars.map((t) => t.ratedTrophies / t.ratedEvents),
          mine.ratedTrophies / mine.ratedEvents,
        )
      : null,
  };
}

const STANDING_MIN_EVENTS = 20;

function winRateOf(total: { wins: number; losses: number }): number {
  const matches = total.wins + total.losses;
  return matches > 0 ? total.wins / matches : 0;
}

function topPercent(values: number[], mine: number): number {
  let ahead = 0;
  for (const value of values) {
    if (value > mine) {
      ahead += 1;
    }
  }
  return flatteringTier(Math.max(1, Math.ceil(((ahead + 1) / values.length) * 100)));
}

const TOP_TIERS = [1, 2, 5, 10];

function flatteringTier(percent: number): number {
  if (percent > 10) {
    return Math.floor(percent / 10) * 10;
  }
  let tier = TOP_TIERS[0];
  for (const candidate of TOP_TIERS) {
    if (candidate <= percent) {
      tier = candidate;
    }
  }
  return tier;
}

export interface PodPerson {
  key: string;
  name: string;
  avatarUrl: string | null;
}

export interface PodRival extends PodPerson {
  played: number;
  won: number;
  lost: number;
  podSlugs: string[];
}

export interface PodTablemate extends PodPerson {
  tables: number;
}

export interface PodRecap {
  pods: number;
  firstPlaces: number;
  bestPlacement: number | null;
  matchWins: number;
  matchLosses: number;
  rival: PodRival | null;
  rivals: PodRival[];
  tablemate: PodTablemate | null;
  opponents: number;
  championships: ChampionshipRun[];
}

export type ChampionshipResult = "champion" | "finalist" | "pod-winner" | "played";

export interface ChampionshipRun {
  setCode: string;
  label: string;
  eventSlug: string;
  eventDate: string;
  result: ChampionshipResult;
  placement: number | null;
  fieldSize: number;
  record: string | null;
  deckColors: string | null;
}

export function podRecapOf(
  slug: string,
  pods: PodEventSummary[],
  championships: PodEventSummary[],
  participants: PodEventParticipantRow[],
  matches: PodEventMatchRow[],
): PodRecap | null {
  const draftedIds = new Set(pods.map((pod) => pod.eventId));
  const allMine = participants.filter((row) => row.playerSlug === slug);
  const mine = allMine.filter((row) => draftedIds.has(row.eventId));
  if (mine.length === 0) {
    return null;
  }
  const myNameByEvent = new Map(mine.map((row) => [row.eventId, row.draftmancerName ?? row.displayName]));
  const seatsByEvent = new Map<string, PodEventParticipantRow[]>();
  for (const row of participants) {
    seatsByEvent.set(row.eventId, [...(seatsByEvent.get(row.eventId) ?? []), row]);
  }
  const slugByEventId = new Map([...pods, ...championships].map((pod) => [pod.eventId, pod.slug]));
  const rivals = new Map<string, PodRival>();
  let matchWins = 0;
  let matchLosses = 0;
  for (const match of matches) {
    const myName = myNameByEvent.get(match.eventId);
    if (!myName || !match.winnerName || (match.playerAName !== myName && match.playerBName !== myName)) {
      continue;
    }
    const opponentName = match.playerAName === myName ? match.playerBName : match.playerAName;
    const seat = (seatsByEvent.get(match.eventId) ?? []).find(
      (row) => (row.draftmancerName ?? row.displayName) === opponentName,
    );
    const person = podPersonOf(seat, opponentName);
    const rival = rivals.get(person.key) ?? { ...person, played: 0, won: 0, lost: 0, podSlugs: [] };
    rival.played += 1;
    const podSlug = slugByEventId.get(match.eventId);
    if (podSlug && !rival.podSlugs.includes(podSlug)) {
      rival.podSlugs.push(podSlug);
    }
    if (match.winnerName === myName) {
      rival.won += 1;
      matchWins += 1;
    } else {
      rival.lost += 1;
      matchLosses += 1;
    }
    rivals.set(person.key, rival);
  }
  const tablemates = new Map<string, PodTablemate>();
  for (const row of mine) {
    for (const seat of seatsByEvent.get(row.eventId) ?? []) {
      if (seat.playerSlug === slug) {
        continue;
      }
      const person = podPersonOf(seat, seat.displayName);
      const mate = tablemates.get(person.key) ?? { ...person, tables: 0 };
      mate.tables += 1;
      tablemates.set(person.key, mate);
    }
  }
  const ranked = [...rivals.values()].sort((a, b) => b.played - a.played || b.won - a.won);
  let firstPlaces = 0;
  let bestPlacement: number | null = null;
  for (const row of mine) {
    if (row.placement === 1) {
      firstPlaces += 1;
    }
    if (row.placement !== null && (bestPlacement === null || row.placement < bestPlacement)) {
      bestPlacement = row.placement;
    }
  }
  return {
    pods: mine.length,
    firstPlaces,
    bestPlacement,
    matchWins,
    matchLosses,
    rival: ranked[0] ?? null,
    rivals: ranked,
    tablemate: mostOf([...tablemates.values()], (mate) => mate.tables),
    opponents: rivals.size,
    championships: championshipRunsOf(slug, uniqueEvents([...pods, ...championships]), allMine),
  };
}

function championshipRunsOf(slug: string, pods: PodEventSummary[], mine: PodEventParticipantRow[]): ChampionshipRun[] {
  const bySet = new Map<string, PodEventSummary[]>();
  for (const event of pods) {
    if (isChampionshipEvent(event)) {
      bySet.set(event.setCode, [...(bySet.get(event.setCode) ?? []), event]);
    }
  }
  const runs: ChampionshipRun[] = [];
  for (const [setCode, setEvents] of bySet) {
    const special = specialChampionshipOfSet(setCode);
    const events = special ? setEvents.filter(countsForSpecial(special, slug)) : setEvents;
    const seats = mine.filter((row) => events.some((event) => event.eventId === row.eventId));
    if (seats.length === 0) {
      continue;
    }
    const split = SPLIT_CHAMPIONSHIPS.find((championship) => championship.setCode === setCode);
    const finalId = split ? events.find((event) => event.slug === split.finalSlug)?.eventId : special?.eventId;
    const final = events.find((event) => event.eventId === (finalId ?? events[0].eventId)) ?? null;
    const inFinal = final ? seats.find((row) => row.eventId === final.eventId) : undefined;
    const qualifyingPods = split
      ? events.filter((event) => split.podSlugs.includes(event.slug))
      : special
        ? events.filter((event) => event !== final)
        : [];
    const qualifyingWin = qualifyingPods.some((event) => event.championPlayerSlug === slug);
    const result: ChampionshipResult =
      final?.championPlayerSlug === slug
        ? "champion"
        : split && inFinal
          ? "finalist"
          : !inFinal && qualifyingWin
            ? "pod-winner"
            : "played";
    const qualifyingSeat = seats.find((row) => row !== inFinal);
    const seat = result === "finalist" ? (qualifyingSeat ?? inFinal!) : (inFinal ?? seats[0]);
    const seatEvent = events.find((event) => event.eventId === seat.eventId) ?? events[0];
    runs.push({
      setCode,
      label: special?.label ?? "Set",
      eventSlug: seatEvent.slug,
      eventDate: seatEvent.eventDate,
      result,
      placement: seat.placement,
      fieldSize: seatEvent.participantCount,
      record: seat.record,
      deckColors: seat.deckColors,
    });
  }
  return runs.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
}

function countsForSpecial(special: SpecialChampionship, slug: string) {
  return (event: PodEventSummary) =>
    event.eventId === special.eventId ||
    (special.podEventIds.includes(event.eventId) && event.championPlayerSlug === slug);
}

const SPLIT_CHAMPIONSHIPS = [
  {
    setCode: "TLA",
    finalSlug: "tla-set-championship",
    podSlugs: ["tla-set-championship-pod-1", "tla-set-championship-pod-2"],
  },
];

function uniqueEvents(events: PodEventSummary[]): PodEventSummary[] {
  const byId = new Map<string, PodEventSummary>();
  for (const event of events) {
    byId.set(event.eventId, event);
  }
  return [...byId.values()];
}

export function splitChampionshipFinalSlugs(): string[] {
  return SPLIT_CHAMPIONSHIPS.map((championship) => championship.finalSlug);
}

function podPersonOf(seat: PodEventParticipantRow | undefined, fallbackName: string): PodPerson {
  const name = seat?.playerDisplayName ?? seat?.displayName ?? fallbackName;
  return {
    key: seat?.playerSlug ?? name.replace(/#\d+$/, ""),
    name: name.replace(/#\d+$/, ""),
    avatarUrl: seat?.avatarUrl ?? null,
  };
}

function mostOf<T>(items: T[], score: (item: T) => number): T | null {
  let best: T | null = null;
  for (const item of items) {
    if (!best || score(item) > score(best)) {
      best = item;
    }
  }
  return best;
}

export function seasonSetsOf(sets: SetSummary[], year: number): SetSummary[] {
  const season: SetSummary[] = [];
  for (const set of sets) {
    if (isRealSeasonSet(set) && set.startDate.startsWith(String(year))) {
      season.push(set);
    }
  }
  return season.sort((a, b) => a.startDate.localeCompare(b.startDate));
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

export function formatBucketOf(event: PlayerDraftEvent): string {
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

function isQualifier(event: PlayerDraftEvent): boolean {
  const bucket = FORMAT_BUCKETS[event.format] ?? "";
  return bucket.startsWith("LCQ") || event.format.includes("Qualifier");
}

function monthsOf(events: PlayerDraftEvent[]): Tally[] {
  const months: Tally[] = Array.from({ length: 12 }, (_, month) => ({ key: String(month), events: 0, trophies: 0 }));
  for (const event of events) {
    const iso = event.finishedAt ?? event.startedAt;
    if (!iso) {
      continue;
    }
    const tally = months[new Date(iso).getMonth()];
    tally.events += 1;
    if (event.isTrophy) {
      tally.trophies += 1;
    }
  }
  return months;
}

function roadOf(events: PlayerDraftEvent[]): QualifierRoad {
  const road: QualifierRoad = {
    playIns: 0,
    playInWins: 0,
    day1: 0,
    day2: 0,
    invites: 0,
    lcqDraft1: 0,
    lcqDraft2: 0,
    prizeDollars: 0,
    openDay1: 0,
    openDay2: 0,
  };
  for (const event of events) {
    const bucket = FORMAT_BUCKETS[event.format] ?? "";
    if (event.format.startsWith("QualifierPlayIn")) {
      road.playIns += 1;
      road.playInWins += event.isTrophy ? 1 : 0;
    } else if (event.format === "Qualifier_D1_Sealed") {
      road.day1 += 1;
    } else if (event.format === "Qualifier_D2_Sealed") {
      road.day2 += 1;
      road.invites += event.isTrophy ? 1 : 0;
    } else if (bucket === "LCQ Draft 1") {
      road.lcqDraft1 += 1;
    } else if (bucket === "LCQ Draft 2") {
      road.lcqDraft2 += 1;
      road.prizeDollars += prizeDollarsOf(lcqCashPrize(event));
    } else if (event.format.startsWith("Open") && event.format.includes("_D1")) {
      road.openDay1 += 1;
    } else if (event.format.startsWith("Open") && event.format.includes("_D2")) {
      road.openDay2 += 1;
    }
  }
  return road;
}

function prizeDollarsOf(prize: string | null): number {
  if (!prize) {
    return 0;
  }
  return Number(prize.replace(/[$K]/g, "")) * 1000;
}

function favoriteColorOf(events: PlayerDraftEvent[]): string | null {
  const counts = new Map<string, number>();
  for (const event of events) {
    for (const color of colorsOf(event.colors)) {
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
  }
  let favorite: string | null = null;
  for (const [color, count] of counts) {
    if (favorite === null || count > (counts.get(favorite) ?? 0)) {
      favorite = color;
    }
  }
  return favorite;
}

export const isArenaDirect = (event: PlayerDraftEvent) => event.format.startsWith("ArenaDirect");

export function directBoxesOf(event: PlayerDraftEvent): number {
  return boxesForEvent(event.setCode, event.wins, event.finishedAt, event.isTrophy);
}
