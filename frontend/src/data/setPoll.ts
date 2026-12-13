import { useSyncExternalStore } from "react";
import { SET_POLL_YEAR } from "./setPollMeta";

export interface PollSet {
  code: string;
  name: string;
  artCard: string;
  logoAspect: number;
  logoLift?: number;
  phoneLogoScale?: number;
}

export const POLL_SETS: PollSet[] = [
  {
    code: "ECL",
    name: "Lorwyn Eclipsed",
    artCard: "Gloom Ripper",
    logoAspect: 2.04,
  },
  {
    code: "TMT",
    name: "Teenage Mutant Ninja Turtles",
    artCard: "Armaggon, Future Shark",
    logoAspect: 3.53,
    logoLift: -0.06,
  },
  {
    code: "SOS",
    name: "Secrets of Strixhaven",
    artCard: "Together as One",
    logoAspect: 2.92,
  },
  {
    code: "MSH",
    name: "Marvel Super Heroes",
    artCard: "Doctor Doom",
    logoAspect: 3.26,
    logoLift: 0.12,
  },
  {
    code: "HOB",
    name: "The Hobbit",
    artCard: "Smaug the Magnificent",
    logoAspect: 3.31,
  },
  {
    code: "FRA",
    name: "Reality Fracture",
    artCard: "The Theorist, Jace Beleren",
    logoAspect: 3.03,
  },
  {
    code: "TRK",
    name: "Star Trek",
    artCard: "U.S.S. Enterprise-A, Free Spirit",
    logoAspect: 1.36,
    phoneLogoScale: 1.2,
  },
];

export function scoreColor(score: number, alpha = 1): string {
  const hue = Math.round(((score - 1) / 9) * 130);
  return `hsl(${hue} 62% 47% / ${alpha})`;
}

export interface Tier {
  label: string;
  score: number;
}

export const TIERS: Tier[] = [
  { label: "S", score: 10 },
  { label: "A", score: 8 },
  { label: "B", score: 6 },
  { label: "C", score: 4 },
  { label: "D", score: 2 },
  { label: "F", score: 1 },
];

export const SKIP_TIER: Tier = { label: "SKIP", score: 0 };

export const tierColor = (tier: Tier, alpha = 1) =>
  tier === SKIP_TIER ? `hsl(220 8% 46% / ${alpha})` : scoreColor(tier.score, alpha);

export function tierOfScore(score: number): Tier {
  let nearest = TIERS[0];
  for (const tier of TIERS) {
    if (Math.abs(tier.score - score) < Math.abs(nearest.score - score)) {
      nearest = tier;
    }
  }
  return nearest;
}

export type Ballot = Record<string, number>;

export interface BallotRow {
  set_code: string;
  score: number;
  position: number;
}

export function ballotFromRows(rows: BallotRow[]): { scores: Ballot; order: string[] } {
  const sorted = [...rows].sort((a, b) => a.position - b.position || a.set_code.localeCompare(b.set_code));
  const scores: Ballot = {};
  for (const row of sorted) {
    scores[row.set_code] = row.score;
  }
  return { scores, order: sorted.map((row) => row.set_code) };
}

export function ratedCount(ballot: Ballot): number {
  let count = 0;
  for (const set of POLL_SETS) {
    if (ballot[set.code]) {
      count += 1;
    }
  }
  return count;
}

export function ballotComplete(ballot: Ballot, skipped: string[]): boolean {
  const rated = ratedCount(ballot);
  let skippedCount = 0;
  for (const set of POLL_SETS) {
    if (!ballot[set.code] && skipped.includes(set.code)) {
      skippedCount += 1;
    }
  }
  return rated > 0 && rated + skippedCount === POLL_SETS.length;
}

export function useBallot() {
  const { scores, order, skipped } = useSyncExternalStore(ballotStore.subscribe, ballotStore.get, ballotStore.get);
  return {
    ballot: scores,
    order,
    skipped,
    placeAt: ballotStore.placeAt,
    skip: ballotStore.skip,
    clearScore: ballotStore.clearScore,
    reset: ballotStore.reset,
    replace: ballotStore.replace,
  };
}

export function placeInOrder(order: string[], code: string, before: string | null, after: string | null): string[] {
  const placed = order.filter((other) => other !== code);
  let at = placed.length;
  if (before !== null && placed.includes(before)) {
    at = placed.indexOf(before);
  } else if (after !== null && placed.includes(after)) {
    at = placed.indexOf(after) + 1;
  }
  placed.splice(at, 0, code);
  return placed;
}

export interface CommunityResult {
  set: PollSet;
  average: number;
  votes: number;
  tierHistogram: number[];
  ownScore: number | null;
}

export function withOwnScores(results: CommunityResult[], ballot: Ballot): CommunityResult[] {
  return results.map((result) => ({ ...result, ownScore: ballot[result.set.code] ?? null }));
}

export function communityResults(ballot: Ballot): CommunityResult[] {
  const results: CommunityResult[] = [];
  for (const set of POLL_SETS) {
    const histogram = mockHistogram(MOCK_MEANS[set.code], MOCK_VOTERS[set.code]);
    const ownScore = ballot[set.code] ?? null;
    if (ownScore) {
      histogram[ownScore - 1] += 1;
    }
    results.push({ set, ...summarize(histogram), tierHistogram: tierCounts(histogram), ownScore });
  }
  return results.sort((a, b) => b.average - a.average);
}

function tierCounts(histogram: number[]): number[] {
  const counts = TIERS.map(() => 0);
  histogram.forEach((count, index) => {
    counts[TIERS.indexOf(tierOfScore(index + 1))] += count;
  });
  return counts;
}

function summarize(histogram: number[]) {
  let votes = 0;
  let total = 0;
  histogram.forEach((count, index) => {
    votes += count;
    total += count * (index + 1);
  });
  return { votes, average: votes ? total / votes : 0 };
}

const MOCK_MEANS: Record<string, number> = {
  ECL: 7.4,
  TMT: 6.2,
  SOS: 7.1,
  MSH: 6.6,
  HOB: 5.3,
  FRA: 7.9,
  TRK: 4.7,
};

const MOCK_VOTERS: Record<string, number> = {
  ECL: 148,
  TMT: 151,
  SOS: 156,
  MSH: 149,
  HOB: 142,
  FRA: 153,
  TRK: 139,
};

export function mockVoterCount(): number {
  return Math.max(...Object.values(MOCK_VOTERS));
}

const TEN_POINT_SCALE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function mockHistogram(mean: number, voters: number): number[] {
  const spread = 1.7;
  const weights = TEN_POINT_SCALE.map((score) => Math.exp(-((score - mean) ** 2) / (2 * spread * spread)));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => Math.round((weight / weightTotal) * voters));
}

interface BallotState {
  scores: Ballot;
  order: string[];
  skipped: string[];
}

class BallotStore {
  private scoresKey = `setPollBallot:${SET_POLL_YEAR}`;
  private orderKey = `setPollOrder:${SET_POLL_YEAR}`;
  private skippedKey = `setPollSkipped:${SET_POLL_YEAR}`;
  private listeners = new Set<() => void>();
  private current: BallotState = this.read();

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };

  get = () => this.current;

  placeAt = (code: string, score: number, before: string | null, after: string | null) => {
    const order = placeInOrder(this.current.order, code, before, after);
    this.write({ ...this.current.scores, [code]: score }, order, this.withoutSkip(code));
  };

  skip = (code: string) => {
    this.clear(code, [...this.withoutSkip(code), code]);
  };

  clearScore = (code: string) => {
    this.clear(code, this.withoutSkip(code));
  };

  reset = () => this.write({}, [], []);

  replace = (scores: Ballot, order: string[]) =>
    this.write(
      scores,
      order,
      this.current.skipped.filter((code) => !scores[code]),
    );

  private clear(code: string, skipped: string[]) {
    const scores = { ...this.current.scores };
    delete scores[code];
    this.write(
      scores,
      this.current.order.filter((other) => other !== code),
      skipped,
    );
  }

  private withoutSkip(code: string) {
    return this.current.skipped.filter((other) => other !== code);
  }

  private write(scores: Ballot, order: string[], skipped: string[]) {
    this.current = { scores, order, skipped };
    window.localStorage.setItem(this.scoresKey, JSON.stringify(scores));
    window.localStorage.setItem(this.orderKey, JSON.stringify(order));
    window.localStorage.setItem(this.skippedKey, JSON.stringify(skipped));
    this.listeners.forEach((notify) => notify());
  }

  private read(): BallotState {
    if (typeof window === "undefined") {
      return { scores: {}, order: [], skipped: [] };
    }
    return {
      scores: readJson(this.scoresKey, {}),
      order: readJson(this.orderKey, []),
      skipped: readJson(this.skippedKey, []),
    };
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

const ballotStore = new BallotStore();
