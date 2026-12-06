import type { PodRecap, SetFinish, Standing, Tally, WrappedStats } from "../../data/wrapped";
import type { PlayerDraftEvent, PlayerIdentity, SetSummary } from "../../types/leaderboard";

export type { SetFinish };

export interface WrappedContext {
  year: number;
  identity: PlayerIdentity;
  stats: WrappedStats;
  seasonSets: SetSummary[];
  finishes: SetFinish[];
  standing: Standing | null;
  events: PlayerDraftEvent[];
  allSets: SetSummary[];
  pod: PodRecap | null;
  ownWrapped: boolean;
}

export function seasonTallies(context: WrappedContext): Tally[] {
  const tallies: Tally[] = [];
  for (const set of context.seasonSets) {
    const played = context.stats.sets.find((tally) => tally.key === set.code);
    if (played) {
      tallies.push(played);
    }
  }
  return tallies;
}

export function eventsOutsideSeason(context: WrappedContext): number {
  let inSeason = 0;
  for (const tally of seasonTallies(context)) {
    inSeason += tally.events;
  }
  return context.stats.events - inSeason;
}

export function bestFinish(finishes: SetFinish[]): SetFinish | null {
  let best: SetFinish | null = null;
  for (const finish of finishes) {
    if (!best || finish.rank < best.rank) {
      best = finish;
    }
  }
  return best;
}

export function mostTrophiesSetOf(context: WrappedContext): Tally | null {
  let best: Tally | null = null;
  for (const tally of seasonTallies(context)) {
    if (tally.trophies === 0) {
      continue;
    }
    if (!best || tally.trophies > best.trophies || (tally.trophies === best.trophies && tally.events > best.events)) {
      best = tally;
    }
  }
  return best;
}

export function favoriteSetOf(context: WrappedContext): Tally | null {
  const pickTwoBySet = new Map<string, number>();
  for (const event of context.events) {
    if (event.format.startsWith("PickTwo")) {
      pickTwoBySet.set(event.setCode, (pickTwoBySet.get(event.setCode) ?? 0) + 1);
    }
  }
  let favorite: Tally | null = null;
  for (const tally of seasonTallies(context)) {
    const fewerPickTwo =
      favorite !== null &&
      tally.events === favorite.events &&
      (pickTwoBySet.get(tally.key) ?? 0) < (pickTwoBySet.get(favorite.key) ?? 0);
    if (!favorite || tally.events > favorite.events || fewerPickTwo) {
      favorite = tally;
    }
  }
  return favorite;
}

export function setName(context: WrappedContext, code: string): string {
  return context.seasonSets.find((set) => set.code === code)?.name ?? code;
}
