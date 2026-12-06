import type { WrappedContext } from "./context";

export function hasStanding(context: WrappedContext): boolean {
  const standing = context.standing;
  if (!standing) {
    return false;
  }
  const tops = [standing.trophiesTop, standing.draftsTop, standing.winRateTop, standing.trophyRateTop];
  return tops.some((top) => top !== null && top <= 50);
}
