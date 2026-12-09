import { BUCKET_DEFS, type BucketDef } from "./format-buckets";
import { aggregate, confidenceFactor, scoreFromGroups, type GroupTotals } from "./scoring";

export interface ScoringLabPlayer {
  slug: string;
  displayName: string;
  avatarUrl: string | null;
  groups: GroupTotals[];
  podPoints: number;
}

export type ScoringLabBoard = "Overall" | "Premier" | "Trad" | "Sealed" | "Quick";
export type ScoringLabProposal = "today" | "trophies-wr" | "middle" | "per-format-confidence";
export type TrophiesWinrateVariant = "as-written" | "game" | "game-squared";

export interface ScoringLabFormat {
  label: string;
  trophies: number;
  events: number;
}

export interface ScoringLabRow {
  slug: string;
  displayName: string;
  avatarUrl: string | null;
  todayRank: number;
  newRank: number;
  move: number;
  todayPoints: number;
  newPoints: number;
  record: ScoringLabRecord;
  formats: ScoringLabFormat[];
}

export interface ScoringLabRecord {
  trophies: number;
  events: number;
  wins: number;
  losses: number;
}

export interface ScoringLabSummary {
  boardSize: number;
  rankMatch: number;
  top10Kept: number;
  meanMoveTop25: number;
  maxMoveTop25: number;
  meanMoveTop100: number;
}

export interface FormatCountShift {
  formats: number;
  players: number;
  medianChange: number;
}

export interface ScoringLabResult {
  rows: ScoringLabRow[];
  summary: ScoringLabSummary;
  formatCountShift: FormatCountShift[];
}

export const SCORING_LAB_BOARDS: readonly ScoringLabBoard[] = ["Overall", "Premier", "Trad", "Sealed", "Quick"];

export const PROPOSAL_BOARDS: Record<ScoringLabProposal, readonly ScoringLabBoard[]> = {
  today: SCORING_LAB_BOARDS,
  "trophies-wr": SCORING_LAB_BOARDS,
  middle: ["Overall"],
  "per-format-confidence": ["Overall"],
};

export const MIDDLE_PULL_EVENTS = 6;

export const buildScoringLab = (
  players: readonly ScoringLabPlayer[],
  proposal: ScoringLabProposal,
  board: ScoringLabBoard,
  variant: TrophiesWinrateVariant,
): ScoringLabResult => {
  const scored =
    board === "Overall" ? scoreOverall(players, proposal, variant) : scoreFormat(players, board, proposal, variant);
  const todayRanks = rankBy(scored, (s) => s.today);
  const newRanks = rankBy(scored, (s) => s.proposed);
  const rows = scored
    .map((s) => ({
      slug: s.player.slug,
      displayName: s.player.displayName,
      avatarUrl: s.player.avatarUrl,
      todayRank: todayRanks.get(s.player.slug)!,
      newRank: newRanks.get(s.player.slug)!,
      move: todayRanks.get(s.player.slug)! - newRanks.get(s.player.slug)!,
      todayPoints: s.today,
      newPoints: s.proposed,
      record: recordOn(s.player, board),
      formats: formatsPlayed(s.player, board),
    }))
    .sort((a, b) => a.todayRank - b.todayRank);
  return {
    rows,
    summary: summarize(rows),
    formatCountShift: board === "Overall" ? shiftByFormatCount(scored) : [],
  };
};

interface ScoredPlayer {
  player: ScoringLabPlayer;
  today: number;
  proposed: number;
  today17lands: number;
  proposed17lands: number;
}

const scoreOverall = (
  players: readonly ScoringLabPlayer[],
  proposal: ScoringLabProposal,
  variant: TrophiesWinrateVariant,
): ScoredPlayer[] => {
  const fieldRates = fieldTrophyRates(players);
  const proposedOf = (player: ScoringLabPlayer) => {
    if (proposal === "today") {
      return aggregate(player.groups).total;
    }
    if (proposal === "per-format-confidence") {
      return combinedScore(player.groups, trophyRate, "per-format");
    }
    if (proposal === "middle") {
      return combinedScore(player.groups, (g) => pulledRate(g, player.groups, fieldRates), "shared");
    }
    return combinedScore(player.groups, (g) => winrateTerm(g, variant), "shared");
  };
  let todayTotal = 0;
  let proposedTotal = 0;
  const raw = players.map((player) => {
    const today17lands = aggregate(player.groups).total;
    const proposed17lands = proposedOf(player);
    todayTotal += today17lands;
    proposedTotal += proposed17lands;
    return { player, today17lands, proposed17lands };
  });
  const scale = proposedTotal > 0 ? todayTotal / proposedTotal : 1;
  const scored: ScoredPlayer[] = [];
  for (const { player, today17lands, proposed17lands } of raw) {
    const today = roundCents(scoreFromGroups(player.groups) + player.podPoints);
    if (today <= 0) {
      continue;
    }
    scored.push({
      player,
      today,
      proposed: proposal === "today" ? today : scale * proposed17lands + player.podPoints,
      today17lands,
      proposed17lands: scale * proposed17lands,
    });
  }
  return scored;
};

const scoreFormat = (
  players: readonly ScoringLabPlayer[],
  board: ScoringLabBoard,
  proposal: ScoringLabProposal,
  variant: TrophiesWinrateVariant,
): ScoredPlayer[] => {
  const def = defFor(board);
  const scored: ScoredPlayer[] = [];
  for (const player of players) {
    const group = player.groups.find((g) => g.label === board);
    if (!def || !group || group.trophies === 0 || group.events === 0) {
      continue;
    }
    const today = scoreFromGroups([group]);
    const proposed =
      proposal === "today"
        ? today
        : weightedTrophies(group) * def.points * winrateTerm(group, variant) * confidenceFactor(group.trophies);
    scored.push({ player, today, proposed, today17lands: today, proposed17lands: proposed });
  }
  let todayTotal = 0;
  let proposedTotal = 0;
  for (const s of scored) {
    todayTotal += s.today;
    proposedTotal += s.proposed;
  }
  const scale = proposal === "today" || proposedTotal === 0 ? 1 : todayTotal / proposedTotal;
  return scored.map((s) => ({ ...s, proposed: s.proposed * scale, proposed17lands: s.proposed * scale }));
};

const combinedScore = (
  groups: readonly GroupTotals[],
  rateOf: (group: GroupTotals) => number,
  confidence: "shared" | "per-format",
): number => {
  let shared = 0;
  let perFormat = 0;
  let lcq = 0;
  let totalTrophies = 0;
  for (const group of groups) {
    const def = defFor(group.label);
    if (!def) {
      continue;
    }
    if (def.rule === "lcq_draft_2") {
      const games = group.wins + group.losses;
      if (games > 0 && group.wins > 0) {
        lcq += group.wins * (group.wins / games) * def.points;
      }
      continue;
    }
    if (group.trophies === 0 || group.events === 0) {
      continue;
    }
    const points = weightedTrophies(group) * def.points * rateOf(group);
    shared += points;
    perFormat += points * confidenceFactor(group.trophies);
    totalTrophies += group.trophies;
  }
  const body = confidence === "shared" ? shared * confidenceFactor(totalTrophies) : perFormat;
  return body + lcq;
};

const trophyRate = (group: GroupTotals) => group.trophies / group.events;

const winrateTerm = (group: GroupTotals, variant: TrophiesWinrateVariant): number => {
  const recordRate = group.wins / (group.wins + group.losses);
  if (variant === "as-written") {
    return recordRate;
  }
  const gameRate = BEST_OF_THREE_LABELS.has(group.label) ? gameRateFromMatchRate(recordRate) : recordRate;
  return variant === "game" ? gameRate : gameRate * gameRate;
};

const BEST_OF_THREE_LABELS = new Set(["Trad"]);

const gameRateFromMatchRate = (matchRate: number): number => {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step++) {
    const mid = (low + high) / 2;
    if (mid * mid * (3 - 2 * mid) < matchRate) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return (low + high) / 2;
};

const pulledRate = (group: GroupTotals, groups: readonly GroupTotals[], fieldRates: Map<string, number>): number => {
  const priorPseudoTrophies = 2;
  const priorRateCap = 0.95;
  let actual = 0;
  let expected = 0;
  for (const other of groups) {
    if (other.label === group.label || !isStandardGroup(other.label)) {
      continue;
    }
    actual += other.trophies;
    expected += other.events * (fieldRates.get(other.label) ?? 0);
  }
  const level = (actual + priorPseudoTrophies) / (expected + priorPseudoTrophies);
  const prior = Math.min(priorRateCap, (fieldRates.get(group.label) ?? 0) * level);
  return (group.trophies + MIDDLE_PULL_EVENTS * prior) / (group.events + MIDDLE_PULL_EVENTS);
};

const fieldTrophyRates = (players: readonly ScoringLabPlayer[]): Map<string, number> => {
  const trophies = new Map<string, number>();
  const events = new Map<string, number>();
  for (const player of players) {
    for (const group of player.groups) {
      trophies.set(group.label, (trophies.get(group.label) ?? 0) + group.trophies);
      events.set(group.label, (events.get(group.label) ?? 0) + group.events);
    }
  }
  const rates = new Map<string, number>();
  for (const [label, count] of events) {
    if (count > 0) {
      rates.set(label, (trophies.get(label) ?? 0) / count);
    }
  }
  return rates;
};

const rankBy = (scored: readonly ScoredPlayer[], scoreOf: (s: ScoredPlayer) => number): Map<string, number> => {
  const ordered = [...scored].sort((a, b) => {
    const diff = scoreOf(b) - scoreOf(a);
    if (diff !== 0) {
      return diff;
    }
    return a.player.displayName.localeCompare(b.player.displayName);
  });
  return new Map(ordered.map((s, index) => [s.player.slug, index + 1]));
};

const summarize = (rows: readonly ScoringLabRow[]): ScoringLabSummary => {
  const movesWithin = (top: number) => rows.filter((r) => r.todayRank <= top).map((r) => Math.abs(r.move));
  const top25 = movesWithin(25);
  const top100 = movesWithin(100);
  let top10Kept = 0;
  for (const row of rows) {
    if (row.todayRank <= 10 && row.newRank <= 10) {
      top10Kept += 1;
    }
  }
  return {
    boardSize: rows.length,
    rankMatch: spearman(rows),
    top10Kept,
    meanMoveTop25: mean(top25),
    maxMoveTop25: top25.length ? Math.max(...top25) : 0,
    meanMoveTop100: mean(top100),
  };
};

const shiftByFormatCount = (scored: readonly ScoredPlayer[]): FormatCountShift[] => {
  const top50 = [...scored]
    .filter((s) => s.today17lands > 0)
    .sort((a, b) => b.today17lands - a.today17lands)
    .slice(0, 50);
  const changes = new Map<number, number[]>();
  for (const s of top50) {
    const formats = Math.min(3, s.player.groups.filter((g) => g.trophies > 0 && isStandardGroup(g.label)).length);
    const list = changes.get(formats) ?? [];
    list.push(s.proposed17lands / s.today17lands - 1);
    changes.set(formats, list);
  }
  return [...changes.entries()]
    .sort(([a], [b]) => a - b)
    .map(([formats, list]) => ({ formats, players: list.length, medianChange: median(list) }));
};

const recordOn = (player: ScoringLabPlayer, board: ScoringLabBoard): ScoringLabRecord => {
  const record = { trophies: 0, events: 0, wins: 0, losses: 0 };
  for (const group of player.groups) {
    if (board !== "Overall" && group.label !== board) {
      continue;
    }
    record.trophies += group.trophies;
    record.events += group.events;
    record.wins += group.wins;
    record.losses += group.losses;
  }
  return record;
};

const formatsPlayed = (player: ScoringLabPlayer, board: ScoringLabBoard): ScoringLabFormat[] =>
  player.groups
    .filter((g) => g.events > 0 && (board === "Overall" || g.label === board))
    .sort((a, b) => b.events - a.events)
    .map((g) => ({ label: g.label, trophies: g.trophies, events: g.events }));

const spearman = (rows: readonly ScoringLabRow[]): number => {
  const n = rows.length;
  if (n < 3) {
    return 1;
  }
  let squaredGaps = 0;
  for (const row of rows) {
    squaredGaps += row.move * row.move;
  }
  return 1 - (6 * squaredGaps) / (n * (n * n - 1));
};

const mean = (values: readonly number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0);

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const weightedTrophies = (group: GroupTotals) => group.weightedTrophies || group.trophies;

const defFor = (label: string): BucketDef | undefined => BUCKET_DEFS.find((d) => d.label === label);

const isStandardGroup = (label: string) => {
  const def = defFor(label);
  return def !== undefined && def.rule === undefined;
};

const roundCents = (value: number) => Math.round(value * 100) / 100;
