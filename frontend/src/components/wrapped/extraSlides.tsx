import type { PlayerDraftEvent } from "../../types/leaderboard";
import type { WrappedContext } from "./context";

export function isChampionshipDraft(setCode: string) {
  return (event: PlayerDraftEvent) =>
    event.format === "PodDraft" &&
    event.setCode === setCode &&
    (event.eventName ?? "").toLowerCase().includes("championship");
}

export function firstTrophyOf(context: WrappedContext): PlayerDraftEvent | null {
  let first: PlayerDraftEvent | null = null;
  for (const event of context.events) {
    const at = event.finishedAt ?? event.startedAt;
    if (!event.isTrophy || !at) {
      continue;
    }
    if (!first || at < (first.finishedAt ?? first.startedAt ?? "")) {
      first = event;
    }
  }
  return first;
}
