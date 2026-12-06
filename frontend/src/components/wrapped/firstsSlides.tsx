import type { PlayerDraftEvent } from "../../types/leaderboard";
import type { WrappedContext } from "./context";

export function firstDraftOf(context: WrappedContext): PlayerDraftEvent | null {
  let first: PlayerDraftEvent | null = null;
  for (const event of context.events) {
    if (!event.startedAt) {
      continue;
    }
    if (!first || event.startedAt < first.startedAt!) {
      first = event;
    }
  }
  return first;
}
